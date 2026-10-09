"""In-memory sliding-window limiter for failed logins.

Good enough for a single API process (the Phase 1–10 deployment). When the API runs as several
processes or servers, move this state to Redis.
"""

import time
from collections import defaultdict, deque
from threading import Lock


class SlidingWindowLimiter:
    def __init__(self, max_attempts: int, window_seconds: int) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def _prune(self, key: str, now: float) -> deque[float]:
        attempts = self._attempts[key]
        while attempts and attempts[0] <= now - self.window_seconds:
            attempts.popleft()
        return attempts

    def is_blocked(self, key: str) -> bool:
        with self._lock:
            if key not in self._attempts:  # don't create entries just by asking
                return False
            attempts = self._prune(key, time.monotonic())
            if not attempts:
                del self._attempts[key]  # keeps memory bounded under many distinct keys
                return False
            return len(attempts) >= self.max_attempts

    def record_failure(self, key: str) -> None:
        with self._lock:
            now = time.monotonic()
            self._prune(key, now).append(now)
            self._sweep(now)

    def _sweep(self, now: float) -> None:
        """Drops keys whose attempts have all expired, once the table gets large."""
        if len(self._attempts) < 10_000:
            return
        for key in [
            k for k, v in self._attempts.items() if not v or v[-1] <= now - self.window_seconds
        ]:
            del self._attempts[key]

    def __len__(self) -> int:
        return len(self._attempts)

    def reset(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._attempts.clear()
