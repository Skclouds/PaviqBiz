"""PDF downloads. `inline` (default) opens in the browser to view or print; `?download=true`
saves the file. Never cached: they contain customer and business details."""

import re

from fastapi import Response


def pdf_response(content: bytes, filename: str, *, download: bool) -> Response:
    safe = re.sub(r"[^A-Za-z0-9._-]+", "-", filename).strip("-") or "document.pdf"
    disposition = "attachment" if download else "inline"
    return Response(
        content=content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{safe}"',
            "Cache-Control": "private, no-store",
        },
    )
