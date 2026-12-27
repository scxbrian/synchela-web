import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser } from "./env.mjs";

installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
const { fundRow, minimumText } = await import("../app/js/views/funds.js");
const { bodyFrom, holdingLine, page } = await import("../app/js/views/holdings.js");

test("a fund shows its yield after and before tax, when it was published and where from", () => {
  const f = { name: "Cytonn MMF", manager: "Cytonn Asset Managers", currency: "KES", gross_pct: 11.1, net_pct: 9.44,
    yield_on: "2026-12-18", minimum_minor: 100000, how_to_join: "Cytonn app", website: "cytonn.com", source: "Business Daily table", month_on_example_minor: 7867, yours: true };
  const row = String(fundRow(f, 1000000));
  for (const text of ["9.44%", "11.1% before", "Yours", "Minimum to start: KES 1,000", "Cytonn app", "Business Daily table", "KES 78.67 a month"]) assert.ok(row.includes(text), text);
  assert.equal(minimumText({ minimum_minor: null }), "not published");
  assert.equal(minimumText({ minimum_minor: 0 }), "none");
  assert.ok(String(fundRow({ ...f, how_to_join: null }, 1000000)).includes("ask Cytonn Asset Managers or a licensed agent"));
});

test("holdings say what each pays and when", () => {
  assert.equal(holdingLine({ kind: "stock", quantity: 1000, price_minor: 2550, price_on: null }), "1000 shares at KES 25.50");
  assert.match(holdingLine({ kind: "tbill", face_minor: 10000000, matures_on: "2027-09-30", gain_after_tax_minor: 765000, tax_pct: 15, yield_pct: 9.92 }),
    /Pays KES 100,000 on .*gain KES 7,650 after 15% tax · 9.92% a year/);
  assert.match(holdingLine({ kind: "bond", rate_pct: 13.5, coupon_after_tax_minor: 303750, tax_pct: 10, next_coupon_on: "2027-06-02" }),
    /13.5% · KES 3,038 every six months after 10% tax · next/);
  const html = String(page({ holdings: [], total_minor: 0, next_coupon: null, can_add: true, free_limit: 3, pro: false, prices_note: "Prices you type." }));
  assert.ok(html.includes("Free keeps 3") && html.includes('data-add="bond"'));
});

test("the holdings form says what's missing", () => {
  assert.match(bodyFrom({ kind: "stock", name: "KCB", price: "40" }).message, /how many shares/);
  assert.match(bodyFrom({ kind: "bond", name: "IFB", face: "50,000", matures_on: "2040-01-01" }).message, /coupon rate/);
  assert.deepEqual(bodyFrom({ kind: "stock", name: "Safaricom", quantity: "1,000", price: "25.50" }),
    { kind: "stock", name: "Safaricom", quantity: 1000, price_minor: 2550 });
});

test("Plan With Me has its own page: start a plan, join with a code, joining is free", async () => {
  const { plansPage } = await import("../app/js/views/challenges.js");
  const html = String(plansPage([], [{ id: "a", name: "M-Shwari" }], false));
  assert.ok(html.includes("Start a plan") && html.includes("data-join") && html.includes("Joining a plan is free"));
  assert.ok(!html.includes("New challenge"));
  assert.ok(String(plansPage([], [], true)).includes("A plan needs an account"));
});
