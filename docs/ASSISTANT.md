# AI business assistant (Phase 20)

Ask PaviqBiz questions in plain words ("How much money is pending from customers?", "What were
my sales last month?") and prepare actions ("Create a task to call Amit tomorrow at 11 AM").
Answers come only from the business's own records, through the same permission-checked services
the screens use.

## How a question is answered

```
question → Claude (system rules + recent conversation + the tools this person may use)
         → tool call → input validated → permission checked → existing PaviqBiz service
         → result (already-formatted ₹ amounts, explicit period) → Claude writes the answer
         → answer saved with its sources (tool + period, recorded by PaviqBiz, not by the AI)
```

- **No database access.** The model can only call the fixed tools in
  `backend/app/assistant/tools.py`, each calling an existing service with the person's
  `TenantContext`. Tenant scoping, roles and plan rules are the ones used everywhere else.
- **Tools offered depend on the role.** Staff aren't offered owner-only tools (reports), and
  any call to a tool they can't use is refused. The dashboard overview already hides sections
  a role can't see, and says so.
- **Actions are proposals.** `propose_task` validates the task (customer must belong to the
  business, reminder in the future) and saves a `PROPOSED` action. Nothing is created until the
  person presses **Confirm and create**. Confirming re-checks the permission and runs
  `TaskService.create`, which also logs the change. Proposals expire after 24 hours. Confirming
  twice creates one task.
- **Payment reminders are only prepared.** The text is returned for the person to send from the
  customer's page.
- **Prompt injection.** Text inside tool results (customer names, notes) is treated as data. Even
  if the model followed instructions hidden in a customer's name, the most it could do is
  propose an action the person must confirm.
- **Answers.** The model is told to use only tool figures, always state the period, use the ₹
  amounts exactly as given, be brief, ask when something is ambiguous, never claim an action is
  done, and reply in the person's language (English, Hindi or Marathi).

| Tool | What it looks at | Permission |
| --- | --- | --- |
| `business_overview` | Dashboard figures for today / 7 days / this month / last month / this FY | `organization:view` (sections follow the role) |
| `sales_report` | Sales for any range by product, customer, day or month | `reports:view` (owners) |
| `expense_report` | Expenses for any range by category, day, month or method | `reports:view` (owners) |
| `collections` | Overdue customers, promises due today, active or broken promises | `collections:view` |
| `find_customers` | Customer search by name or phone | `customers:view` |
| `customer_account` | One customer's balance, overdue, last payment, promise, follow-ups | `collections:view` |
| `stock_alerts` | Low or out-of-stock products | `inventory:view` |
| `list_tasks` | Open tasks due today, overdue, this week | `tasks:use` |
| `prepare_payment_reminder` | Reminder text with exact amounts (not sent) | `collections:manage` |
| `propose_task` | Proposes a task (needs confirmation) | `tasks:use` |

## Privacy and data

- To write answers, the question, the recent conversation and the figures the tools return
  are sent to **Anthropic (Claude API)**. Tool results contain names and amounts, not phone
  numbers, emails or GSTINs. The screen says this under the question box. PaviqLabs should
  cover it in its privacy policy and agreements before switching the assistant on.
- Conversations are private to the person who asked (other members, including owners, can't
  read them). People can delete their own conversations.
- Only questions, final answers and sources are stored (`assistant_messages`), not raw tool
  data. Logs record ids, tool names and token counts, never the text.

## Plans, limits and failures

- The `AI_ASSISTANT` plan feature turns it on (Growth and Pro at launch). Each plan has
  `max_ai_questions_per_month` (launch placeholders: Growth 200, Pro 1,000; editable in the admin
  console). Answers are counted per business per calendar month (IST). Failed attempts aren't
  counted.
- Per person: at most `AI_QUESTIONS_PER_MINUTE` (6) questions a minute.
- Unavailable model (outage, rate limit, bad key, timeout): `503 ASSISTANT_UNAVAILABLE` with a
  plain message, nothing saved, the question stays in the box to retry. Nothing else in PaviqBiz
  depends on the assistant.
- Not configured: `503 ASSISTANT_NOT_CONFIGURED`; the screen explains it and disables asking.
  **There is no fake or demo mode.**

## Configuration

| Setting | Default | Notes |
| --- | --- | --- |
| `AI_PROVIDER` | `disabled` | `anthropic` to switch on (needs a key) |
| `ANTHROPIC_API_KEY` | — | Secret, server only |
| `AI_MODEL` | `claude-sonnet-5-5` | Any current Claude model id |
| `AI_TIMEOUT_SECONDS` | 60 | Per model request |
| `AI_MAX_TOOL_ROUNDS` | 6 | Tool round-trips per question |
| `AI_MAX_OUTPUT_TOKENS` | 1200 | Per reply |
| `AI_QUESTIONS_PER_MINUTE` | 6 | Per person |

## Screens

- **Assistant** (menu, for everyone with `assistant:use`): example questions, conversation
  history (private), answers with "Based on your PaviqBiz records" source chips showing each
  period, task proposals with **Confirm and create** / **Not now**, honest waiting text
  ("Looking through your records…"), and clear messages when it's off, not in the plan, or the
  monthly limit is used (owners get a link to Plan & billing).
- **Customer page:** "Ask the assistant" opens the assistant with a question about that
  customer's account.

## Limitations

- Answers are not streamed; the person waits for the full answer (usually a few seconds).
- One action type (create a task). Recording payments, sales or sending messages from the
  assistant is deliberately not offered.
- Report tools show at most 15 rows; the model is told when there are more.
- The assistant's answers are checked by tests with a scripted model; the real model's wording
  must be reviewed with real businesses before launch.
