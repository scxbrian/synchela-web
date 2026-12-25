// The web catching up with the phone (1.0.56): fuel and tolls, a subscription's trial, share and price.
import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";
import { resolveRoute } from "../app/js/router.js";
import { formatMoney } from "../app/js/lib/money.js";

const outlet = () => ({ innerHTML: "", querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });

test("fuel has its own address", () => {
  assert.equal(resolveRoute("#fuel", { id: "u1", email: "a@b.co" }).name, "fuel");
});

test("the fuel page shows totals, the fill-up to give litres for, stations and months", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.fetch = async () => jsonResponse({ fuel: {
    fuel_type: "diesel", fuel_minor: 1200000, toll_minor: 30000, fills: 3, trips: 2, litres: 60, cards_minor: 0,
    months: [{ month: "2026-12", fuel_minor: 1200000, toll_minor: 30000, fills: 3, trips: 2, litres: 60 }],
    stations: [{ station: "Shell Ngong Rd", minor: 1200000, fills: 3, answered: 1, per_litre_minor: 17500 }],
    epra: { since: "2026-12-15", super: 180.1, diesel: 171.4, kerosene: 160.0, yours_minor: 17500 },
    ask: { transaction_id: "t9", on: "2026-12-20", amount_minor: 400000, name: "SHELL", station: "Shell Ngong Rd", kind: "fuel" },
    payments: [{ transaction_id: "t9", on: "2026-12-20", amount_minor: 400000, name: "SHELL", station: "Shell Ngong Rd", kind: "fuel" }],
  } });
  const { render } = await import("../app/js/views/fuel.js");
  const o = outlet();
  await render(o, { signal: undefined });
  const page = String(o.innerHTML);
  for (const text of ["KES 12,000", "How many litres?", "Shell Ngong Rd", "KES 175.00 a litre", "KES 171.40", "December 2026", "data-tx-id=\"t9\""]) {
    assert.ok(page.includes(text), text);
  }
});

test("a subscription's page shows a new price, the trial's end and the person's part", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.fetch = async () => jsonResponse({ bill: {
    id: "s1", name: "Netflix", kind: "bill", group: "subscription", cadence: "monthly", amount_minor: 110000, next_due: "2027-01-05",
    months: [], total_minor: 0, count: 0, monthly_average_minor: 110000, payments: [],
    price_change: { from_minor: 110000, to_minor: 140000, on: "2026-11-05" },
    trial_ends_on: "2027-01-02",
    share: { people: 2, refs: ["0712***678"], yours_minor: 70000, back_minor: 70000, expected_back_minor: 70000 },
  } });
  const { render } = await import("../app/js/views/bill.js");
  const o = outlet();
  await render(o, { signal: undefined, params: { id: "s1" } });
  const page = String(o.innerHTML);
  for (const text of ["Price went up", "KES 1,100 → KES 1,400", "Free trial ends", "Shared by 2", "Your part KES 700"]) {
    assert.ok(page.includes(text), text);
  }
});

test("amounts in another currency carry its sign", () => {
  assert.equal(formatMoney(12050, "USD"), "$120.50");
  assert.equal(formatMoney(500000, "UGX", { cents: false }), "UGX 5,000");
  assert.equal(formatMoney(100, "KES"), "KES 1.00");
});
