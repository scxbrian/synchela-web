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

#### `POST /api/auth/email/send-code` · `POST /api/auth/email/verify`

Signed in. `send-code` emails a 6-digit code to the person's own address and returns
`{"ok": true, "already_verified": false, "expires_in_minutes": 15}` (or
`"already_verified": true` and no email). `verify` takes `{"code": "123456"}` and returns the
same body as `GET /api/auth/me`. Wrong guesses are counted; too many end the code.

#### `POST /api/auth/password/forgot` · `POST /api/auth/password/reset`

Not signed in; allowed from the app (no Origin) as well as the site. `forgot` takes
`{"email"}` and always answers `{"ok": true, "expires_in_minutes": 15}`, whether or not the
address has an account. `reset` takes `{"email", "code", "new_password"}`, sets the password,
signs the account out everywhere and returns `{"ok": true}`; the caller then logs in.

#### `POST /api/auth/oauth/{provider}/native`

The app's own Google (or Apple) sign-in. Body: `{"id_token", "device_name", "display_name"?}`
(Apple sends the name only once, to the app). Returns `{"user", "token"}` like
`POST /api/auth/login` with a `device_name`: a `mobile` device token, not a cookie. A Google
account whose email isn't verified is refused.

#### `GET /api/auth/oauth/{provider}/callback` · `POST /api/auth/oauth/{provider}/callback`

Where Google (GET) and Apple (POST, form) send the browser back after `.../start`. Sets the
session cookie and redirects into the web app; not called by the clients directly.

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

#### `POST /api/accounts/{account_id}/restore`

Undoes `DELETE /api/accounts/{account_id}`: the wallet shows again and its money counts again.
Returns the account.

Account `subtype` (on create and in every account) is one of `mpesa`, `bank`, `cash`, `card`,
`savings`, `mmf`, `loan`, and for Wealth's holdings `sacco`, `chama`, `shares`, `bond`,
`investment`, `pension`, `policy`, `property`.

#### `POST /api/accounts/{account_id}/balance`

Anchors the real-world account balance with `{ "balance_minor": 125000 }`,
creating a balanced `adjustment` entry for any discrepancy.

#### `GET /api/categories/{category_id}` · `POST /api/categories/{category_id}/entries` · `POST /api/categories/recategorize`

- `GET /api/categories/{category_id}` returns category totals and entries.
- `POST /api/categories/{category_id}/entries` bulk-assigns transaction ids to a category.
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

#### `GET /api/billing/prices`

Public, no sign-in: what the landing page's pricing shows.

```json
{
  "prices": [
    {"plan": "weekly", "amount_minor": 5000, "days": 7},
    {"plan": "yearly", "amount_minor": 150000, "days": 365},
    {"plan": "lifetime", "amount_minor": 1500000, "days": null}
  ],
  "offer": {"label": "Founding member", "price_minor": 1500000, "spots_total": 500, "spots_left": 412, "sold_out": false, "ends_at": "2027-03-31T23:59:59+03:00"}
}
```

`lifetime` appears only while an offer runs and isn't sold out; `offer` is `null` otherwise.
Amounts above are examples; the server's figures are the truth.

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

### Bills and loans

#### `GET /api/bills`

```json
{
  "bills": [
    {
      "id": "…", "match_key": "kplc prepaid", "name": "KPLC", "cadence": "monthly",
      "amount_minor": 250000, "next_due": "2026-12-20", "days_until": 6,
      "status": "due_soon", "paid_this_cycle": false, "coming_up": true,
      "last_paid_on": "2026-11-19", "last_amount_minor": 250000, "remind": true
    }
  ],
  "suggestions": [
    {"match_key": "netflix", "name": "Netflix", "cadence": "monthly", "amount_minor": 110000,
     "next_due": "2026-12-28", "last_paid_on": "2026-11-28", "payments": 4}
  ],
  "monthly_total_minor": 360000,
  "next_30_days_minor": 360000,
  "usage": {"used": 1, "limit": 3, "unlimited": false, "near_limit": false, "at_limit": false},
  "loans": [
    {
      "id": "…", "name": "Fuliza", "owed_minor": 20700,
      "borrowed_month_minor": 20700, "repaid_month_minor": 0, "fees_month_minor": 207,
      "fees_year_minor": 1240, "last_borrowed_on": "2026-12-10", "due_on": "2027-01-09",
      "cost": {"fees_minor": 1240, "borrowed_minor": 120000, "per_1000_minor": 1033, "yearly_rate_pct": 365}
    }
  ]
}
```

