// Cloudflare Worker for synchela.scxlabs.co.ke.
// Static files (landing at /, web app at /app/, the APK in /downloads/) are served straight from
// the assets in this repo, with _headers and _redirects applied. Only /api/* reaches this code
// (see run_worker_first in wrangler.jsonc): it forwards to the API server, so the browser only
// ever talks to this one origin.

const API_ORIGIN = "https://server.tail24046f.ts.net:8443";

async function proxyApi(request) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, API_ORIGIN);

  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Host", url.host);
  headers.set("X-Forwarded-Proto", "https");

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
    if (pathname === "/api" || pathname.startsWith("/api/")) return proxyApi(request);
    return env.ASSETS.fetch(request);
  },
};
