// Cloudflare Worker for synchela.scxlabs.co.ke.
// Static files (landing at /, web app at /app/) are served straight from the assets in this repo,
// with _headers and _redirects applied. Only /api/* and /download/android reach this code (see
// run_worker_first in wrangler.jsonc): /api/* is forwarded to the API server, so the browser only
// ever talks to this one origin, and /download/android sends the newest Android APK itself.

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

// The APK comes from this site, not GitHub: people tap Update and the file downloads straight
// away as SyncHela-1.0.36.apk. The app's repository is private, so GitHub's own links answer 404
// to everyone else; the Worker reads the newest release with a read-only token (a Worker secret:
// `npx wrangler secret put GITHUB_TOKEN`, fine-grained, Contents: read on synchela-mobile only)
// and streams the file through. The token never reaches the browser.
const REPO = "scxbrian/synchela-mobile";

async function downloadApk(request, env) {
  if (!env.GITHUB_TOKEN) return downloadUnavailable();
  const gh = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, "User-Agent": "synchela-download", "X-GitHub-Api-Version": "2022-11-28" };
  try {
    const latest = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { ...gh, Accept: "application/vnd.github+json" } });
    if (!latest.ok) throw new Error(`release ${latest.status}`);
    const release = await latest.json();
    const asset = (release.assets || []).find((a) => a.name === "SyncHela.apk") || (release.assets || []).find((a) => a.name.endsWith(".apk"));
    if (!asset) throw new Error("no apk");
    const version = String(release.tag_name || "").replace(/^v/, "");
    const file = await fetch(`https://api.github.com/repos/${REPO}/releases/assets/${asset.id}`, {
      headers: { ...gh, Accept: "application/octet-stream" }, redirect: "follow",
    });
    if (!file.ok || !file.body) throw new Error(`asset ${file.status}`);
    const headers = new Headers({
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="SyncHela${version ? `-${version}` : ""}.apk"`,
      "Content-Length": String(asset.size),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return new Response(request.method === "HEAD" ? null : file.body, { status: 200, headers });
  } catch {
    return downloadUnavailable();
  }
}

// Never a GitHub link: a plain page that says to try again, with the support address.
function downloadUnavailable() {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SyncHela download</title><body style="font-family:system-ui,sans-serif;background:#0d1512;color:#f2f5f3;padding:40px 24px;max-width:520px;margin:auto">
<h1 style="font-size:22px">The download is busy</h1><p style="color:#b9c4be;line-height:1.5">Please try again in a few minutes.
If it keeps happening, email <a style="color:#1fd28a" href="mailto:support@scxlabs.co.ke">support@scxlabs.co.ke</a>.</p></body>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "300" } },
  );
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return proxyApi(request, env);
    if (pathname === "/download/android") return downloadApk(request, env);
    return env.ASSETS.fetch(request);
  },
};
