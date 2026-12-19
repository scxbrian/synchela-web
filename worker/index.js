// Cloudflare Worker for synchela.scxlabs.co.ke.
// Static files (landing at /, web app at /app/) are served straight from the assets in this repo,
// with _headers and _redirects applied. Only /api/* and /download/android reach this code (see
// run_worker_first in wrangler.jsonc): /api/* is forwarded to the API server, so the browser only
// ever talks to this one origin, and /download/android sends the newest Android APK itself.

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

// The APK comes from this site, not GitHub: people tap Update and the file downloads straight
// away as SyncHela-1.0.36.apk, with no GitHub page in between. The Worker asks GitHub which
// release is newest (its redirect names the tag), then streams the file through.
async function downloadApk(request) {
  try {
    const first = await fetch(ANDROID_APK, { redirect: "manual" });
    const tagged = first.headers.get("Location") || ANDROID_APK;
    const version = (tagged.match(/\/download\/v(\d+\.\d+\.\d+)\//) || [])[1];
    const file = await fetch(tagged, { redirect: "follow" });
    if (!file.ok || !file.body) throw new Error(`GitHub answered ${file.status}`);
    const headers = new Headers({
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="SyncHela${version ? `-${version}` : ""}.apk"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const size = file.headers.get("Content-Length");
    if (size) headers.set("Content-Length", size);
    return new Response(request.method === "HEAD" ? null : file.body, { status: 200, headers });
  } catch {
    // If GitHub can't be reached, the old way still gets them the file.
    return new Response(null, { status: 302, headers: { Location: ANDROID_APK, "Cache-Control": "no-store" } });
  }
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return proxyApi(request, env);
    if (pathname === "/download/android") return downloadApk(request);
    return env.ASSETS.fetch(request);
  },
};
