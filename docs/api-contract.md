# API contract

This document is the single source of truth between `synchela-web` (PWA),
`synchela-mobile` (Kotlin Multiplatform / Compose), and `synchela-api`
(FastAPI + PostgreSQL 18). The repositories deploy separately, so none can
inspect the others' code at runtime. When a response shape or invariant changes,
this file changes in the same commit across all sides.

---

## Conventions

These apply to every endpoint. They are listed first because they are the
decisions most expensive to reverse later.

### Money is an integer in minor units

Every amount is a whole number of cents: `234000` means KES 2,340.00. Field
names end in `_minor` so the unit is visible at every use. Floats never appear
in the API, because `0.1 + 0.2` is not `0.3` in floating point and a ledger
cannot tolerate that. The currency is always KES, so it is not repeated in each
response.

### Amounts in transactions are magnitudes; balances are signed

A transaction's `amount_minor` is never negative. Its direction comes from
`kind`: income adds to net worth, expense and fee subtract, and a transfer moves
money between two of the user's own accounts and changes nothing overall. An
account's `balance_minor` is signed, because an overdraft or a Fuliza balance
is genuinely negative.

Entries with `exclude_from_totals = true` remain stored and visible in
`/api/transactions` (unless filtered out) but are excluded from the rollup
totals in `/api/overview`, `/api/insights`, and `/api/budgets`.

### Dates are calendar dates in Africa/Nairobi

Dates are `YYYY-MM-DD` strings with no time and no timezone. "Today", "this
week", "this month", and "this year" are always computed in East Africa Time
(`Africa/Nairobi`) on the server. If the server used UTC, anything recorded
between midnight and 3 a.m. would land on the previous day and quietly corrupt
daily, weekly, and monthly totals.

### Identifiers are opaque strings

Ids are strings the web and mobile clients store and send back untouched. The
backend may use UUIDs or integers internally; clients must not care.

### Errors share one shape

