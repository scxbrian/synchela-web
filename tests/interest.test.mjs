import { test } from "node:test";
import assert from "node:assert/strict";

test("a fund reads after and before the tax, in its own currency", async () => {
  const { inCurrency, savingLines } = await import("../app/js/views/interest.js");
  assert.equal(inCurrency(4000, "USD"), "USD 40.00");
  assert.equal(inCurrency(4000), "KES 40.00");
  assert.deepEqual(
    savingLines({ rate_pct: 10.6, gross_rate_pct: 12.5, earned_year_minor: 4000, tax_year_minor: 706, currency: "USD" }, 15),
    ["After the 15% tax. 12.5% before it.", "Earned USD 40.00 in the last year, about USD 7.06 tax kept."],
  );
  assert.equal(savingLines({ rate_pct: null, earned_year_minor: 100, currency: "KES" }, 15)[0], "Too little history to tell the rate yet.");
});
