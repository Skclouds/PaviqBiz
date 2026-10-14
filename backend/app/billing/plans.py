"""What plans can switch on or limit. Plans themselves live in the `plans` table."""

from enum import StrEnum


class Feature(StrEnum):
    """Paid features. Everything not listed here is in every plan."""

    PURCHASES = "PURCHASES"  # suppliers, purchase bills, supplier payments
    MESSAGING = "MESSAGING"  # WhatsApp & email messages to customers
    AI_ASSISTANT = "AI_ASSISTANT"  # ask questions about the business (Phase 20)


FEATURE_LABELS: dict[Feature, str] = {
    Feature.PURCHASES: "Suppliers and purchase bills",
    Feature.MESSAGING: "WhatsApp and email messages to customers",
    Feature.AI_ASSISTANT: "AI business assistant",
}


class Limit(StrEnum):
    MEMBERS = "MEMBERS"  # team members, counting invitations not yet accepted
    SALES_PER_MONTH = "SALES_PER_MONTH"  # sales recorded this calendar month (IST)
    AI_QUESTIONS_PER_MONTH = "AI_QUESTIONS_PER_MONTH"  # assistant answers this month (IST)


STARTER_CODE = "STARTER"  # the free plan businesses fall back to; must always exist
TRIAL_PLAN_CODE = "GROWTH"  # the plan new businesses try for free
