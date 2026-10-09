# syntax=docker/dockerfile:1
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# DejaVu Sans for invoice/receipt PDFs (it has the ₹ sign); Lohit Devanagari for Hindi/Marathi
# text in them (names, items), shaped with HarfBuzz (uharfbuzz in requirements.txt).
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-dejavu-core fonts-lohit-deva \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY alembic.ini pyproject.toml ./
COPY migrations ./migrations
COPY app ./app
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && useradd --create-home --uid 10001 paviqbiz
USER paviqbiz

EXPOSE 8000

# Generous start period (cold starts on a busy machine), polled every 2s so it turns healthy fast.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --start-interval=2s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2).status == 200 else 1)"

# Uvicorn reads both from the environment:
# - FORWARDED_ALLOW_IPS: proxies whose X-Forwarded-For is trusted for the client IP. "*" is safe
#   only because the container port is published on 127.0.0.1 and Nginx overwrites the header.
# - WEB_CONCURRENCY: worker processes. Keep 1 unless you need more: the failed-login limiter is
#   per process (see docs/DEPLOYMENT.md).
ENV FORWARDED_ALLOW_IPS="*"
ENV WEB_CONCURRENCY=1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
