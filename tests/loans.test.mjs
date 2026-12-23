import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";

const loan = (id, name, extra = {}) => ({ id, name, owed_minor: 100000, fees_year_minor: 100, cost: { fees_minor: 5000, per_1000_minor: 100, yearly_rate_pct: 62 }, ...extra });

test("Loans shows three loans, a See more button, and no cost boxes on the page", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.location.hash = "#loans";
  globalThis.fetch = async () => jsonResponse({
    bills: [], suggestions: [], usage: {},
    loans: [loan("1", "Hustler Fund"), loan("2", "Zenka loan"), loan("3", "Okoa Jahazi"), loan("4", "M-KOPA loan"), loan("5", "Branch loan")],
  });
  const { render } = await import("../app/js/views/bills.js");
  const outlet = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  await render(outlet, { signal: undefined });
  const page = String(outlet.innerHTML);
  for (const shown of ["Hustler Fund", "Zenka loan", "Okoa Jahazi"]) assert.ok(page.includes(shown), shown);
  for (const hidden of ["M-KOPA loan", "Branch loan", "loan-real-cost"]) assert.ok(!page.includes(hidden), hidden);
  assert.match(page, /See 2 more/);
});

test("Bills & subs leaves loans to their own view", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.location.hash = "#bills";
  globalThis.fetch = async () => jsonResponse({
    bills: [{ id: "b1", name: "Netflix", group: "subscription", cadence: "monthly", amount_minor: 110000, next_due: "2027-01-02", days_until: 10 },
      { id: "b2", name: "Tala repayment", group: "loan", cadence: "monthly", amount_minor: 300000, next_due: "2027-01-02", days_until: 10 }],
    suggestions: [], usage: {}, loans: [loan("1", "Hustler Fund")],
  });
  const { render } = await import("../app/js/views/bills.js");
  const outlet = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] };
  await render(outlet, { signal: undefined });
  const page = String(outlet.innerHTML);
  assert.ok(page.includes("Netflix") && page.includes("Subscriptions"));
  for (const hidden of ["Hustler Fund", "Tala repayment"]) assert.ok(!page.includes(hidden), hidden);
});
