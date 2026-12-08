from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.database import get_db


def test_health_returns_ok(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_sets_request_id_header(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-ID": "abc123"})
    assert response.headers["X-Request-ID"] == "abc123"


def test_api_v1_info(client: TestClient) -> None:
    response = client.get("/api/v1/")
    assert response.status_code == 200
    body = response.json()
    assert body["data"]["name"] == "PaviqBiz API"
    assert "version" in body["data"]


class _BrokenSession:
    def execute(self, *args: object, **kwargs: object) -> None:
        raise ConnectionError("database down")

    def close(self) -> None:
        pass


def test_readiness_reports_database_unavailable(client: TestClient) -> None:
    client.app.dependency_overrides[get_db] = lambda: _BrokenSession()  # type: ignore[attr-defined]
    response = client.get("/readiness")
    assert response.status_code == 503
    assert response.json() == {"status": "unavailable", "database": "unavailable"}


def test_readiness_with_real_database(client: TestClient) -> None:
    response = client.get("/readiness")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


def test_get_db_yields_session() -> None:
    generator = get_db()
    session = next(generator)
    assert isinstance(session, Session)
    generator.close()


def test_request_id_with_unsafe_characters_is_replaced(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-ID": 'evil" injected=1'})
    assert response.headers["X-Request-ID"] != 'evil" injected=1'
    assert len(response.headers["X-Request-ID"]) == 32
