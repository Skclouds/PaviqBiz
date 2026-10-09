#!/usr/bin/env sh
# Run every lint, type check and test locally — the same steps CI runs.
# Usage: ./scripts/check.sh   (from the repo root, with backend venv active and frontend deps installed)
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Backend"
cd "$ROOT/backend"
ruff check .
ruff format --check .
mypy app tests
pytest -q

echo "==> Frontend"
cd "$ROOT/frontend"
npm run lint
npm run format:check
npm run typecheck
npm test

echo "All checks passed."
