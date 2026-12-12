# synchela-web

The frontend of **SyncHela**, a personal finance ledger and cashflow tracker for Kenyan shillings: a double-entry record of income, spending, and transfers across M-Pesa, bank accounts, mobile money funds, and cash—complete with automated SMS ingestion, PDF statement imports, receipt scanning, budgets, and monthly analysis. It is written in plain HTML, CSS, and JavaScript with no framework and no build step, talking to a separate backend API.

The backend lives in its own repository: `synchela-api`.

**Status:** live on Cloudflare (`synchela.scxlabs.co.ke`, landing at `/`, app at `/app/`) and connected to `synchela-api`. The responsive PWA shell, light/dark theme boot, cookie/bearer session auth (including Google sign-in), strict `style-src 'self'` CSP compliance, and all core screens (`Overview`, `Ledger`, `Scan`, `Insights`, `Budgets`, `Categories`, `Account`, `Settings`) are deployed in production.

## Contents

1. How it works
2. Repository layout
3. Running it locally
4. Configuration
5. The API contract
6. Design decisions
7. Trade-offs and known limitations
8. Deploying to Cloudflare Pages
9. Testing checklist
10. Roadmap

## How it works

The app is a single HTML shell, `index.html`, containing the navigation rail/bottom bar, top bar, dialog sheet host, and an empty content outlet. A hash router watches the address bar (`#overview`, `#ledger`, `#insights`, `#budgets`, `#categories`, `#scan`, `#account`, `#settings`) and renders each view module into the outlet. Each view fetches data via the shared API client, builds markup through CSP-safe DOM helpers, and cleans up listeners via `AbortController`.

    browser
      |
      |-- static files (Cloudflare Pages): index.html, css/, js/, assets/
      |
      `-- fetch /api/... --> synchela-api (FastAPI + PostgreSQL 18, behind HTTPS)

Every request goes through one module, `js/api/client.js`. Views never call `fetch` directly, keeping base URL resolution, credentials, timeouts, and error normalization in one place.

## Repository layout

    synchela-web/
    ├── index.html           # app shell and CSP headers
    ├── manifest.webmanifest # PWA manifest
    ├── sw.js                # service worker for offline shell caching
    ├── css/
    │   ├── tokens.css       # colours, type scale, spacing, light & dark themes
    │   ├── base.css         # reset, typography, form controls
    │   ├── layout.css       # shell, sidebar, mobile bottom bar, topbar
    │   ├── components.css   # buttons, cards, sheets, toasts, rows
    │   ├── polish.css       # motion, provider tints, 2x3 grids, SVG graph & CSP helpers
    │   └── views/           # screen-specific stylesheets
    ├── js/
    │   ├── theme-boot.js    # sets data-theme before first paint
    │   ├── config.js        # backend address and runtime flags
    │   ├── main.js          # app boot, auth guard, shell wiring
    │   ├── router.js        # hash routing and view lifecycle
    │   ├── state.js         # lightweight reactive store (period, user, filters)
    │   ├── api/             # client.js plus endpoint wrappers
    │   ├── lib/             # money, dates, DOM helpers, category badges, import job polling
    │   ├── components/      # entry sheet, tx detail sheet, period nav, toasts, skeletons
    │   └── views/           # overview, ledger, insights, budgets, categories, scan, account, settings
    ├── mocks/               # development fixtures, never loaded in production
    ├── assets/
    │   ├── fonts/           # self-hosted Manrope font
    │   └── icons.svg        # inline SVG symbol sprite
    ├── docs/
    │   └── api-contract.md  # endpoint and payload contract with synchela-api
    └── README.md

## Running it locally

There is nothing to install. Browsers block ES module imports over `file://`, so run any static server from the repository root:

    python -m http.server 5500

Then open `http://localhost:5500`.

## Configuration

One file, `js/config.js`:

| Setting     | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| `apiBase`   | Public HTTPS address of `synchela-api`, with no trailing slash.         |
| `useMocks`  | `true` reads `mocks/dev-data.json` instead of calling the live backend. |

With `apiBase` empty and `useMocks` false, the app reports that no backend is configured and never substitutes fake financial figures on its own.

Nothing in this repository is secret. Everything in a static site is public, so API keys, OAuth secrets, and SMS ingest tokens belong on the server.

## The API contract

