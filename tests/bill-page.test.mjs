import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";
import { resolveRoute } from "../app/js/router.js";

const USER = { id: "u1", email: "a@b.co" };
const outlet = () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
const months = (n) => Array.from({ length: n }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, minor: 150000, count: 1 }));

test("each bill has its own address", () => {
  assert.deepEqual(resolveRoute("#bill/b1", USER), { name: "bill", params: { id: "b1" }, redirected: false });
});

test("a Kenya Power bill shows units, the price per unit and where the money went", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.fetch = async () => jsonResponse({ bill: {
    id: "b1", name: "Kenya Power", kind: "topup", auto: true, remind: false, cadence: "monthly", amount_minor: 150000, next_due: "2027-01-05",
    months: months(12), total_minor: 1800000, count: 12, monthly_average_minor: 150000,
    meter: { months: [{ month: "2026-12", units: 52.3, paid_minor: 150000, token_minor: 110000, other_minor: 40000, per_unit_minor: 2868, estimate: { vat_minor: 20000, fuel_forex_minor: 15000, levies_minor: 5000 } }], units: 52.3, paid_minor: 150000,
      token_minor: 110000, other_minor: 40000, per_unit_minor: 2868, token_per_unit_minor: 2103, estimate: { vat_minor: 20000, fuel_forex_minor: 15000, levies_minor: 5000 } },
    payments: [{ on: "2026-12-05", amount_minor: 150000, transaction_id: "t1", name: "KPLC PREPAID" }],
  } });
  const { render } = await import("../app/js/views/bill.js");
  const o = outlet();
  await render(o, { signal: undefined, params: { id: "b1" } });
  const page = String(o.innerHTML);
  for (const text of ["Prepaid · about KES 1,500 a month", "We track this automatically", "Reminders are off", "Not a bill",
    "52.3 units for KES 1,500", "KES 28.68 <small>a unit</small>", "KES 21.03", "Electricity (your tokens)", "73%", "≈ VAT (16%)", "Payments · KES 1,500 · 1", "data-tx-id=\"t1\""]) {
    assert.ok(page.includes(text), text);
  }
});

test("a water bill shows what the company says is owed", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.fetch = async () => jsonResponse({ bill: {
    id: "b2", name: "ELDOWAS", kind: "bill", cadence: "monthly", amount_minor: 80000, next_due: "2027-01-10", months: months(3), total_minor: 240000, count: 3,
    water: { provider: "ELDOWAS", owed_minor: 45000, accounts: [{ account_suffix: "1234", owed_minor: 45000, owed_on: "2026-12-20", notices: [{ kind: "paid", amount_minor: 80000, on: "2026-12-10" }] }] },
    payments: [],
  } });
  const { render } = await import("../app/js/views/bill.js");
  const o = outlet();
  await render(o, { signal: undefined, params: { id: "b2" } });
  const page = String(o.innerHTML);
  for (const text of ["What ELDOWAS says you owe", "Owed now", "KES 450.00", "Payment received", "No payments seen yet."]) {
    assert.ok(page.includes(text), text);
  }
  assert.ok(!page.includes("Not a bill"), "only a bill tracked for you can be turned away");
});

test("Home's spotted bills leave out loans and show three at most", async () => {
  installBrowser();
  const { spottedCard } = await import("../app/js/views/bills.js");
  const s = (n, group = "bill") => ({ name: `Payee ${n}`, match_key: `k${n}`, amount_minor: 100000, cadence: "monthly", group });
  assert.equal(spottedCard({ suggestions: [s(1, "loan")] }), "");
  const card = String(spottedCard({ suggestions: [s(1), s(2), s(3), s(4), s(5, "loan")] }));
  assert.ok(card.includes("Bills we spotted") && card.includes("See all 4") && card.includes("Payee 3") && !card.includes("Payee 4"));
});
