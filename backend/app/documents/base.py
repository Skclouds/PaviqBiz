"""Shared building blocks for PDFs: fonts, Indian number formatting, styles and page furniture."""

import importlib.util
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from app.core.config import get_settings

logger = logging.getLogger("app.documents")

NAVY = colors.HexColor("#0d1f4f")
INK = colors.HexColor("#1f2937")
MUTED = colors.HexColor("#6b7280")
RULE = colors.HexColor("#d1d5db")
SHADE = colors.HexColor("#f3f4f6")
WATERMARK = colors.Color(0.86, 0.15, 0.15, alpha=0.14)

FONT_DIRS = (
    "/usr/share/fonts/truetype/dejavu",  # Debian/Ubuntu (fonts-dejavu-core, in the Docker image)
    "/usr/share/fonts/dejavu",
    "/usr/share/fonts/TTF",
    "C:/Windows/Fonts",
    "/Library/Fonts",
)


# Devanagari (Hindi, Marathi) text: a font that has the script, shaped by HarfBuzz so conjuncts and
# vowel signs join correctly. Lohit Devanagari in the Docker image (fonts-lohit-deva), Nirmala UI on
# Windows development machines.
DEVANAGARI_FONTS: tuple[tuple[str, int], ...] = (
    ("/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf", 0),
    ("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf", 0),
    ("C:/Windows/Fonts/Nirmala.ttc", 0),
)
_DEVANAGARI = "\u0900-\u097f\ua8e0-\ua8ff\u1cd0-\u1cff\u200c\u200d"
# A whole word (no spaces or tags) with any Devanagari in it: ReportLab shapes each word with ONE
# font, so "(\u0967" must be all Devanagari font (Lohit has Latin punctuation and digits too).
_DEVANAGARI_RUN = re.compile(rf"[^\s<>]*[{_DEVANAGARI}][^\s<>]*")

# Optional, so a missing wheel never stops PDFs in English (Devanagari then prints unshaped).
SHAPING = importlib.util.find_spec("uharfbuzz") is not None


@dataclass(frozen=True)
class Fonts:
    regular: str
    bold: str
    rupee: str  # "₹" when the font has the glyph, otherwise "Rs."


@lru_cache
def fonts() -> Fonts:
    """DejaVu Sans (has ₹ and Indian-language-friendly punctuation). Falls back to Helvetica
    with "Rs." so a PDF is still produced if the font is missing (logged as a warning)."""
    configured = get_settings().PDF_FONT_DIR
    for folder in ([configured] if configured else []) + list(FONT_DIRS):
        regular, bold = Path(folder, "DejaVuSans.ttf"), Path(folder, "DejaVuSans-Bold.ttf")
        if regular.is_file() and bold.is_file():
            # Shapable: ReportLab only shapes a paragraph (needed for Devanagari runs inside it)
            # when the paragraph's base font is shapable. Latin text just gains kerning.
            pdfmetrics.registerFont(TTFont("PB-Regular", str(regular), shapable=SHAPING))
            pdfmetrics.registerFont(TTFont("PB-Bold", str(bold), shapable=SHAPING))
            return Fonts("PB-Regular", "PB-Bold", "₹")
    logger.warning("pdf_font_missing", extra={"looked_in": configured or "system folders"})
    return Fonts("Helvetica", "Helvetica-Bold", "Rs.")


@lru_cache
def devanagari_font() -> str | None:
    """Registers a Devanagari font (once) and returns its name, or None if none is installed."""
    configured = get_settings().PDF_FONT_DIR
    candidates = (
        [(str(Path(configured, "Lohit-Devanagari.ttf")), 0)] if configured else []
    ) + list(DEVANAGARI_FONTS)
    for path, index in candidates:
        if Path(path).is_file():
            try:
                pdfmetrics.registerFont(
                    TTFont("PB-Deva", path, subfontIndex=index, shapable=SHAPING)
                )
            except Exception:  # a broken font file must not break every PDF
                logger.exception("pdf_devanagari_font_failed", extra={"path": path})
                continue
            return "PB-Deva"
    logger.warning("pdf_devanagari_font_missing")
    return None


def indian_grouping(digits: str) -> str:
    """ "12500000" → "1,25,00,000" (last three digits, then pairs)."""
    if len(digits) <= 3:
        return digits
    head, tail = digits[:-3], digits[-3:]
    pairs: list[str] = []
    while len(head) > 2:
        pairs.insert(0, head[-2:])
        head = head[:-2]
    return ",".join(([head] if head else []) + pairs) + "," + tail


