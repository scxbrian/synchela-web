import test from "node:test";
import assert from "node:assert/strict";

import worker from "../worker/index.js";

const assets = (files) => ({
  ASSETS: { fetch: async (req) => {
    const body = files[new URL(req.url).pathname];
    return body == null ? new Response("", { status: 404 }) : new Response(body, { headers: { "Content-Length": String(body.length) } });
  } },
});
const get = (env, method = "GET") => worker.fetch(new Request("https://example.com/download/android", { method }), env);

test("the download is the site's own APK, named by its version", async () => {
  const env = assets({ "/apk/SyncHela.apk": "APKBYTES", "/apk/version.txt": "1.0.37\n" });
  const res = await get(env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Disposition"), 'attachment; filename="SyncHela-1.0.37.apk"');
  assert.equal(res.headers.get("Content-Type"), "application/vnd.android.package-archive");
  assert.equal(await res.text(), "APKBYTES");
  const head = await get(env, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("a missing file shows the try-again page, never a broken download", async () => {
  const res = await get(assets({}));
  assert.equal(res.status, 503);
  assert.match(await res.text(), /try again/);
});

test("a challenge link serves the one invite page, whatever the code", async () => {
  const env = assets({ "/c/": "<title>Join a SyncHela challenge</title>", "/c/c.css": "body{}" });
  const res = await worker.fetch(new Request("https://example.com/c/ABCD2345"), env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Join a SyncHela challenge/);
  const css = await worker.fetch(new Request("https://example.com/c/c.css"), env);
  assert.equal(await css.text(), "body{}");
});

test("a friend's invite link serves the invite page", async () => {
  const env = assets({ "/i/": "<title>You're invited to SyncHela</title>" });
  const res = await worker.fetch(new Request("https://example.com/i/WXYZ2345"), env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /invited to SyncHela/);
});
