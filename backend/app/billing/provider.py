"""Online payment for PaviqBiz plans through Razorpay (Orders API + Standard Checkout).

Flow: the server creates an order for the exact amount -> the browser opens Razorpay Checkout ->
Razorpay returns (payment id, signature) -> the server checks the signature with the key secret,
confirms with Razorpay that the payment is captured for that order and amount, and only then
grants the period. Razorpay's signed webhook (payment.captured / order.paid) does the same, so a
closed browser tab never loses a payment.

Reference: razorpay.com/docs/payments/payment-gateway/web-integration/standard (orders, payment
signature, capture) and razorpay.com/docs/webhooks (X-Razorpay-Signature), checked October 2026.
"""

import hashlib
import hmac
import uuid
from dataclasses import dataclass, field
from typing import Any, Protocol

import httpx

from app.core.config import Settings, get_settings

FAKE_SUCCESS_SIGNATURE = "fake-success"  # noqa: S105 (development provider only)


class PaymentProviderError(Exception):
    """Razorpay couldn't be reached or refused the request. The message is safe to show."""


@dataclass(frozen=True)
class ProviderPayment:
    payment_id: str
    order_id: str | None
    status: str  # created / authorized / captured / refunded / failed
    amount_paise: int
    error: str | None = None


class PaymentProvider(Protocol):
    name: str  # BillingProvider value
    key_id: str | None  # public key for Checkout

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> str: ...
    def verify_checkout(self, *, order_id: str, payment_id: str, signature: str) -> bool: ...
    def fetch_payment(self, payment_id: str) -> ProviderPayment: ...
    def capture(self, payment_id: str, amount_paise: int) -> ProviderPayment: ...
    def verify_webhook(self, body: bytes, signature: str | None) -> bool: ...


def _hmac(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def _same(expected: str, given: str | None) -> bool:
    """Constant-time compare that never raises: compare_digest refuses non-ASCII str, and a
    signature comes from the request, so compare UTF-8 bytes instead."""
    return bool(given) and hmac.compare_digest(expected.encode(), (given or "").encode())


class RazorpayProvider:
    name = "RAZORPAY"

    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None) -> None:
        self.key_id = settings.RAZORPAY_KEY_ID
        self._secret = settings.RAZORPAY_KEY_SECRET or ""
        self._webhook_secret = settings.RAZORPAY_WEBHOOK_SECRET or ""
        self.base = settings.RAZORPAY_API_URL.rstrip("/")
        self.timeout = settings.RAZORPAY_TIMEOUT_SECONDS
        self.transport = transport  # tests pass httpx.MockTransport

    def _request(self, method: str, path: str, json: dict[str, Any] | None = None) -> Any:
        try:
            with httpx.Client(
                timeout=self.timeout,
                auth=(self.key_id or "", self._secret),
                transport=self.transport,
            ) as client:
                response = client.request(method, f"{self.base}{path}", json=json)
        except httpx.TransportError as exc:
            raise PaymentProviderError(
                "We couldn't reach the payment service. Please try again in a minute."
            ) from exc
        if response.status_code >= 500 or response.status_code == 429:
            raise PaymentProviderError("The payment service is busy. Please try again in a minute.")
        if response.status_code >= 400:
            try:
                description = response.json().get("error", {}).get("description")
            except ValueError:
                description = None
            raise PaymentProviderError(
                f"The payment service refused the request: {str(description or '')[:150]}"
            )
        return response.json()

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> str:
        data = self._request(
            "POST",
            "/orders",
            {"amount": amount_paise, "currency": "INR", "receipt": receipt[:40], "notes": notes},
        )
        return str(data["id"])

    def verify_checkout(self, *, order_id: str, payment_id: str, signature: str) -> bool:
        expected = _hmac(self._secret, f"{order_id}|{payment_id}".encode())
        return _same(expected, signature)

    @staticmethod
    def _payment(data: dict[str, Any]) -> ProviderPayment:
        return ProviderPayment(
            payment_id=str(data["id"]),
            order_id=data.get("order_id"),
            status=str(data.get("status")),
            amount_paise=int(data.get("amount") or 0),
            error=data.get("error_description"),
        )

    def fetch_payment(self, payment_id: str) -> ProviderPayment:
        return self._payment(self._request("GET", f"/payments/{payment_id}"))

    def capture(self, payment_id: str, amount_paise: int) -> ProviderPayment:
        return self._payment(
            self._request(
                "POST",
                f"/payments/{payment_id}/capture",
                {"amount": amount_paise, "currency": "INR"},
            )
        )

    def verify_webhook(self, body: bytes, signature: str | None) -> bool:
        if not signature or not self._webhook_secret:
            return False
        return _same(_hmac(self._webhook_secret, body), signature)


@dataclass
class FakeProvider:
    """Development and tests: orders and payments that never touch real money. A checkout
    "succeeds" with the signature FAKE_SUCCESS_SIGNATURE. Refused in staging/production."""

    name = "FAKE"
    key_id: str | None = None
    orders: dict[str, int] = field(default_factory=dict)  # order id -> amount (paise)
    payments: dict[str, ProviderPayment] = field(default_factory=dict)
    webhook_secret: str = "fake-webhook-secret"  # noqa: S105 (tests sign fake webhooks with it)
    fail_next: list[PaymentProviderError] = field(default_factory=list)

    def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> str:
        if self.fail_next:
            raise self.fail_next.pop(0)
        order_id = f"order_fake_{uuid.uuid4().hex[:14]}"
        self.orders[order_id] = amount_paise
        return order_id

    def verify_checkout(self, *, order_id: str, payment_id: str, signature: str) -> bool:
        if signature != FAKE_SUCCESS_SIGNATURE or order_id not in self.orders:
            return False
        self.payments.setdefault(
            payment_id, ProviderPayment(payment_id, order_id, "captured", self.orders[order_id])
        )
        return True

    def fetch_payment(self, payment_id: str) -> ProviderPayment:
        payment = self.payments.get(payment_id)
        if payment is None:
            raise PaymentProviderError("The payment service refused the request: no such payment")
        return payment

    def capture(self, payment_id: str, amount_paise: int) -> ProviderPayment:
        payment = self.fetch_payment(payment_id)
        captured = ProviderPayment(payment.payment_id, payment.order_id, "captured", amount_paise)
        self.payments[payment_id] = captured
        return captured

    def verify_webhook(self, body: bytes, signature: str | None) -> bool:
        return _same(_hmac(self.webhook_secret, body), signature)

    def sign_webhook(self, body: bytes) -> str:
        return _hmac(self.webhook_secret, body)


fake_provider = FakeProvider()


def get_payment_provider(settings: Settings | None = None) -> PaymentProvider | None:
    """None when online payment is turned off for this deployment."""
    settings = settings or get_settings()
    mode = settings.payment_provider
    if mode == "razorpay":
        return RazorpayProvider(settings)
    if mode == "fake":
        return fake_provider
    return None