def money(value: Decimal, *, symbol: bool = False) -> str:
    """Decimal("125000.5") → "1,25,000.50" (or "₹1,25,000.50"). Exact: no floats."""
    sign = "-" if value < 0 else ""
    whole, _, fraction = f"{abs(value):.2f}".partition(".")
    text = f"{indian_grouping(whole)}.{fraction}"
    return f"{sign}{fonts().rupee if symbol else ''}{text}"


def quantity(value: Decimal) -> str:
    text = format(value.normalize(), "f")
    whole, _, fraction = text.partition(".")
    return indian_grouping(whole) + (f".{fraction}" if fraction else "")


def styles() -> dict[str, ParagraphStyle]:
    f = fonts()
    base = ParagraphStyle(
        "base",
        fontName=f.regular,
        fontSize=8.5,
        leading=11,
        textColor=INK,
        shaping=1 if SHAPING else 0,  # HarfBuzz: Devanagari conjuncts/vowel signs, Latin kerning
    )
    return {
        "base": base,
        "small": ParagraphStyle("small", parent=base, fontSize=7.5, leading=9.5),
        "small_right": ParagraphStyle(
            "small_right", parent=base, fontSize=7.5, leading=9.5, alignment=2
        ),
        "muted": ParagraphStyle("muted", parent=base, fontSize=7.5, leading=9.5, textColor=MUTED),
        "label": ParagraphStyle(
            "label", parent=base, fontName=f.bold, fontSize=7, leading=9, textColor=MUTED
        ),
        "bold": ParagraphStyle("bold", parent=base, fontName=f.bold),
        "right": ParagraphStyle("right", parent=base, alignment=2),
        "right_bold": ParagraphStyle("right_bold", parent=base, fontName=f.bold, alignment=2),
        "business": ParagraphStyle(
            "business", parent=base, fontName=f.bold, fontSize=15, leading=18, textColor=NAVY
        ),
        "title": ParagraphStyle(
            "title",
            parent=base,
            fontName=f.bold,
            fontSize=15,
            leading=18,
            textColor=NAVY,
            alignment=2,
        ),  # fmt: skip
        "big": ParagraphStyle(
            "big", parent=base, fontName=f.bold, fontSize=18, leading=22, textColor=NAVY
        ),
    }


def escape(text: str | None) -> str:
    """Paragraph text is mini-HTML: escape user-entered values. Devanagari runs (e.g. a customer
    name typed in Hindi or Marathi) are switched to the Devanagari font."""
    if not text:
        return ""
    escaped = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    if not _DEVANAGARI_RUN.search(escaped):
        return escaped
    font = devanagari_font()
    if font is None:
        return escaped
    return _DEVANAGARI_RUN.sub(lambda m: f'<font name="{font}">{m.group(0)}</font>', escaped)


def lines(text: str | None) -> str:
    return escape(text).replace("\n", "<br/>")


def numbered_canvas(footer_left: str, watermark: str | None) -> Callable[..., Canvas]:
    """A canvas class that prints "Page x of y", a footer line and an optional watermark
    (e.g. CANCELLED) on every page."""

    class _NumberedCanvas(Canvas):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            self._pages: list[dict[str, Any]] = []
            self._width = float(kwargs.get("pagesize", A4)[0])

        def showPage(self) -> None:  # noqa: N802 (ReportLab API)
            self._pages.append(dict(self.__dict__))
            self._startPage()  # type: ignore[attr-defined]  # ReportLab's numbered-canvas recipe

        def save(self) -> None:
            total = len(self._pages)
            for state in self._pages:
                self.__dict__.update(state)
                self._decorate(total)
                super().showPage()
            super().save()

        def _decorate(self, total: int) -> None:
            f = fonts()
            width = self._width
            if watermark:
                self.saveState()
                self.setFont(f.bold, 70)
                self.setFillColor(WATERMARK)
                self.translate(width / 2, 148 * mm)
                self.rotate(35)
                self.drawCentredString(0, 0, watermark)
                self.restoreState()
            self.saveState()
            self.setStrokeColor(RULE)
            self.line(14 * mm, 12 * mm, width - 14 * mm, 12 * mm)
            self.setFont(f.regular, 7)
            self.setFillColor(MUTED)
            self.drawString(14 * mm, 8 * mm, footer_left)
            self.drawRightString(width - 14 * mm, 8 * mm, f"Page {self.getPageNumber()} of {total}")
            self.restoreState()

    return _NumberedCanvas
