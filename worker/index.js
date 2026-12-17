// Cloudflare Worker for synchela.scxlabs.co.ke.
// Static files (landing at /, web app at /app/) are served straight from the assets in this repo,
// with _headers and _redirects applied. Only /api/* and /download/android reach this code (see
// run_worker_first in wrangler.jsonc): /api/* is forwarded to the API server, so the browser only
// ever talks to this one origin, and /download/android goes to the newest Android release.

// The API server's address is a Worker secret (`npx wrangler secret put API_ORIGIN`), not in this
// public repo. The API refuses any call without PROXY_SECRET anyway (REQUIRE_PROXY=on).

// Every tagged release attaches the APK under this fixed name too (synchela-mobile's
// android-apk.yml), and "latest" skips test builds, so this is always the newest version.
const ANDROID_APK = "https://github.com/scxbrian/synchela-mobile/releases/latest/download/SyncHela.apk";

async function proxyApi(request, env) {
  if (!env.API_ORIGIN) {
    return new Response('{"detail":"The server is not configured."}', {
      status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);

  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Proto", "https");

  // The API sees this Worker's Cloudflare address, shared by many visitors, so pass on the
  // visitor's own address for rate limiting. The API believes it only with the shared secret
  // (a Worker secret: `npx wrangler secret put PROXY_SECRET`), and anything a visitor sent
  // under these names is dropped first.
  headers.delete("X-Synchela-Client-IP");
  headers.delete("X-Synchela-Proxy-Key");
  const visitor = request.headers.get("CF-Connecting-IP");
  if (env.PROXY_SECRET && visitor) {
    headers.set("X-Synchela-Client-IP", visitor);
    headers.set("X-Synchela-Proxy-Key", env.PROXY_SECRET);
  }

  const init = { method: request.method, headers, redirect: "manual" };
  if (!["GET", "HEAD"].includes(request.method)) {
    init.body = request.body;
    init.duplex = "half";
  }

  const response = await fetch(target.toString(), init);
  const out = new Headers(response.headers);
  out.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: out });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return proxyApi(request, env);
    if (pathname === "/download/android") {
      return new Response(null, { status: 302, headers: { Location: ANDROID_APK, "Cache-Control": "no-store" } });
    }
    return env.ASSETS.fetch(request);
  },
};
