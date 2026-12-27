import { test } from "node:test";
import assert from "node:assert/strict";
import { taxCsv } from "../app/js/views/tax.js";

test("tax export: lines, total and rates as spreadsheet rows", () => {
  const csv = taxCsv({
    year: 2026, total_minor: 1234505, note: "Estimates, not a tax return.",
    lines: [
      { code: "paye", label: "PAYE", group: "pay", amount_minor: 1200000, monthly_minor: 100000, basis: "From your Pay setup, for 12 months of 2026" },
      { code: "vat", label: "=VAT", group: "spending", amount_minor: 34505, monthly_minor: null, basis: null },
    ],
    rates: [{ label: "PAYE", effective_from: "2023-07-01", source: "Finance Act 2023" }],
  }).split("\n");
  assert.equal(lines(csv, 1), '2026,From your pay,PAYE,12000.00,1000.00,"From your Pay setup, for 12 months of 2026"');
  assert.equal(lines(csv, 2), "2026,On what you buy,'=VAT,345.05,,");
  assert.equal(lines(csv, 3), "2026,,Total,12345.05,,");
  assert.ok(csv.includes("PAYE,2023-07-01,Finance Act 2023"));
});

function lines(all, i) { return all[i]; }
