import { test } from "node:test";
import assert from "node:assert/strict";

// A fetch that answers like the server: tagged pages carry W/"v<n>...", and the copy's tag back gets 304.
function server() {
  const calls = [];
  let version = 1;
  globalThis.window = { FINANCE_CONFIG: { apiBase: "same-origin" }, dispatchEvent() {} };
  globalThis.location = { origin: "https://example.test", hostname: "example.test" };
  globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  globalThis.fetch = async (url, init) => {
    const tag = `W/"v${version}.2026-12-23.pro"`;
    calls.push({ url: String(url), method: init.method, inm: init.headers["If-None-Match"] });
    if (init.method !== "GET") { version += 1; return new Response("{}", { status: 200 }); }
    if (init.headers["If-None-Match"] === tag) return new Response(null, { status: 304, headers: { ETag: tag } });
    return new Response(JSON.stringify({ v: version }), { status: 200, headers: { ETag: tag, "Content-Type": "application/json" } });
  };
  return calls;
}

test("a page opened again comes from the saved copy, and a change makes it ask again", async () => {
  const calls = server();
  const { api, clearSavedPages } = await import("../app/js/api/client.js");
  clearSavedPages();
  assert.deepEqual(await api.get("/overview"), { v: 1 });
  assert.deepEqual(await api.get("/overview"), { v: 1 });
  assert.equal(calls.length, 1, "seen seconds ago: no request at all");

  await api.post("/transactions", { a: 1 });
  const out = await api.get("/overview");
  assert.deepEqual(out, { v: 2 });
  assert.equal(calls.at(-1).inm, 'W/"v1.2026-12-23.pro"', "the old copy's tag is sent");

  out.v = 99; // a view changing what it got must not change the copy
  clearSavedPages();
  assert.deepEqual(await api.get("/overview"), { v: 2 });
  assert.equal(calls.at(-1).inm, undefined, "sign-out drops the copies");
});

test("pages outside the tagged list are never kept", async () => {
  const calls = server();
  const { api, clearSavedPages } = await import("../app/js/api/client.js");
  clearSavedPages();
  await api.get("/notifications");
  await api.get("/notifications");
  assert.equal(calls.length, 2);
});