- `cadence`: `weekly` | `monthly` | `quarterly` | `yearly`. `status`: `paid` | `upcoming` |
  `due_soon` | `overdue`.
- `suggestions` are payees paid on a regular rhythm, not yet tracked or dismissed.
- Free tracks 3 bills (`usage`); Pro, any number.
- `loans` are liability wallets of subtype `loan` (Fuliza is posted to one). `due_on` comes from
  the latest Fuliza SMS. `fees_year_minor` and `cost` are Pro and `null` on Free. `cost` covers the
  last 12 months: `per_1000_minor` is the fees for every KES 1,000 borrowed, and
  `yearly_rate_pct` the fees as a yearly rate on the average owed (each day counts its highest
  debt, so a same-day loan is one day).

#### `GET /api/bills/{bill_id}` · `POST /api/bills` · `PATCH /api/bills/{bill_id}` · `DELETE /api/bills/{bill_id}`

`POST` body: `{"name", "cadence", "amount_minor", "next_due", "match_key"?}` (from a suggestion,
pass its `match_key`). `PATCH` takes any of `name`, `cadence`, `amount_minor`, `next_due`,
`remind`. Each returns `{"bill": {…}}`, the bill as above plus `payments`:
`[{"on", "amount_minor", "transaction_id"}]`. `DELETE` stops tracking (`{"ok": true}`) and the
payee is not suggested again.

#### `POST /api/bills/dismiss` · `POST /api/bills/undismiss`

`{"match_key", "name"}`: "Not a bill" for a suggestion, and its undo.

### Savings goals

#### `GET /api/goals`

```json
{
  "goals": [
    {
      "id": "…", "name": "Emergency fund", "target_minor": 10000000, "target_date": "2027-06-30",
      "saved_minor": 2500000, "remaining_minor": 7500000, "pct": 25,
      "monthly_needed_minor": 1250000, "months_left": 6, "status": "on_track",
      "account": {"id": "…", "name": "Ziidi", "hidden": false},
      "created_on": "2026-12-14"
    }
  ],
  "total_target_minor": 10000000,
  "total_saved_minor": 2500000,
  "wallets": [{"id": "…", "name": "Ziidi", "subtype": "mmf", "balance_minor": 2500000}],
  "usage": {"used": 1, "limit": 2, "unlimited": false, "near_limit": true, "at_limit": false}
}
```

Progress is read from the linked wallet's balance; nothing about it is stored. When goals share a
wallet, the oldest fills first. `status`: `reached` | `on_track` | `behind` | `overdue`. Free keeps
2 goals; Pro, any number.

#### `GET /api/goals/{goal_id}` · `POST /api/goals` · `PATCH /api/goals/{goal_id}` · `DELETE /api/goals/{goal_id}`

`POST` body: `{"name", "target_minor", "target_date"?, "account_id"}`. `PATCH` takes any of
those (`"target_date": null` clears the date). Each returns `{"goal": {…}}`; `DELETE` returns
`{"ok": true}`.

### Wealth

#### `GET /api/wealth`

```json
{
  "as_of": "2026-12-14",
  "net_worth_minor": 41250000, "owned_minor": 43320000, "owed_minor": 2070000,
  "change_minor": 820000, "change_pct": 2.0, "added_minor": 0,
  "history": [{"month": "2026-12", "on": "2026-12-14", "net_worth_minor": 41250000}],
  "history_limited": false,
  "groups": [
    {
      "key": "savings", "label": "Savings", "total_minor": 2500000, "share_pct": 6,
      "items": [
        {"id": "…", "name": "Ziidi", "subtype": "mmf", "value_minor": 2500000,
         "put_in_minor": 2480000, "growth_minor": 20000, "growth_pct": 0.8, "rate_pct": 9.6,
         "valued_on": "2026-12-14", "stale": false, "can_value": true}
      ]
    }
  ],
  "owe": [{"id": "…", "name": "Fuliza", "owed_minor": 20700}],
  "locked": false,
  "moved": {"income_minor": 0, "spent_minor": 0, "fees_minor": 0, "growth_minor": 0, "other_minor": 0, "change_minor": 0},
  "health": {"savings_rate_pct": 18, "runway_months": 3.4, "debt_ratio_pct": 5, "fees_year_minor": 412000}
}
```