Any non-2xx response has this body:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Amount must be greater than zero.",
    "fields": { "amount_minor": "Must be greater than zero." }
  }
}
```

`code` is a stable machine-readable string, `message` is safe to show to a
person, and `fields` is present only for validation errors.

`401 unauthorized` always means "not signed in": clients drop the session and show
sign-in. A wrong password or email given to *re-confirm* an action
(`change-password`, `delete-account`) is `403 wrong_password` instead, so the
person stays signed in and can try again.

`402` means the plan stands in the way: `plan_required` for a Pro feature on a
Free account, `plan_limit_exceeded` for a used-up Free quota. Clients show the
plan sheet (for an action) or a Pro card in place of the content (for a page
load). See *Plans and billing*. FastAPI's default
body is `{"detail": ...}`, so the backend registers custom exception handlers
that produce this shape. Clients tolerate `detail` as a fallback, but never
rely on it.

### Authentication, origins, and offline mobile sync

**Web (`synchela-web`).** In production the browser never calls the API host
directly. Cloudflare Pages / Vercel proxies `/api/*` to the API, so every
request is same-origin and the `HttpOnly; Secure; SameSite=Lax` session cookie
is first-party. State-changing routes (`POST`, `PUT`, `PATCH`, `DELETE`)
enforce `require_allowed_origin` for cookie-authenticated browser requests.

**Mobile (`synchela-mobile`) and SMS forwarders.** Native clients and Android
SMS forwarders call the API directly and authenticate with
`Authorization: Bearer <token>` or a per-user ingest token. The mobile app gets
its token by sending `device_name` to `POST /api/auth/login` or
`/api/auth/register` (the response then includes `"token"`); `POST /api/auth/tokens`
mints further named tokens. Tokens are stored in the Android Keystore / iOS
Keychain.

Origin rules for writes:

- A request with a Bearer token **and no session cookie** skips the `Origin`
  check. A request carrying a session cookie is always Origin-checked, whatever
  other headers it has.
- `login` and `register` accept a request with **no `Origin` header and no
  cookies** (a native client). Anything that looks like a browser is
  Origin-checked.

**Caching.** Because a CDN sits in the path, the API sends
`Cache-Control: no-store` on every response. A request without a valid session
or Bearer token returns `401` with code `unauthorized`.

**Offline idempotency.** `POST /api/transactions` accepts an
`idempotency_key` (8–100 characters; the mobile outbox sends a UUID, and
`external_ref` is accepted as an alias). The first request answers `201`; a
replay with the same key answers `200` with the transaction already created, so
background queue flushes never create duplicate ledger entries.

### No version prefix

Paths are `/api/...` with no `/v1`. Changes are additive: new fields may appear
and clients ignore unknown fields. A rename or removal is a breaking change and
requires a coordinated release: the backend ships first, then `synchela-web`,
then `synchela-mobile` with a matching SQLDelight `.sq` schema update.

---

## Endpoints

### Health and readiness

#### `GET /api/health`

Used by the web status dot and the mobile connectivity banner. No
authentication, no database access.

```json
{ "status": "ok" }
```

#### `GET /api/ready`

Verifies database connectivity and that Alembic migrations are at head.

---

### Authentication, tokens, and PIN

#### `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout`

Register and login set the web session cookie and return the user. With
`device_name` in the body they also return a long-lived mobile `token`.

```json
{
  "user": {
    "id": "...",
    "email": "...",
    "display_name": "...",
    "avatar_url": null,
    "has_password": true
  },
  "token": "only when device_name was sent"
}
```

`has_password` is `false` for accounts created through Google sign-in. The user
object also carries
`"onboarding": { "goal": "fees" | "budget" | "salary" | "overview" | null, "completed": bool, "heard_from": "..." | null }`.

#### `GET /api/auth/me` · `PATCH /api/auth/me` · `DELETE /api/auth/me` · `POST /api/auth/delete-account`

- `GET` returns `{ "user": ... }` as above.
- `PATCH` updates `display_name`, `avatar_url`, `onboarding_goal`, and/or
  `onboarding_completed: true` (which cannot be undone). Only keys that are sent
  change. It also takes the "how did you hear about SyncHela" answer:
  `heard_from` (`friend`, `tiktok`, `instagram`, `x`, `facebook`, `whatsapp`,
  `youtube`, `google`, `app_store`, `ai`, `other`) with an optional
  `heard_from_detail` (at most 120 characters, e.g. which AI tool). The first
  answer is kept and later ones are ignored, so attribution reflects sign-up. `avatar_url` must be a `data:image/...` URL or an `https://` URL, at
  most 200 000 characters; send `null` to remove the photo. Returns the user.
- `DELETE /api/auth/me` and `POST /api/auth/delete-account` are the same
  operation. `POST` exists because some clients cannot send a body with
  `DELETE`. The body confirms the person, not just their token:
  `{ "password": "..." }` for password accounts, or
  `{ "confirm_email": "..." }` for Google-only accounts (`has_password = false`).
  A missing or wrong confirmation is `403 wrong_password`. On success it
  permanently erases the profile, ledger, budgets, payroll profile, sessions,
  and tokens. Rate-limited to 5 per 5 minutes.

#### `POST /api/auth/change-password`

`{ "current_password": "...", "new_password": "..." }`. The new password needs at
least 12 characters (`400` with `fields.new_password` otherwise). A wrong current
password is `403 wrong_password`. On success every other browser session is
signed out; the current session and device tokens are kept. Google-only accounts
cannot set a password here. Rate-limited to 5 per 5 minutes.

#### `POST /api/auth/tokens` · `DELETE /api/auth/tokens/{name}`

Issues and revokes named Bearer tokens for `synchela-mobile` and SMS forwarders.

#### `POST /api/auth/pin/set` · `POST /api/auth/pin/verify`

Sets and verifies the 4-digit quick-unlock PIN used after the 15-minute idle
auto-lock.

#### `GET /api/auth/oauth/{provider}/start`

Starts the OAuth login flow (e.g. Google).

---

### Overview, insights, and reconciliation

#### `GET /api/overview?granularity={g}&date={YYYY-MM-DD}`

Everything the Home screen shows, in one response.

| Parameter     | Default                     | Values                                        |
| ------------- | --------------------------- | --------------------------------------------- |
| `granularity` | `month`                     | `day`, `week`, `month`, `year`, `all`         |
| `date`        | today in `Africa/Nairobi`   | ISO calendar date anchoring the period        |

`month=YYYY-MM` is still accepted as a legacy alias and resolves to
`granularity=month&date=YYYY-MM-01`.

**What the numbers mean**

- `period` is the span the summary covers. For the current period it ends
  today; for a past period it covers the full window.
- `previous_period` covers the same number of elapsed days in the immediately
  preceding period, clamped to that period's last day. It is `null` when
  `granularity = all`.
- `income_minor` is money earned. Internal transfers and opening balances are
  excluded.
- `expenses_minor` is everything spent, including M-Pesa transaction costs
  (`fee_minor`).
- `saved_minor` is `income_minor - expenses_minor`. It can be negative.
- `fees_minor` is the total of transaction fees across all entries in `period`.
- `total_balance_minor` is the sum of liquid wallet balances as of the end of
  today (Nairobi), independent of `granularity` and `date`.
- `total_saved_minor` is the sum of savings (MMF) account balances.
- `payroll` is the active payroll summary scaled to the requested window (the
  monthly base × 12 when `granularity = year`).
- `recent_transactions` holds at most five entries within `period`, newest
  first.

**Response**

```json
{
  "granularity": "month",
  "anchor_date": "2026-11-15",
  "month": "2026-11",
  "period": { "from": "2026-11-01", "to": "2026-11-15" },
  "previous_period": { "from": "2026-10-01", "to": "2026-10-15" },
  "total_balance_minor": 14695000,
  "total_saved_minor": 64200,
  "accounts": [
    { "id": "acc_mpesa", "name": "M-Pesa", "type": "mpesa", "balance_minor": 1845000 }
  ],
  "summary": {
    "income_minor": 6500000,
    "expenses_minor": 3124000,
    "saved_minor": 3376000,
    "fees_minor": 14500,
    "previous": {
      "income_minor": 6200000,
      "expenses_minor": 3680000,
      "saved_minor": 2520000,
      "fees_minor": 18000
    }
  },
  "payroll": {
    "has_payroll": true,
    "gross_minor": 6000000,
    "net_pay_minor": 4555900,
    "total_deductions_minor": 1444100,
    "effective_tax_rate_pct": 24.1
  },
  "recent_transactions": [
    {
      "id": "tx_1",
      "occurred_on": "2026-11-14",
      "kind": "expense",
      "title": "Naivas",
      "note": null,
      "amount_minor": 234000,
      "fee_minor": 0,
      "exclude_from_totals": false,
      "category": "Groceries",
      "category_id": "cat_groceries",
      "account": { "id": "acc_mpesa", "name": "M-Pesa" },
      "to_account": null,
      "source": "receipt"
    }
  ]
}
```

**Fields**

| Field                                     | Type           | Notes                                                                                                         |
| ----------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------- |
| `accounts[].type`                         | string         | `mpesa`, `bank`, `cash`, `savings`, `liability`, `other`. Money market funds (Ziidi, Cytonn MMF, Etica) are reported as `savings`. |
| `recent_transactions[].kind`              | string         | `income`, `expense`, `fee`, `transfer`, `opening`, `adjustment`.                                              |
| `recent_transactions[].category`          | string or null | `null` for transfers, opening balances, and uncategorised entries.                                            |
| `recent_transactions[].fee_minor`         | integer        | `0` when there is no fee. For an expense, `amount_minor` is everything that left the account, fee included.   |
| `recent_transactions[].to_account`        | object or null | Set only when `kind` is `transfer`.                                                                           |
| `recent_transactions[].exclude_from_totals` | boolean      | When `true`, excluded from overview and insights rollups.                                                     |
| `recent_transactions[].source`            | string         | `manual`, `receipt`, `sms`, `import`.                                                                         |

#### `GET /api/insights?granularity={g}&date={YYYY-MM-DD}`

Returns period outflow totals, uncategorised expense counts and amounts,
transaction fee share, channel breakdown (M-Pesa, Bank, Card), top categories,
and financial health scores (`ledger_score`, `savings_score`,
`spend_discipline`).

#### `GET /api/reconcile?apply_opening={bool}`

Checks mobile-money and MMF messages, in chronological order, against ledger
running balances using `balance_after_minor`. With `apply_opening=true`, it
records a balanced `opening` transaction paired with equity (Opening Balances)
without mutating historical entries.

```json
{
  "providers": [
    {
      "provider": "mpesa",
      "account_id": "acc_mpesa",
      "opening_transaction_id": null,
      "opening_balance_minor": 7900,
      "checked_messages": 2,
      "mismatches": []
    }
  ]
}
```

---

### Ledger, accounts, categories, and rules

#### `GET /api/transactions`

| Parameter     | Notes                                                                  |
| ------------- | ---------------------------------------------------------------------- |
| `granularity` | As in `/api/overview`.                                                 |
| `date`        | As in `/api/overview`.                                                 |
| `month`       | `YYYY-MM`.                                                             |
| `all_time`    | Boolean.                                                               |
| `kind`        | `income`, `expense`, `transfer`, `opening`, `adjustment`.              |
| `account`     | Account id.                                                            |
| `category`    | Category name, or `uncategorised`.                                     |
| `q`           | Case-insensitive search across title, counterparty, and note.          |
| `limit`       | 1–5000, default 100.                                                   |
| `offset`      | Default 0.                                                             |

Unlike `/api/overview`, lists cover the entire requested period (including
future-dated entries), newest first.

```json
{
  "period": { "from": "2026-11-01", "to": "2026-11-30" },
  "total": 6,
  "transactions": ["...same row shape as recent_transactions..."]
}
```

#### `POST /api/transactions`

Creates a balanced double-entry transaction (`income`, `expense`, `transfer`).

```json
{
  "kind": "expense",
  "title": "Naivas",
  "amount_minor": 234000,
  "occurred_at": "2026-11-14T12:30:00+03:00",
  "account_id": "...",
  "category_id": null,
  "to_account_id": null,
  "fee_minor": 0,
  "note": null,
  "idempotency_key": "6f1c2e0a-3b7d-4c55-9a1e-2f8b9d0c1a22"
}
```

Returns `201 { "transaction": ... }`, or `200` with the existing transaction when
`idempotency_key` was seen before (see *Offline idempotency*).

#### `GET /api/transactions/{transaction_id}` · `PATCH /api/transactions/{transaction_id}`

Fetches full detail, or updates `title`, `note`, or `exclude_from_totals`. Only
keys that are sent change; `"note": null` clears the note.

#### `PATCH /api/transactions/{transaction_id}/category`

Assigns a category with `{ "category_id": "..." }`, or clears it with
`{ "category_id": null }`, which moves the entry back to *Uncategorised* (or
*Uncategorised Income*). Only `expense` and `income` transactions can be
recategorised.

#### `GET /api/accounts` · `POST /api/accounts` · `PATCH /api/accounts/{account_id}` · `DELETE /api/accounts/{account_id}`

Manages wallets (`mpesa`, `bank`, `cash`, `savings`) as well as expense and
income categories (distinguished by `kind`).

#### `POST /api/accounts/{account_id}/balance`

Anchors the real-world account balance with `{ "balance_minor": 125000 }`,
creating a balanced `adjustment` entry for any discrepancy.

#### `GET /api/categories/{category_id}` · `POST /api/categories/{category_id}/entries` · `POST /api/categories/recategorize`

- `GET /api/categories/{id}` returns category totals and entries.
- `POST /api/categories/{id}/entries` bulk-assigns transaction ids to a category.
- `POST /api/categories/recategorize` applies saved rules across past
  uncategorised transactions.

#### `POST /api/rules`

Creates a recurring merchant/paybill auto-categorisation rule (`pattern`,
`match_type`, `category_id`). Returns `201`.

---

### Plans and billing

Every account starts with a **30-day Pro trial, no card**, from sign-up. When it
ends the account is Free; nothing is deleted or hidden, only Pro tools lock.
Payment is **web only** (no app-store billing) and **stubbed** until a provider is
chosen.

| | Free | Pro |
|---|---|---|
| Manual entries, all wallets, Home, Ledger | ✓ | ✓ |
| SMS auto-capture | ✓ | ✓ |
| Statement imports | 3 per billing cycle | Unlimited |
| Auto-categorisation rules | 10 | Unlimited |
| Budgets | 3 categories | Unlimited, with 80% / 100% alerts |
| Insights | Current month (`granularity=month`) | Any period |
| Payroll / PAYE (`/budgets/payroll`, `payroll` blocks) | Locked | ✓ |
| Reconcile (`/reconcile`) | — | ✓ |
| Receipt scan (`/import/receipt`) | — | ✓ |
| Export / backup | ✓ | ✓ |

On Free, the `payroll` block in `/api/overview` and `/api/budgets` is an empty
calculation with `"locked": true`; on Pro, `"locked": false`. The billing cycle for
the statement quota runs from the sign-up day of the month. Quotas count
successful imports, and a ledger reset does not clear them.

| Plan | Price | Pro for |
|---|---|---|
| `weekly` | KES 75 (`7500`) | 7 days |
| `yearly` | KES 3,000 (`300000`, about 23% off 52 weeks of weekly) | 365 days |
| `lifetime` | Set by the running offer (default KES 10,500), once | forever |

**Lifetime is never on open sale.** It is sold only while the owner runs a
*lifetime offer*, such as "Founding member" or any later promo. Each offer has a
label, a price, a number of spots, and an optional end date, and at most one runs
at a time. While none runs, or the running one is sold out or past its end date,
`lifetime` is missing from `prices` and its checkout answers `409 conflict`. A
started checkout holds its spot for 15 minutes; a paid one keeps it. Lifetime
buyers keep Pro after the offer ends. The owner controls offers on the server:

```
python -m app.cli lifetime-offer status
python -m app.cli lifetime-offer start --label "Founding member" --spots 500 [--price 10500] [--days 90 | --until 2027-03-31]
python -m app.cli lifetime-offer update --spots 300 [--label ...] [--price ...] [--until ... | --days ... | --no-end]
python -m app.cli lifetime-offer stop
```

#### `GET /api/billing/plan`

```json
{
  "plan": "pro",
  "status": "trialing",
  "interval": null,
  "expires_at": null,
  "trial_ends_at": "2027-01-09T10:00:00+00:00",
  "trial_days_left": 30,
  "features": {
    "unlimited_statements": true, "unlimited_rules": true, "unlimited_budgets": true,
    "budget_alerts": true, "insights_full": true, "payroll": true,
    "reconcile": true, "receipt_scan": true
  },
  "limits": {
    "statements": { "used": 0, "limit": 3, "unlimited": true, "near_limit": false, "at_limit": false },
    "rules": { "used": 0, "limit": 10, "unlimited": true, "near_limit": false, "at_limit": false },
    "budgets": { "used": 0, "limit": 3, "unlimited": true, "near_limit": false, "at_limit": false }
  },
  "prices": [
    { "plan": "weekly", "amount_minor": 7500, "days": 7 },
    { "plan": "yearly", "amount_minor": 300000, "days": 365 },
    { "plan": "lifetime", "amount_minor": 1050000, "days": null }
  ],
  "offer": {
    "label": "Founding member",
    "price_minor": 1050000,
    "spots_total": 500,
    "spots_left": 412,
    "sold_out": false,
    "ends_at": "2027-03-31T21:00:00+00:00"
  }
}
```

`offer` is `null` when no lifetime offer is running; then `prices` has no
`lifetime` entry. `ends_at` is `null` for an offer with no end date. When an
offer is sold out, `offer.sold_out` is `true` and `lifetime` is left out of
`prices`.

`status` is `trialing`, `active` (paid), or `free`. `interval` and `expires_at`
are set only when `active`; `expires_at` is `null` for `lifetime`.

#### `POST /api/billing/checkout` · `GET /api/billing/payments`

`{ "plan": "weekly" | "yearly" | "lifetime", "phone": "07XXXXXXXX" }` (phone
optional while stubbed) records a pending payment and returns
`201 { "payment": {...}, "provider": "stub", "stub": bool, "message": "..." }`.
Paid time adds on: buying during the trial or before expiry never loses days.

#### `POST /api/billing/payments/{payment_id}/confirm` (stub only)

Marks the payment paid with no money moving, and returns `{ "payment", "plan" }`.
Confirming twice is a no-op. It answers `403` unless the server has the billing
stub on: on by default in development, off in production unless
`BILLING_STUB_ENABLED=true`. When a real provider lands, its webhook replaces this
route.

---

### Budgets and Kenyan statutory payroll

#### `GET /api/budgets?granularity={g}&date={YYYY-MM-DD}`

Returns the total period budget cap, spent and remaining amounts, per-category
limits with alert thresholds (80% and 100%), and the active statutory payroll
breakdown.

#### `PUT /api/budgets/{category_id}` · `DELETE /api/budgets/{category_id}`

Sets or removes `{ "limit_minor": 1800000 }` for an expense category.

#### `GET /api/budgets/payroll` · `PUT /api/budgets/payroll` · `DELETE /api/budgets/payroll`

Manages the user's gross salary profile (`{ "gross_minor": 6000000 }`) and
computes Kenyan statutory deductions for the active tax year:

- **PAYE**: progressive bands, net of KES 2,400/month personal relief and SHIF relief
- **SHIF**: 2.75% of gross
- **NSSF**: Tier I and II, 6%
- **Affordable Housing Levy (AHL)**: 1.5% of gross

---

### Ingestion (SMS, statements, and receipts)

#### `POST /api/ingest/sms`

Rate-limited to 60 requests per minute. Parses M-Pesa, Co-op, Equity, Etica,
and Ziidi SMS messages idempotently, keyed on the provider's receipt reference
code.

#### `GET /api/import/providers`

Lists supported statement import parsers (`mpesa`, `coop`, `equity`, `kcb`,
`etica`, `ziidi`).

#### `POST /api/import/receipt`

Parses scanned receipt payloads or QR codes and either matches them against
existing ledger transactions or stages a new entry.

#### `GET /api/import/jobs/{job_id}`

Polls asynchronous statement import progress and confirms zero disk retention
after ephemeral in-memory parsing.

#### `POST /api/ledger/reset`

Clears the ledger: every transaction, its entries, and the SMS and statement
messages behind them. `{ "keep_structure": true }` (the default) keeps wallets,
categories, rules, budgets, and payroll. `false` removes those too and starts
again from the default categories. Returns `{ "ok": true, "keep_structure": ... }`.

---

## Mobile SQLDelight parity (`synchela-mobile`)

- **Local-first reads.** Compose UI observes SQLDelight flows
  (`SynchelaDatabase`) immediately on startup; Ktor refreshes `/api/overview`,
  `/api/transactions`, and `/api/budgets` in the background and upserts into
  SQLite.
- **Schema lockstep.** `Account.sq` and `Transaction.sq` mirror every `*_minor`
  integer field, `exclude_from_totals`, `to_account`, and the payroll fields
  defined above.
- **Database compatibility.** Before pointing `synchela-mobile` at a server,
  confirm the `synchela-api` PostgreSQL schema is at
  `migrations/versions/0013_heard_from.py` (`alembic current`
  reports `0013`).

---

## Planned / next iteration

- **Daily safe-to-spend and fee-leak alerts:** `GET /api/budgets/safe-to-spend`
  for a daily allowance, plus 30- and 90-day M-Pesa/Fuliza fee-leak summaries.
- **MMF daily yield and 15% WHT accrual:** `annual_yield_bps` and
  `last_accrued_on` tracking on savings accounts (Ziidi, Cytonn MMF, Etica).
- **Bill and chama splits:** `POST /api/splits` and
  `GET /api/splits/{share_token}` with automatic M-Pesa repayment matching.
- **CSV/PDF statement export and privacy audit log:** `GET /api/export` and
  `GET /api/privacy/audit`.