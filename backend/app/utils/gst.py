"""Indian GST rules used by sales and invoices.

Sources (checked October 2026):
- GST state codes: the first two digits of a GSTIN (CBIC / GST portal state code list).
- Place of supply: IGST Act s.10 (goods; s.10(1)(ca): goods to an unregistered person go to the
  address recorded on the invoice, else the supplier's location) and s.12(2) (services: a
  registered recipient's location, else the address on record, else the supplier's location).
- Intra-state supplies carry CGST + SGST, or CGST + UTGST in Union Territories without a
  legislature; inter-state supplies carry IGST.

PaviqBiz prepares documents and summaries. It doesn't file returns or certify compliance.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum

# GST state code → state / UT name. Names match the state list in the app (frontend/utils/india.ts).
STATE_CODES: dict[str, str] = {
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
}
_CODE_BY_NAME = {name.casefold(): code for code, name in STATE_CODES.items()}
# Union Territories without a legislature: CGST + UTGST instead of CGST + SGST.
UTGST_CODES = frozenset({"04", "26", "31", "35", "38"})

PAISA = Decimal("0.01")


class SupplyType(StrEnum):
    INTRA = "INTRA"  # same state: CGST + SGST/UTGST
    INTER = "INTER"  # different states: IGST


def state_code(name: str | None) -> str | None:
    """ "Maharashtra" → "27". None for blanks or names outside the list."""
    if not name:
        return None
    return _CODE_BY_NAME.get(" ".join(name.split()).casefold())


def state_name(code: str | None) -> str | None:
    return STATE_CODES.get(code or "")


def state_label(code: str | None) -> str | None:
    """ "27" → "27 - Maharashtra" (how invoices show the place of supply)."""
    name = state_name(code)
    return f"{code} - {name}" if name else None


def gstin_state_code(gstin: str | None) -> str | None:
    """The state a GSTIN is registered in (its first two digits), if valid."""
    if not gstin or len(gstin) < 2:
        return None
    code = gstin[:2]
    return code if code in STATE_CODES else None


def business_state_code(*, gstin: str | None, state: str | None) -> str | None:
    """Where the business is registered: the GSTIN is authoritative, else the address state."""
    return gstin_state_code(gstin) or state_code(state)


def default_place_of_supply(
    *,
    seller_code: str | None,
    buyer_gstin: str | None,
    buyer_state: str | None,
) -> str | None:
    """Registered buyer → their GSTIN state; otherwise the buyer's recorded state; otherwise
    (walk-in / no address) the seller's own state. The user can override this per sale, e.g.
    when goods are delivered to another state."""
    return gstin_state_code(buyer_gstin) or state_code(buyer_state) or seller_code


def supply_type(*, seller_code: str | None, place_of_supply: str | None) -> SupplyType:
    """Inter-state only when both states are known and differ."""
    if seller_code and place_of_supply and seller_code != place_of_supply:
        return SupplyType.INTER
    return SupplyType.INTRA


def state_tax_name(place_of_supply: str | None) -> str:
    """The second intra-state tax: "UTGST" in UTs without a legislature, else "SGST"."""
    return "UTGST" if place_of_supply in UTGST_CODES else "SGST"


@dataclass(frozen=True)
class TaxSplit:
    cgst: Decimal
    sgst: Decimal  # SGST or UTGST (see state_tax_name)
    igst: Decimal


def split_tax(tax: Decimal, kind: SupplyType) -> TaxSplit:
    """Splits a line's GST (already rounded to the paisa) without changing it: intra-state
    gives half to CGST (rounded half-up) and the rest to SGST/UTGST, so CGST + SGST always
    equals the line's GST; inter-state is all IGST."""
    zero = Decimal("0.00")
    if kind is SupplyType.INTER:
        return TaxSplit(cgst=zero, sgst=zero, igst=tax)
    cgst = (tax / 2).quantize(PAISA, rounding=ROUND_HALF_UP)
    return TaxSplit(cgst=cgst, sgst=tax - cgst, igst=zero)
