import test from "node:test";
import assert from "node:assert/strict";

import { fakeElement, installBrowser, jsonResponse } from "./env.mjs";
import { resolveRoute } from "../app/js/router.js";

const USER = { id: "u1", email: "a@b.co" };
const serve = (bodies) => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  const asked = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname.replace("/api", "");
    asked.push([init.method || "GET", path, init.body]);
    return jsonResponse(bodies[path] ?? {});
  };
  return asked;
};
const outletFor = () => ({ ...fakeElement(), querySelector: () => null, querySelectorAll: () => [] });

const member = (extra) => ({ id: "m1", name: "Amina", avatar_key: null, amount_minor: 2500000, last_top_up_minor: 300000, last_top_up_on: "2026-12-20", rank: 1, you: false, ...extra });
const challenge = {
  id: "c1", code: "ABCD2345", name: "July 100k", target_minor: 10000000, ends_on: "2027-07-01", days_left: 192, ended: false,
  account_name: "M-Shwari", members_count: 2, you: { rank: 2, amount_minor: 1000000, pct: 10 },
};

test("the new pages have their own addresses", () => {
  assert.equal(resolveRoute("#notifications", USER).name, "notifications");
  assert.deepEqual(resolveRoute("#challenge/abc", USER), { name: "challenge", params: { id: "abc" }, redirected: false });
  assert.equal(resolveRoute("#challenges", null).name, "login");
});

test("notifications show what needs you first, lead somewhere, and are marked read once shown", async () => {
  const note = (id, extra) => ({ id, key: id, kind: "bill", title: "KPLC is due tomorrow", body: "Usually KES 1,000.", link: "bills", needs_you: true, at: "2026-12-21T09:00:00+00:00", read: false, ...extra });
  const asked = serve({ "/notifications": { unread: 2, needs_you: [note("1")], earlier: [
    note("2", { title: "Brian <b>joined</b>", link: "challenge/c1", kind: "challenge", needs_you: false }), note("3", { title: "Old", needs_you: false, read: true })] } });
  const { render } = await import("../app/js/views/notifications.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined });
  const page = outlet.innerHTML;
  assert.ok(page.indexOf("Needs you") < page.indexOf("Earlier"));
  for (const text of ['href="#bills"', 'href="#challenge/c1"', "Brian &lt;b&gt;joined"]) assert.ok(page.includes(text), text);
  assert.deepEqual(JSON.parse(asked.find(([m]) => m === "POST")[2]), { ids: ["1", "2"] });
});

test("a notification's link can only be a page of the app", async () => {
  const { hrefFor } = await import("../app/js/lib/notifications.js");
  assert.equal(hrefFor("loan/ab-1"), "#loan/ab-1");
  assert.equal(hrefFor("javascript:alert(1)"), "#javascriptalert1");
});

test("a challenge's board shows ranks and top-ups, and only photos kept by SyncHela", async () => {
  serve({
    "/challenges/c1": { ...challenge, members: [member({ avatar_key: "k1" }), member({ id: "m2", name: "Brian", rank: 2, you: true, amount_minor: 1000000, last_top_up_on: null })] },
    "/challenges/c1/avatars": { avatars: { k1: "https://evil.example/pixel.png" } },
  });
  const { render } = await import("../app/js/views/challenges.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined, params: { id: "c1" } });
  await new Promise((r) => setTimeout(r, 5));
  const page = outlet.innerHTML;
  for (const text of ["July 100k", "ABCD 2345", "Last top-up KES 3,000", "Brian (you)", "No top-up yet", "192 days left", "data-leave"]) assert.ok(page.includes(text), text);
  assert.ok(!page.includes("evil.example"));
});

test("Free can join one challenge; starting one names Pro", async () => {
  serve({ "/challenges": { challenges: [], accounts: [{ id: "a1", name: "M-Shwari" }], pro: false, can_join: true, can_create: false } });
  const { render } = await import("../app/js/views/challenges.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined, params: {} });
  assert.match(outlet.innerHTML, /join one challenge at a time/);
  assert.match(outlet.innerHTML, /Starting your own is part of SyncHela Pro/);
});

test("invites stay closed until launch", async () => {
  serve({ "/referrals": { enabled: false } });
  const { render } = await import("../app/js/views/invite.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined });
  assert.match(outlet.innerHTML, /Invites open soon/);
  assert.ok(!outlet.innerHTML.includes("data-share"));
});