`docs/api-contract.md` documents every endpoint the frontend calls along with exact request and response shapes. Because frontend and backend live in separate repositories, updates to response schemas are coordinated against this contract.

## Design decisions

### Plain HTML, CSS and JavaScript

No framework, bundler, or `node_modules` tree. Zero-build ES modules keep cold starts instant, eliminate dependency churn, and deploy directly as static assets.

### Strict Content Security Policy (`style-src 'self'`)

All layout, progress indicators, provider badge tints, and inline `<svg>` charts use CSS classes and `data-*` attributes rather than inline `style="..."` attributes so templates pass strict CSP enforcement without `unsafe-inline`.

### Hash routing

Routes use fragments (`#ledger`, `#insights`, `#budgets`). Refreshing or deep-linking never triggers server-side 404s on static hosting.

### No silent demo mode

If `synchela-api` is unreachable or returns an error, the UI surfaces an explicit notice rather than rendering stale or synthetic balances.

### Money is never a float

All amounts travel between frontend and API as integer minor units (cents) and are parsed from strings rather than floating-point math. Display formatting is centralized in `js/lib/money.js`.

### Outside data is untrusted

Merchant names, M-Pesa SMS text, and parsed statement rows are escaped/inserted as text rather than raw HTML.

### Theme before paint

`js/theme-boot.js` runs synchronously in `<head>` to apply the saved light or dark theme before first paint, preventing white flashes on dark-mode devices.

## Trade-offs and known limitations

- Templates are written as tagged template literals in JavaScript rather than compiled components.
- Without a build-time type checker, contract mismatches surface at runtime, making the testing checklist and `docs/api-contract.md` essential.
- Write actions currently require connectivity to `synchela-api` (offline write queueing is planned).

## Deploying (Cloudflare Worker)

One Worker serves `synchela.scxlabs.co.ke`: the landing page at `/`, the web app at `/app/`, the
Android APK under `/downloads/`, and `/api/*` forwarded to `synchela-api` (`worker/index.js`).
`wrangler.jsonc` holds the config; `.assetsignore` keeps tests, docs and the Worker's own code off
the site; `_headers` and `_redirects` apply as usual.

1. Cloudflare → Workers & Pages → Create → Import a repository → `synchela-web`.
   Leave the build command empty; the deploy command is `npx wrangler deploy`.
2. Add the custom domain under the Worker's Settings → Domains & Routes.
3. Add the secret `PROXY_SECRET` under Settings → Variables and Secrets (type Secret), with the
   same value as `PROXY_SECRET` in the API's `.env`. With it the API rate-limits each visitor by
   their own IP; without it every web visitor shares a few Cloudflare addresses' allowance.
4. Push to `main` to publish.

Locally: `npx wrangler dev` serves the whole site, API proxy included, on http://localhost:8787.

**New APK:** put it in `downloads/`, change line 1 of `_redirects` to its file name, push.
The public link `/download/android` never changes. Files must stay under 25 MiB.

`functions/` is the older Pages version of the API proxy, kept only while `synchela.pages.dev`
is still in use. `synchela-api` must list the site's origin in `APP_ORIGINS` and `CORS_ORIGINS`.

## Testing checklist

- [x] Renders cleanly on mobile (`375px`) and desktop viewports with bottom tab bar and desktop rail.
- [x] Light and dark themes boot with zero flash and persist across reloads.
- [x] Every navigation route opens its view cleanly and aborts in-flight requests on route changes.
- [x] Sign-in (email/password and Google) works cross-origin against `synchela-api`.
- [x] Zero `style-src 'self'` CSP violations across views, sheets, and SVG charts.
- [x] Balance discrepancy detection and reconciliation sync work against reported M-Pesa/bank balances.
- [ ] With the API unreachable, an honest error is shown everywhere without stale or fake data.
- [ ] Full keyboard navigation and labeled form controls across all dialogs and filters.

## Roadmap

- [x] Core views (`Overview`, `Ledger`, `Insights`, `Budgets`, `Categories`, `Scan`, `Account`, `Settings`) connected to `synchela-api`.
- [x] Automated M-Pesa/bank SMS forwarder setup and background PDF statement import jobs.
- [x] Interactive manual entry, transfer, anchor-balance, and transaction categorization rule sheets.
- [x] Balance mismatch detection and one-tap balance reconciliation.
- [x] Installable PWA manifest and service worker shell caching.
- [ ] Offline write queue with background sync when connectivity returns.