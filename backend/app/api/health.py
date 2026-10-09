"""Liveness and readiness probes (outside /api/v1 so infra can hit them directly)."""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.api.dependencies import DbSession
from app.core.database import check_database_connection
from app.jobs.queue import stats
from app.models.base import utc_now
from app.schemas.system import HealthStatus, ReadinessStatus
from app.worker import ALIVE_WITHIN, last_seen

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthStatus)
def health() -> HealthStatus:
    """Process is up. Does not touch the database."""
    return HealthStatus(status="ok")


@router.get(
    "/readiness",
    response_model=ReadinessStatus,
    responses={503: {"model": ReadinessStatus}},
)
def readiness(db: DbSession) -> ReadinessStatus | JSONResponse:
    """Process can serve traffic: the database is reachable."""
    if check_database_connection(db):
        return ReadinessStatus(status="ok", database="ok")
    body = ReadinessStatus(status="unavailable", database="unavailable")
    return JSONResponse(status_code=503, content=body.model_dump())


@router.get("/worker-health", responses={503: {"description": "No worker seen recently"}})
def worker_health(db: DbSession) -> JSONResponse:
    """For uptime monitoring: is a background worker running (reminders, email retries,
    daily cleanup)? 503 if none has checked in for 2 minutes. Counts only, no business data."""
    seen = last_seen(db)
    queue = stats(db)
    age = int((utc_now() - seen).total_seconds()) if seen else None
    ok = seen is not None and utc_now() - seen <= ALIVE_WITHIN
    body = {
        "status": "ok" if ok else ("stale" if seen else "missing"),
        "last_seen_seconds_ago": age,
        "jobs_due": queue.due,
        "jobs_dead": queue.dead,
    }
    return JSONResponse(status_code=200 if ok else 503, content=body)
