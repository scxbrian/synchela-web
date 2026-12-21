import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";

const loan = (id, name, extra = {}) => ({ id, name, owed_minor: 100000, fees_year_minor: 100, cost: { fees_minor: 5000, per_1000_minor: 100, yearly_rate_pct: 62 }, ...extra });

test("Bills & loans shows three loans, a See more button, and no cost boxes on the page", async () => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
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
