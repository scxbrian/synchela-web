import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";
import { resolveRoute } from "../app/js/router.js";

const USER = { id: "u1", email: "a@b.co" };

test("each figure has its own address", () => {
  assert.deepEqual(resolveRoute("#figure/income", USER), { name: "figure", params: { id: "income" }, redirected: false });
});

test("the comparison says more or less, coloured by whether that's good", async () => {
  installBrowser();
  const { compareText, partLink, dateFor } = await import("../app/js/views/figure.js");
  const prev = { from: "2026-11-01", to: "2026-11-30" };
  const up = compareText({ kind: "expenses", total_minor: 1320000, previous_minor: 1200000, previous_period: prev });
  assert.equal(up.tone, "neg");
  assert.ok(up.text.startsWith("KES 1,200 more than last time (10%)"), up.text);
  const bal = compareText({ kind: "balance", stock: true, total_minor: 50000, previous_minor: 80000, previous_period: prev });
  assert.equal(bal.tone, "neg");
  assert.ok(bal.text.startsWith("KES 300 down on"), bal.text);
  assert.equal(partLink("expenses", { category_id: "c1" }), "#category/c1");
  assert.equal(partLink("owed", { account_id: "a1" }), "#loan/a1");
  assert.equal(partLink("savings", { account_id: "a1" }), "#wallet/a1");
  assert.equal(dateFor({ granularity: "month", month: "2026-11", anchorDate: "2026-12-23" }), "2026-11-01");
});

test("a figure page shows the total, the bars, the parts and the entries", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  let asked = "";
  globalThis.fetch = async (url) => {
    asked = String(url);
    return jsonResponse({
      kind: "income", label: "Income", granularity: "month",
      period: { from: "2026-12-01", to: "2026-12-31" }, previous_period: { from: "2026-11-01", to: "2026-11-30" },
      total_minor: 5000000, previous_minor: 4000000, count: 3, daily_average_minor: 161290,
      history: [{ label: "Nov", from: "2026-11-01", to: "2026-11-30", minor: 4000000 }, { label: "Dec", from: "2026-12-01", to: "2026-12-31", minor: 5000000, current: true }],
      parts: [{ label: "Salary", minor: 5000000, count: 1, share_pct: 100, category_id: "c9" }],
      transactions: [{ id: "t1", kind: "income", title: "Pay", amount_minor: 5000000, occurred_on: "2026-12-20", account: { id: "a", name: "M-Pesa" }, category: "Salary" }],
    });
  };
  const { render } = await import("../app/js/views/figure.js");
  const outlet = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  await render(outlet, { signal: undefined, params: { id: "income" } });
  const page = String(outlet.innerHTML);
  assert.ok(asked.includes("/overview/figure") && asked.includes("kind=income"), asked);
  for (const text of ["KES 50,000", "KES 10,000 more than last time (25%)", "By category", "#category/c9", "data-bar=\"1\"", "Pay", "Number of entries"]) {
    assert.ok(page.includes(text), text);
  }
});
