# synchela-web

Everything at **synchela.scxlabs.co.ke**: the landing page, the SyncHela web app, the help and
unsubscribe pages, the Android download link, and the Cloudflare Worker that forwards `/api` to
`synchela-api`. Plain HTML, CSS and JavaScript: no framework and no build step.

The backend is `synchela-api`; the Android app is `synchela-mobile`.

**Status:** live on Cloudflare. The app has the same five tabs as the Android app (Home,
Ledger, Plan, Wealth, You), in light and dark themes.

## Contents

1. What's where
2. How the app works
3. Running it locally
4. Configuration
5. Tests
6. Design decisions
7. Deploying
8. Known limitations

## What's where

    synchela-web/
    ├── index.html, landing/     # the landing page at /
    ├── app/                     # the web app at /app/
    │   ├── index.html           # the shell: bottom bar / side rail, top bar, sheet host, outlet
    │   ├── manifest.webmanifest # installable on a phone's home screen
    │   ├── css/                 # tokens (both themes), base, layout, components, views/
    │   ├── js/
    │   │   ├── config.js        # app name and where the API is
    │   │   ├── theme-boot.js    # applies the saved theme before first paint
    │   │   ├── main.js, router.js, state.js
    │   │   ├── api/             # client.js: the only place that calls fetch
    │   │   ├── lib/             # money, dates, DOM helpers, plans, SMS masking (formats.js)
    │   │   ├── components/      # entry sheet, transaction sheet, period picker, view switches
    │   │   ├── views/           # one module per screen
    │   │   └── vendor/jsQR.js   # reads receipt QR codes
    │   ├── assets/              # Manrope font, icons.svg
    │   └── mocks/dev-data.json  # local development only
    ├── help/                    # /help/
    ├── unsubscribe/             # one-click email unsubscribe
    ├── worker/index.js          # the Cloudflare Worker: /api/* to the API, /download/android to
    │                            # the newest APK on GitHub, the rest static
    ├── wrangler.jsonc, _headers, _redirects, .assetsignore
    ├── docs/api-contract.md     # the endpoints the clients call
    └── tests/                   # node:test unit tests

## How the app works

`app/index.html` is one shell. A hash router (`app/js/router.js`) renders a view module into
the outlet for each address:

| Tab | Screens |
| --- | --- |
| Home | `#overview` |
| Ledger | `#ledger` (Transactions), `#categories`, `#tx/<id>`, `#category/<id>` |
| Plan | `#budgets`, `#bills` (Bills & loans), `#goals`, `#pay` |
| Wealth | `#wealth`, `#insights` (Spending breakdown) |
| You | `#account`; `#settings` (the gear) opens it at Money setup; `#wallets`, `#import` |

Plus `#login` and `#onboarding`. Each view fetches through `api/client.js`, builds markup with
the CSP-safe helpers in `lib/dom.js`, and cleans up with an `AbortController` when you leave.

    browser --> synchela.scxlabs.co.ke (Cloudflare Worker)
                  |-- static files: landing, /app/, /help/, /unsubscribe/
                  |-- /download/android --> the newest APK on the synchela-mobile GitHub releases
                  `-- /api/* --> synchela-api (with the shared PROXY_SECRET)

## Running it locally

Browsers won't load ES modules from `file://`, so serve the folder:

    npx wrangler dev                 # the whole site with the API proxy, http://localhost:8787
    python -m http.server 5500       # or just static files; open http://localhost:5500/app/

With a plain static server, set `apiBase` in `app/js/config.js` to a running API, or use mocks.

## Configuration

`app/js/config.js`:

| Setting | Meaning |
| --- | --- |
| `apiBase` | `"same-origin"` (the deployed setup: the Worker forwards `/api`), or a full address such as `http://127.0.0.1:8001` for local work |
| `useMocks` | reads `mocks/dev-data.json` instead of the API; honoured only on localhost |

Nothing here is secret: a static site is public. Keys live in the API's `.env` and in the
Worker's secrets.

## Tests

    node --test tests/router.test.mjs tests/lib.test.mjs tests/ledger.test.mjs tests/clients.test.mjs

They cover the router's sign-in guard, money and date helpers, the Ledger's requests, the
period picker, and the SMS masking shared with the app and the API.

## Design decisions

**Plain HTML, CSS and JavaScript.** No bundler and no `node_modules`: files deploy as they are.

**Strict CSP (`style-src 'self'`).** No inline `style="..."`; bars, tints and charts use classes
and `data-*` attributes.

**Hash routing.** Refreshing or deep-linking never hits a server-side 404.

**No silent demo mode.** If the API can't be reached, the app says so instead of showing old or
made-up figures. Mocks work only on localhost.

**Money is never a float.** Amounts travel as integer cents; display is in `lib/money.js`.

**Outside text is untrusted.** Merchant names, SMS text and statement rows are inserted as text.

**Theme before paint.** `theme-boot.js` runs in `<head>`, so dark mode never flashes white.

## Deploying (Cloudflare Worker)

1. Cloudflare → Workers & Pages → Create → Import a repository → `synchela-web`. Leave the build
   command empty; the deploy command is `npx wrangler deploy`.
2. Add the custom domain under the Worker's Settings → Domains & Routes.
3. Add the secret `PROXY_SECRET` (Settings → Variables and Secrets, type Secret) with the same
   value as `PROXY_SECRET` in the API's `.env`. The API uses it to rate-limit each visitor by
   their own IP, and, once `REQUIRE_PROXY=on`, to refuse anything that didn't come through here.
4. Add the secret `API_ORIGIN`: the API server's address (scheme, host and port, no path). It is
   kept out of this repo; without it every `/api/*` call answers 503.
5. Push to `main` to publish.

**New APK:** nothing to do here. Tagging a release in `synchela-mobile` attaches the APK as
`SyncHela.apk` too, and the Worker sends `/download/android` to
`github.com/scxbrian/synchela-mobile/releases/latest/download/SyncHela.apk`. "Latest" skips test
builds, so the site always hands out the newest tagged version.

`synchela-api` must list the site's origin in `APP_ORIGINS`.


## Known limitations

- No type checker: a mismatch with the API shows up at runtime, so `docs/api-contract.md` and the
  tests matter. The contract lags behind the newest endpoints (bills, goals, wealth, formats).
- Writes need a connection; there is no offline queue on the web (the Android app has one).
- The web can't read SMS. It takes statements, receipts and manual entries, and "Help add your
  bank" takes a pasted message.
