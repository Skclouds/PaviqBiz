"""The only things the assistant can do: a fixed set of tools over PaviqBiz's own services.

Every tool:
- validates its input with a Pydantic model (bad input goes back to the model as an error);
- needs the same permission as the screen/API it mirrors, checked against the signed-in person;
- calls the existing service with the person's TenantContext, so tenant scoping, role rules and
  plan rules are exactly the ones the app uses everywhere else;
- returns plain, already-formatted facts (₹ amounts as text, explicit periods), never raw rows.

Read tools run immediately. Action tools never act: they create a PROPOSED AssistantAction that
the person must confirm in the app (see AssistantService.confirm).
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.orm import Session

from app.core.permissions import Permission
from app.models.base import utc_now
from app.models.task import TaskPriority
from app.schemas.collection import CollectionListParams
from app.schemas.customer import CustomerListParams
from app.schemas.dashboard import DashboardParams
from app.schemas.inventory import InventoryListParams
from app.schemas.report import ColumnType, ExpensesReportParams, ReportOut, SalesReportParams
from app.schemas.task import TaskCreate, TaskListParams
from app.services.collection_service import CollectionService
from app.services.context import TenantContext
from app.services.customer_service import CustomerService
from app.services.dashboard_service import DashboardService
from app.services.inventory_service import InventoryService
from app.services.report_service import ReportService
from app.services.task_service import TaskService
from app.utils.dates import format_date_short
from app.utils.money import business_today, format_quantity
from app.utils.periods import PeriodKey
from app.utils.reminders import inr

MAX_RANGE_DAYS = 400
MAX_ROWS = 15


def money(value: Decimal | str | int | None) -> str:
    return inr(Decimal(str(value or 0)))


def span(date_from: date, date_to: date) -> str:
    if date_from == date_to:
        return format_date_short(date_from)
    return f"{format_date_short(date_from)} to {format_date_short(date_to)}"


class ToolInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RangeInput(ToolInput):
    date_from: date = Field(description="First day, YYYY-MM-DD (dates are in India time).")
    date_to: date = Field(description="Last day, YYYY-MM-DD, inclusive.")

    @model_validator(mode="after")
    def _range(self) -> "RangeInput":
        if self.date_to < self.date_from:
            raise ValueError("date_to must be on or after date_from")
        if (self.date_to - self.date_from).days > MAX_RANGE_DAYS:
            raise ValueError(f"Choose a range of at most {MAX_RANGE_DAYS} days")
        return self


@dataclass
class ToolResult:
    data: dict[str, Any]
    label: str  # for the answer's "sources" line, e.g. "Sales by product"
    period: str | None = None  # the reporting period actually used
    action_id: uuid.UUID | None = None


@dataclass(frozen=True)
class ProposedAction:
    """What an action tool hands back: validated payload + plain summary, not yet executed."""

    payload: dict[str, Any]
    summary: str


Handler = Callable[[Session, TenantContext, Any], ToolResult | ProposedAction]


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    input_model: type[ToolInput]
    permission: Permission
    handler: Handler
    label: str  # shown to people ("Business overview")
    is_action: bool = False

    def spec(self) -> dict[str, Any]:
        schema = self.input_model.model_json_schema()
        defs = schema.pop("$defs", {})
        schema.pop("title", None)
        return {"name": self.name, "description": self.description,
                "input_schema": _inline(schema, defs)}  # fmt: skip


def _inline(node: Any, defs: dict[str, Any]) -> Any:
    """Self-contained JSON schema: replace "$ref": "#/$defs/X" with X (enums etc.)."""
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref.startswith("#/$defs/"):
            target = dict(defs[ref.removeprefix("#/$defs/")])
            target.pop("title", None)
            merged = {**target, **{k: v for k, v in node.items() if k != "$ref"}}
            return _inline(merged, defs)
        return {k: _inline(v, defs) for k, v in node.items()}
    if isinstance(node, list):
        return [_inline(v, defs) for v in node]
    return node


# ---- read tools ---------------------------------------------------------------------------------


class OverviewInput(ToolInput):
    period: PeriodKey = Field(
        description="today; week (last 7 days incl. today); month (this month so far); "
        "last_month; year (this Indian financial year, from 1 April, so far)."
    )


def business_overview(db: Session, ctx: TenantContext, data: OverviewInput) -> ToolResult:
    o = DashboardService(db, ctx).overview(DashboardParams(period=data.period))
    period = f"{o.period.label}: {span(o.period.date_from, o.period.date_to)}"
    out: dict[str, Any] = {"period": period}
    if o.sales:
        out["sales"] = {
            "total_incl_gst": money(o.sales.total),
            "count": o.sales.count,
            "previous_period_total": money(o.sales.previous_total),
        }
    if o.payments:
        out["money_received"] = {
            "total": money(o.payments.received),
            "count": o.payments.count,
            "by_method": {m.method.value: money(m.total) for m in o.payments.by_method},
            "previous_period_total": money(o.payments.previous_received),
        }
    if o.expenses:
        out["expenses"] = {
            "total": money(o.expenses.total),
            "count": o.expenses.count,
            "top_categories": {c.name: money(c.total) for c in o.expenses.top_categories},
            "previous_period_total": money(o.expenses.previous_total),
        }
    if o.cash_flow:
        out["cash_flow"] = {"in": money(o.cash_flow.cash_in), "out": money(o.cash_flow.cash_out),
                            "net": money(o.cash_flow.net)}  # fmt: skip
    if o.dues:
        out["customer_dues_today_all_time"] = {
            "outstanding": money(o.dues.outstanding),
            "overdue": money(o.dues.overdue),
            "overdue_invoices": o.dues.overdue_count,
            "top_customers": [
                {"name": c.name, "outstanding": money(c.outstanding), "overdue": money(c.overdue)}
                for c in o.dues.top_customers
            ],
        }
    if o.top_products:
        out["best_sellers_before_gst"] = [
            {"name": p.name, "quantity": format_quantity(p.quantity), "revenue": money(p.revenue)}
            for p in o.top_products
        ]
    if o.inventory:
        out["stock"] = {"low_stock_items": o.inventory.low_stock,
                        "out_of_stock_items": o.inventory.out_of_stock}  # fmt: skip
    hidden = [k for k, v in (("sales", o.sales), ("money received", o.payments),
                             ("expenses", o.expenses), ("dues", o.dues)) if v is None]  # fmt: skip
    if hidden:
        out["not_visible_to_this_person"] = hidden
    return ToolResult(out, "Business overview", period)


def _report_rows(report: ReportOut) -> dict[str, Any]:
    columns = report.columns
    rows = []
    for row in report.rows[:MAX_ROWS]:
        item: dict[str, Any] = {}
        for col in columns:
            value = row.get(col.key)
            item[col.label] = (
                money(value) if col.type is ColumnType.MONEY and value is not None else value
            )
        rows.append(item)
    totals = None
    if report.totals:
        totals = {
            c.label: money(report.totals.get(c.key))
            if c.type is ColumnType.MONEY
            else report.totals.get(c.key)
            for c in columns
            if report.totals.get(c.key) is not None
        }
    return {
        "rows": rows,
        "rows_shown": len(rows),
        "rows_total": len(report.rows),
        "totals": totals,
        "notes": report.notes,
    }


class SalesReportInput(RangeInput):
    group_by: Literal["product", "customer", "day", "month"] = Field(
        description="product = best sellers; customer = who bought most; day/month = over time."
    )


def sales_report(db: Session, ctx: TenantContext, data: SalesReportInput) -> ToolResult:
    report = ReportService(db, ctx).sales(
        SalesReportParams(date_from=data.date_from, date_to=data.date_to, group_by=data.group_by)
    )
    period = span(data.date_from, data.date_to)
    return ToolResult({"period": period, "title": report.title, **_report_rows(report)},
                      f"Sales by {data.group_by}", period)  # fmt: skip


class ExpenseReportInput(RangeInput):
    group_by: Literal["category", "day", "month", "method"] = "category"


def expense_report(db: Session, ctx: TenantContext, data: ExpenseReportInput) -> ToolResult:
    report = ReportService(db, ctx).expenses(
        ExpensesReportParams(date_from=data.date_from, date_to=data.date_to, group_by=data.group_by)
    )
    period = span(data.date_from, data.date_to)
    return ToolResult({"period": period, "title": report.title, **_report_rows(report)},
                      f"Expenses by {data.group_by}", period)  # fmt: skip


class CollectionsInput(ToolInput):
    view: Literal["overdue", "due_today", "promised", "broken", "all"] = Field(
        default="overdue",
        description="overdue = invoices past due; due_today = promises due today; promised = "
        "active promises; broken = missed promises; all = everyone who owes money.",
    )


def collections(db: Session, ctx: TenantContext, data: CollectionsInput) -> ToolResult:
    service = CollectionService(db, ctx)
    s = service.summary()
    rows = service.worklist(CollectionListParams(view=data.view, page_size=MAX_ROWS)).data
    today = business_today()
    return ToolResult(
        {
            "as_of": format_date_short(today),
            "summary": {
                "customers_owing": s.customers_owing,
                "outstanding": money(s.outstanding),
                "overdue": money(s.overdue),
                "customers_overdue": s.overdue_customers,
                "promises_due_today": s.promises_due_today,
                "promises_due_today_amount": money(s.promises_due_today_amount),
                "broken_promises": s.broken_promises,
            },
            "customers": [
                {
                    "customer_id": str(r.customer_id),
                    "name": r.name,
                    "outstanding": money(r.outstanding),
                    "overdue": money(r.overdue),
                    "days_late": r.days_late,
                    "last_payment": format_date_short(r.last_payment_date)
                    if r.last_payment_date
                    else None,
                    "promise": {
                        "amount": money(r.promise.amount),
                        "date": format_date_short(r.promise.promised_date),
                        "outcome": r.promise.outcome.value,
                    }
                    if r.promise
                    else None,
                }
                for r in rows
            ],
            "list": data.view,
        },
        "Collections",
        f"As of {format_date_short(today)} (customer sales only; walk-in sales excluded)",
    )


class FindCustomersInput(ToolInput):
    query: str = Field(min_length=1, max_length=100, description="Name or phone, or part of it.")


def find_customers(db: Session, ctx: TenantContext, data: FindCustomersInput) -> ToolResult:
    found = CustomerService(db, ctx).search(CustomerListParams(q=data.query, page_size=10)).data
    return ToolResult(
        {
            "matches": [{"customer_id": str(c.id), "name": c.name, "city": c.city} for c in found],
            "note": "Use customer_account for balances. Ask the person to choose if several match.",
        },
        "Customer search",
    )


class CustomerInput(ToolInput):
    customer_id: uuid.UUID = Field(description="From find_customers or collections.")


def customer_account(db: Session, ctx: TenantContext, data: CustomerInput) -> ToolResult:
    customer = CustomerService(db, ctx).get(data.customer_id)
    o = CollectionService(db, ctx).overview(data.customer_id)
    today = business_today()
    return ToolResult(
        {
            "customer": customer.name,
            "as_of": format_date_short(today),
            "outstanding": money(o.outstanding),
            "overdue": money(o.overdue),
            "open_invoices": o.open_invoices,
            "overdue_invoices": o.overdue_invoices,
            "days_late_oldest": o.days_late,
            "last_payment": format_date_short(o.last_payment_date) if o.last_payment_date else None,
            "active_promise": {
                "amount": money(o.promise.amount),
                "promised_for": format_date_short(o.promise.promised_date),
                "paid_towards_it": money(o.promise.paid_towards),
                "outcome": o.promise.outcome.value,
            }
            if o.promise
            else None,
            "recent_followups": [
                {
                    "kind": f.kind.value,
                    "when": format_date_short(f.created_at.date()),
                    "note": f.note,
                }
                for f in o.followups[:5]
            ],
        },
        f"Account: {customer.name}",
        f"As of {format_date_short(today)}",
    )


class StockInput(ToolInput):
    status: Literal["low", "out"] = Field(default="low", description="low includes out of stock.")


def stock_alerts(db: Session, ctx: TenantContext, data: StockInput) -> ToolResult:
    service = InventoryService(db, ctx)
    page = service.search(InventoryListParams(status=data.status, sort="stock", page_size=MAX_ROWS))
    return ToolResult(
        {
            "items": [
                {
                    "name": p.name,
                    "in_stock": f"{format_quantity(p.stock_quantity)} {p.unit}",
                    "reorder_level": f"{format_quantity(p.reorder_level)} {p.unit}"
                    if p.reorder_level is not None
                    else None,
                    "out_of_stock": p.is_out_of_stock,
                }
                for p in page.data
            ],
            "items_total": page.pagination.total,
        },
        "Stock alerts",
        "Right now",
    )


class TasksInput(ToolInput):
    due: Literal["today", "overdue", "week", "any"] = "today"
    mine_only: bool = False


def list_tasks(db: Session, ctx: TenantContext, data: TasksInput) -> ToolResult:
    params = TaskListParams(
        status="open", due=None if data.due == "any" else data.due,
        assignee="me" if data.mine_only else None, page_size=MAX_ROWS,
    )  # fmt: skip
    page = TaskService(db, ctx).search(params)
    return ToolResult(
        {
            "tasks": [
                {
                    "title": t.title,
                    "due": format_date_short(t.due_date) if t.due_date else None,
                    "overdue": t.is_overdue,
                    "priority": t.priority.value,
                    "assignee": t.assignee.full_name if t.assignee else None,
                    "customer": t.customer.name if t.customer else None,
                }
                for t in page.data
            ],
            "open_tasks_matching": page.pagination.total,
        },
        "Tasks",
        f"Open tasks, due {data.due}",
    )


class ReminderInput(CustomerInput):
    tone: Literal["friendly", "firm"] = "friendly"


def prepare_reminder(db: Session, ctx: TenantContext, data: ReminderInput) -> ToolResult:
    r = CollectionService(db, ctx).reminder(data.customer_id, data.tone)
    return ToolResult(
        {
            "message": r.message,
            "outstanding": money(r.outstanding),
            "overdue": money(r.overdue),
            "note": "Prepared only; nothing has been sent. The person can copy it, or send it "
            "from the customer's page (WhatsApp/email).",
        },
        "Payment reminder (not sent)",
    )


# ---- action tools (proposed, never executed here) --------------------------------------------


class ProposeTaskInput(ToolInput):
    title: str = Field(min_length=1, max_length=200)
    due_date: date | None = Field(default=None, description="YYYY-MM-DD, India time.")
    remind_at: AwareDatetime | None = Field(
        default=None, description="When to remind, with offset, e.g. 2026-10-11T11:00:00+05:30."
    )
    priority: TaskPriority = TaskPriority.MEDIUM
    customer_id: uuid.UUID | None = None
    assign_to_me: bool = Field(default=True, description="False = leave unassigned.")

    @field_validator("remind_at")
    @classmethod
    def _future(cls, value: datetime | None) -> datetime | None:
        if value is not None and value <= utc_now() - timedelta(minutes=1):
            raise ValueError("The reminder time is in the past")
        return value


def propose_task(db: Session, ctx: TenantContext, data: ProposeTaskInput) -> ProposedAction:
    customer_name = None
    if data.customer_id is not None:
        customer_name = CustomerService(db, ctx).get(data.customer_id).name  # 404 if not theirs
    payload = TaskCreate(
        title=data.title,
        priority=data.priority,
        due_date=data.due_date or (data.remind_at.date() if data.remind_at else None),
        remind_at=data.remind_at,
        customer_id=data.customer_id,
        assignee_id=ctx.user.id if data.assign_to_me else None,
    ).model_dump(mode="json")
    parts = [f"Create the task “{payload['title']}”"]
    if customer_name:
        parts.append(f"for {customer_name}")
    if data.remind_at:
        local = data.remind_at.astimezone(_ist())
        parts.append(f"with a reminder on {format_date_short(local.date())} at {local:%I:%M %p}")
    elif payload["due_date"]:
        parts.append(f"due {format_date_short(date.fromisoformat(payload['due_date']))}")
    parts.append("assigned to you" if data.assign_to_me else "unassigned")
    return ProposedAction(payload=payload, summary=" ".join(parts) + ".")


def _ist() -> Any:
    from zoneinfo import ZoneInfo

    from app.core.config import get_settings

    return ZoneInfo(get_settings().BUSINESS_TIMEZONE)


TOOLS: dict[str, Tool] = {
    t.name: t
    for t in [
        Tool("business_overview", "Sales, money received, expenses, cash flow, customer dues, "
             "best sellers and stock counts for a standard period. Start here for most questions.",
             OverviewInput, Permission.ORGANIZATION_VIEW, business_overview, "Business overview"),
        Tool("sales_report", "Sales for any date range, grouped by product, customer, day or "
             "month. Owners only.", SalesReportInput, Permission.REPORTS_VIEW, sales_report,
             "Sales report"),
        Tool("expense_report", "Expenses for any date range, grouped by category, day, month or "
             "payment method. Owners only.", ExpenseReportInput, Permission.REPORTS_VIEW,
             expense_report, "Expense report"),
        Tool("collections", "Who owes money: overdue customers, promises due today, active or "
             "broken promises, with amounts.", CollectionsInput, Permission.COLLECTIONS_VIEW,
             collections, "Collections"),
        Tool("find_customers", "Find customers by name or phone to get their customer_id.",
             FindCustomersInput, Permission.CUSTOMERS_VIEW, find_customers, "Customer search"),
        Tool("customer_account", "One customer's balance, overdue amount, open invoices, last "
             "payment, promise to pay and recent follow-ups.", CustomerInput,
             Permission.COLLECTIONS_VIEW, customer_account, "Customer account"),
        Tool("stock_alerts", "Products that are low on stock or out of stock.", StockInput,
             Permission.INVENTORY_VIEW, stock_alerts, "Stock alerts"),
        Tool("list_tasks", "Open tasks due today, overdue, this week, or any.", TasksInput,
             Permission.TASKS_USE, list_tasks, "Tasks"),
        Tool("prepare_payment_reminder", "Prepare (not send) a polite payment reminder message "
             "for a customer, with exact amounts.", ReminderInput, Permission.COLLECTIONS_MANAGE,
             prepare_reminder, "Payment reminder"),
        Tool("propose_task", "Propose creating a task (e.g. 'call Amit tomorrow at 11'). Nothing "
             "is created until the person confirms it in the app.", ProposeTaskInput,
             Permission.TASKS_USE, propose_task, "New task", is_action=True),
    ]
}  # fmt: skip


def allowed_tools(ctx: TenantContext) -> list[Tool]:
    return [t for t in TOOLS.values() if ctx.can(t.permission)]