- Net worth is assets plus liabilities (liabilities are negative). `change_minor` is this month's
  change, leaving out money newly added to SyncHela this month (`added_minor`), so adding an
  old plot doesn't look like growth.
- `groups` keys: `cash`, `savings` (savings, MMFs), `investments` (SACCO, chama, shares, bonds,
  investments), `long_term` (pensions, policies; not liquid), `property`.
- `rate_pct` (savings only) is the yearly rate the balance actually earned. `stale` means the value
  is over 30 days old; `can_value` means it can be set by hand.
- Free sees 3 months of `history` (`history_limited`) and `locked: true` with `moved` and
  `health` as `null`; they are Pro.

#### `POST /api/wealth/holdings/{account_id}/value`

`{"value_minor", "on"?}` (`on` defaults to today; a future date is refused). The difference from
the ledger is posted as growth, kept out of income and spending totals. Returns
`{"account_id", "value_minor", "change_minor"}`.

### Help add your bank (shared message formats)

#### `POST /api/formats`

Masked messages from a sender SyncHela can't read yet, which the person chose to share.

```json
{"samples": [{"sender": "KCB", "body": "Ksh#,###.## withdrawn from A/C ****####. Ref XXX#X#X#XX"}]}
```

1 to 10 samples, 20 requests an hour. Clients mask before sending (every digit to `#`, letter and
digit codes of 8 or more characters to `X`/`#`, emails to `[email]`, links to `[link]`, and any
word the person tapped to `[hidden]`), and the server masks the digits again. Returns `201`
`{"saved": 1, "already_shared": 0}`; one sample is kept per person per shape (the same format
with other numbers).

### Support, waitlist and email

- `POST /api/support` (signed in): `{"topic", "message", "client"?, "device"?, "reply_email"?}`,
  `topic` one of `question`, `bug`, `sms`, `billing`, `account`, `idea`. Emails the team; returns
  `{"ok": true, "reply_to"}`.
- `GET /api/waitlist/info` (public): `{"signup": "open" | "invite"}`.
- `POST /api/waitlist` (public): `{"email", "first_name"?, "platform"?, "heard_from"?,
  "heard_from_detail"?}` returns `{"ok": true}`.
- `POST /api/email/unsubscribe?e=…&t=…` (public, the signed link in every email): returns
  `{"ok": true}`.

### Ingestion (SMS, statements, and receipts)

#### `POST /api/ingest/sms`

Rate-limited to 60 requests per minute. Parses M-Pesa, Co-op, Equity, Etica,
and Ziidi SMS messages idempotently, keyed on the provider's receipt reference
code.

#### `POST /api/ingest/sms/batch`

`{"messages": [SmsIn, …]}`, 1 to 100 at a time: how the app sends the messages already on the
phone. Returns `{"results": [{"status", "transaction_id", "reason"}, …]}` in the same order; one
message failing doesn't fail the rest.

#### `POST /api/import/statement`

Multipart form: `file` (PDF), `provider_key` (default `auto`), `password`?, `account_id`?.
Returns `{"job_id", "status": "processing", "stage", "progress"}` at once; poll
`GET /api/import/jobs/{job_id}`.

#### `POST /api/import/provider-requests`

Multipart form: `category` (`mobile_money` | `mmf` | `bank`), `institution_name`, `notes`?,
`file`? (a sample PDF, kept out of reach and deleted within 30 days). Returns
`{"id", "status": "queued"}`.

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
  `migrations/versions/0026_sms_format_samples.py` (`alembic current`
  reports `0026`).

---

## Planned / next iteration

- **Daily safe-to-spend and fee-leak alerts:** `GET /api/budgets/safe-to-spend`
  for a daily allowance, plus 30- and 90-day M-Pesa/Fuliza fee-leak summaries.
- **Bill and chama splits:** `POST /api/splits` and
  `GET /api/splits/{share_token}` with automatic M-Pesa repayment matching.
- **CSV/PDF statement export and privacy audit log:** `GET /api/export` and
  `GET /api/privacy/audit`.