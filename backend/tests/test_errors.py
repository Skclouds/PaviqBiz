"""The API must return the same error envelope for every failure mode."""

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core.exceptions import ConflictError, NotFoundError
from app.main import create_app


class _Payload(BaseModel):
    name: str
    quantity: int


@pytest.fixture
def error_client() -> Iterator[TestClient]:
    app: FastAPI = create_app()

    @app.get("/_test/not-found")
    def _not_found() -> None:
        raise NotFoundError("Customer not found", code="CUSTOMER_NOT_FOUND")

    @app.get("/_test/conflict")
    def _conflict() -> None:
        raise ConflictError("Phone number already used")

    @app.post("/_test/validate")
    def _validate(payload: _Payload) -> _Payload:
        return payload

    @app.get("/_test/crash")
    def _crash() -> None:
        raise RuntimeError("secret internal detail")

    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


def test_app_error_envelope(error_client: TestClient) -> None:
    response = error_client.get("/_test/not-found")
    assert response.status_code == 404
    assert response.json() == {
        "error": {"code": "CUSTOMER_NOT_FOUND", "message": "Customer not found"}
    }


def test_conflict_uses_default_code(error_client: TestClient) -> None:
    response = error_client.get("/_test/conflict")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"


def test_unknown_route_uses_envelope(error_client: TestClient) -> None:
    response = error_client.get("/does-not-exist")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_validation_error_lists_fields(error_client: TestClient) -> None:
    response = error_client.post("/_test/validate", json={"name": "Soap", "quantity": "many"})
    assert response.status_code == 422
    body = response.json()["error"]
    assert body["code"] == "VALIDATION_ERROR"
    assert body["details"][0]["field"] == "quantity"


def test_unexpected_error_hides_internals(error_client: TestClient) -> None:
    response = error_client.get("/_test/crash")
    assert response.status_code == 500
    assert response.json() == {
        "error": {"code": "INTERNAL_ERROR", "message": "Something went wrong. Please try again."}
    }
    assert "secret internal detail" not in response.text


def test_validation_messages_are_user_friendly(client: TestClient) -> None:
    response = client.post(
        "/api/v1/auth/signup",
        json={"full_name": "Ravi", "email": "ravi@invalid", "password": "password"},
    )
    messages = {d["field"]: d["message"] for d in response.json()["error"]["details"]}
    assert messages == {
        "email": "Enter a valid email address",
        "password": "Use a mix of letters and numbers or symbols",
    }
