"""What a sale's invoice is called, and what should be fixed before it's sent.

The checks are guidance for the business owner, based on CGST Rule 46 (invoice particulars) and
Notification 78/2020 (HSN digits). They never block saving a sale: PaviqBiz prepares invoices,
it doesn't certify them.
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.models.sale import Sale

# CGST Rule 46(e): unregistered buyers at or above this taxable value need name, address, state.
B2C_DETAILS_THRESHOLD = Decimal("50000")


@dataclass(frozen=True)
class Check:
    code: str
    message: str


def invoice_title(sale: "Sale") -> str:
    """Only a GST-registered business issues a "Tax Invoice"."""
    return "Tax Invoice" if (sale.seller_snapshot or {}).get("gstin") else "Invoice"


def invoice_checks(sale: "Sale") -> list[Check]:
    from app.models.sale import SaleStatus

    if sale.status != SaleStatus.COMPLETED:
        return []
    seller = sale.seller_snapshot or {}
    buyer = sale.buyer_snapshot or {}
    checks: list[Check] = []

    if not seller.get("state_code"):
        checks.append(
            Check(
                "SELLER_STATE_MISSING",
                "Add your business state in Settings → Business, so PaviqBiz can tell "
                "whether to charge CGST and SGST or IGST.",
            )
        )
    if sale.tax_total > 0 and not seller.get("gstin"):
        checks.append(
            Check(
                "SELLER_GSTIN_MISSING",
                "This sale includes GST, but your business GSTIN isn't set. Add it in "
                "Settings → Business so the invoice shows it.",
            )
        )
    if seller.get("gstin") and buyer.get("gstin"):
        missing = sum(1 for item in sale.items if not item.hsn_code)
        if missing:
            things = "item has" if missing == 1 else "items have"
            checks.append(
                Check(
                    "HSN_MISSING",
                    f"{missing} {things} no HSN/SAC code. Invoices to GST-registered customers "
                    "need it (4 digits if your turnover is up to ₹5 crore, 6 digits above). "
                    "Add it to the product, or edit the sale.",
                )
            )
    taxable = sum((item.taxable_amount for item in sale.items), Decimal("0"))
    if (
        not buyer.get("gstin")
        and taxable >= B2C_DETAILS_THRESHOLD
        and not (buyer.get("name") and buyer.get("address") and buyer.get("state"))
    ):
        checks.append(
            Check(
                "BUYER_DETAILS_REQUIRED",
                "For invoices of ₹50,000 or more to a customer without a GSTIN, GST rules need "
                "the customer's name, address and state. Choose a customer and fill in their "
                "address, then save the sale again.",
            )
        )
    return checks
