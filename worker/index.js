// Cloudflare Worker for synchela.scxlabs.co.ke.
// Static files (landing at /, web app at /app/) are served straight from the assets in this repo,
// with _headers and _redirects applied. Only /api/*, /download/android, /c/<code> and /i/<code> reach this code (see
// run_worker_first in wrangler.jsonc): /api/* is forwarded to the API server, so the browser only
// ever talks to this one origin, and /download/android sends the APK in apk/.

// The API server's address is a Worker secret (`npx wrangler secret put API_ORIGIN`), not in this
// public repo. The API refuses any call without PROXY_SECRET anyway (REQUIRE_PROXY=on).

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

// The newest APK is a file in this site (apk/SyncHela.apk, its version in apk/version.txt),
// replaced at every release with tools/update-apk.sh. It downloads as SyncHela-1.0.37.apk.
async function downloadApk(request, env) {
  const asset = (path) => env.ASSETS.fetch(new Request(new URL(path, request.url)));
  try {
    const [file, label] = await Promise.all([asset("/apk/SyncHela.apk"), asset("/apk/version.txt")]);
    if (!file.ok || !file.body) throw new Error(`apk ${file.status}`);
    const version = label.ok ? (await label.text()).trim() : "";
    const headers = new Headers({
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="SyncHela${/^[\d.]+$/.test(version) ? `-${version}` : ""}.apk"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const size = file.headers.get("Content-Length");
    if (size) headers.set("Content-Length", size);
    if (request.method === "HEAD") {
      await file.body.cancel();
      return new Response(null, { status: 200, headers });
    }
    return new Response(file.body, { status: 200, headers });
  } catch {
    return downloadUnavailable();
  }
}

// A plain page that says to try again, with the support address.
function downloadUnavailable() {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SyncHela download</title><body style="font-family:system-ui,sans-serif;background:#0d1512;color:#f2f5f3;padding:40px 24px;max-width:520px;margin:auto">
<h1 style="font-size:22px">The download is busy</h1><p style="color:#b9c4be;line-height:1.5">Please try again in a few minutes.
If it keeps happening, email <a style="color:#1fd28a" href="mailto:support@scxlabs.co.ke">support@scxlabs.co.ke</a>.</p></body>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" } },
  );
}

// /c/<CODE> (a challenge) and /i/<CODE> (a friend's invite): one page each for every code, which
// reads the code from the address. On Android with the app, App Links open the app first.
async function codePage(request, env, folder) {
  const page = await env.ASSETS.fetch(new Request(new URL(folder, request.url), { headers: request.headers }));
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(page.body, { status: page.ok ? 200 : page.status, headers });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return proxyApi(request, env);
    if (pathname === "/download/android") return downloadApk(request, env);
    if (/^\/c\/[A-Za-z0-9 %-]{4,40}$/.test(pathname)) return codePage(request, env, "/c/");
    if (/^\/i\/[A-Za-z0-9 %-]{4,40}$/.test(pathname)) return codePage(request, env, "/i/");
    return env.ASSETS.fetch(request);
  },
};
