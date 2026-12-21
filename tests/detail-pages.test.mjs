import test from "node:test";
import assert from "node:assert/strict";

import { installBrowser, jsonResponse } from "./env.mjs";
import { resolveRoute } from "../app/js/router.js";

const USER = { id: "u1", email: "a@b.co" };
const outletFor = () => {
  const history = { innerHTML: "" };
  return {
    innerHTML: "", history, listeners: [],
    querySelector: () => history, querySelectorAll: () => [],
    addEventListener(type, fn) { this.listeners.push(fn); },
  };
};
const serve = (body) => {
  installBrowser({ origin: "https://x.example.com", hostname: "x.example.com", config: { apiBase: "same-origin" } });
  globalThis.fetch = async () => jsonResponse(body);
};
const tx = (id) => ({ id, kind: "expense", title: `Shop ${id}`, amount_minor: 10000, occurred_on: "2026-12-01", account: { id: "a", name: "Ziidi" }, category: "Food" });

test("an account and a loan each have their own address, which needs an id", () => {
  assert.deepEqual(resolveRoute("#wallet/abc", USER), { name: "wallet", params: { id: "abc" }, redirected: false });
  assert.deepEqual(resolveRoute("#loan/abc", USER), { name: "loan", params: { id: "abc" }, redirected: false });
  assert.equal(resolveRoute("#loan/abc", null).name, "login");
});

test("an account's page has the rate by the balance, the statement button and the rest of its history", async () => {
  serve({
    account: { id: "a", name: "Ziidi", kind: "asset", subtype: "mmf", balance_minor: 80644800 },
    summary: { total_in_minor: 90000000, total_out_minor: 9355200, entry_count: 240, first_seen: "2026-01-02", last_seen: "2026-12-01" },
    interest: { total_minor: 500000, this_year_minor: 500000, monthly_minor: 45000, rate_pct: 9.4, last_minor: 1500, last_on: "2026-12-01", tax_rate_pct: 15, tax_this_year_minor: 88235 },
    statement: { lines: 0, provider_key: "ziidi" }, can_delete: true, goals: 1, total: 240, transactions: [tx("1"), tx("2")],
  });
  const { render, deleteText } = await import("../app/js/views/account-page.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined, params: { id: "a" } });
  const page = String(outlet.innerHTML);
  for (const text of ["KES 806,448", "about 9.4% a year", "#import?provider=ziidi", "Withholding tax (15%)", "2 of 240", "Load 100 more (238 left)", "data-delete"]) {
    assert.ok(page.includes(text), text);
  }
  assert.match(deleteText({ summary: { entry_count: 1 }, goals: 1 }), /\(1 entry\).*1 savings goal kept here goes too/);
});

test("a loan's page adds up the lender, lists each loan and says when it clears", async () => {
  serve({
    loan: { id: "l", name: "M-KOPA loan", owed_minor: 500000, cost: null },
    summary: { total_in_minor: 2000000, total_out_minor: 1700000, interest_minor: 200000, entry_count: 9, first_seen: "2026-01-02", last_seen: "2026-12-01" },
    loan_count: 5, cleared_count: 4, average_days: 12, clear_by: { monthly_minor: 100000, months: 5, on: "2027-05-21" },
    loans: ["05", "04", "03", "02", "01"].map((m, i) => ({ from: `2026-${m}-01`, to: i ? `2026-${m}-13` : null, days: 12, borrowed_minor: 100000 * (i + 1), repaid_minor: 0, interest_minor: 5000 })),
    can_delete: true, total: 1, transactions: [tx("1")],
  });
  const { render, payoffText, pastLoanText } = await import("../app/js/views/loan-page.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined, params: { id: "l" } });
  const page = String(outlet.innerHTML);
  for (const text of ["Total borrowed", "KES 20,000", "KES 2,000.00", "At about KES 1,000 a month", "Not cleared yet · 12 days so far", "Cleared in 12 days", "See 2 more", "with Pro"]) {
    assert.ok(page.includes(text), text);
  }
  assert.ok(!page.includes("KES 5,000.00<"), "the fifth loan waits behind See more");
  assert.equal(payoffText({ loan: { owed_minor: 0 }, average_days: 0 }), "You usually clear it the same day.");
  assert.equal(pastLoanText({ to: "2026-02-01", days: 31, repaid_minor: 0, closed_minor: 5 }), "Closed by the next loan · no payments seen");
  assert.equal(pastLoanText({ to: null, days: 0 }), "Not cleared yet · since today");
});

test("a set-price loan shows received, to pay back, paid, and the interest set once", async () => {
  const { payoffText, planInterestText, otherPaymentsText } = await import("../app/js/views/loan-page.js");
  const plan = {
    received_minor: 1500000, to_repay_minor: 2060000, interest_minor: 560000, paid_minor: 100000, left_minor: 1960000,
    interest_pct: 37.3, yearly_rate_pct: 113, daily_minor: 10000, days: 206, ends_on: "2027-04-22",
  };
  serve({
    loan: { id: "m", name: "M-KOPA loan", owed_minor: 1960000, cost: null }, plan,
    other_payments: { count: 88, paid_minor: 1011100, usual_minor: 7000, from: "2022-04-16", to: "2024-10-28", accounts: [{ account: "123", count: 87, paid_minor: 1000000 }, { account: null, count: 1, paid_minor: 11100 }] },
    not_mine: [{ account: "456", count: 2, paid_minor: 6000 }],
    summary: { first_seen: "2022-04-16", last_seen: "2026-12-01", entry_count: 92, total_in_minor: 0, total_out_minor: 0, interest_minor: 0 },
    loan_count: 1, loans: [], can_delete: true, total: 0, transactions: [],
  });
  const { render } = await import("../app/js/views/loan-page.js");
  const outlet = outletFor();
  await render(outlet, { signal: undefined, params: { id: "m" } });
  const page = String(outlet.innerHTML);
  for (const text of ["You received", "KES 15,000", "You pay back", "KES 20,600", "Paid so far", "KES 1,000", "Left to pay", "Paid before these loans", "KES 10,111", "Account 123: KES 10,000 in 87 payments", "No account number: KES 111 in 1 payment", "Account 456: KES 60 in 2 payments", ">Not mine<", 'data-not-mine="false"']) {
    assert.ok(page.includes(text), text);
  }
  assert.match(payoffText({ plan, loan: {} }, "2026-12-21"), /^At KES 100 a day, the plan ends on .*2027\.$/);
  assert.match(payoffText({ plan, loan: {} }, "2027-05-01"), /KES 19,600 still to pay/);
  assert.match(planInterestText(plan), /37\.3% of what you received\. It doesn't grow\. Paid daily, that's like 113% a year\./);
  assert.match(otherPaymentsText({ count: 88, usual_minor: 7000, from: "2022-04-16", to: "2024-10-28" }), /^88 payments, usually KES 70, .*2022 to .*2024$/);
});

test("the salary card tells a raise from a bonus, and says how late pay is", async () => {
  installBrowser();
  const s = await import("../app/js/components/salary-card.js");
  assert.equal(s.paydayChange({ change: "raise", pct: 10 }), "Salary went up 10%");
  assert.equal(s.paydayChange({ change: "bonus", pct: 25 }), "Bonus: 25% more than usual");
  assert.equal(s.paydayChange({ change: "same" }), "");
  assert.equal(s.paydayTiming(-1), "1 day early");
  const tracking = { account_id: "a", account_name: "KCB", amount_minor: 6500000, pay_day: 28 };
  const late = { tracking, usual_minor: 6500000, status: "late", days_late: 2, next_due_on: "2026-11-28", paydays: [], payday_count: 0, locked: true };
  assert.match(s.nextPayText(late), /^Delayed by 2 days\. It was due /);
  assert.match(String(s.salaryCard(late)), /Into KCB · around day 28/);
  assert.match(String(s.salaryCard({ tracking: null, suggestion: { ...tracking, payer: "ACME" } })), /comes from ACME into KCB.*Yes, track it/s);
  assert.match(s.growthText({ since: "2025-01-28", pct: 20, bonus_minor: 0, late_count: 0, paydays: 9 }), /^Up 20% since .*2025 · never late$/);
});

test("the budget builder plans from spending or from income", async () => {
  installBrowser();
  const { builderRows, incomePlanText } = await import("../app/js/views/budget-builder.js");
  const d = {
    months: ["2026-11"],
    categories: [{ category_id: "c", category_name: "Shopping", suggested_minor: 1000000, months: { "2026-11": 980000 }, current_limit_minor: 500000 }],
    from_income: { basis: "cut", categories: [{ category_id: "c", category_name: "Shopping", suggested_minor: 600000, typical_minor: 980000, why: "cut" }], save_target_minor: 800000, save_minor: 300000, short_minor: 0 },
  };
  assert.equal(builderRows(d, "spend")[0].note, "Nov 9,800");
  const [earn] = builderRows(d, "earn");
  assert.equal(earn.note, "Trimmed from a usual KES 9,800 to fit what you earn");
  assert.equal(earn.current_limit_minor, 500000);
  assert.match(incomePlanText(d.from_income), /KES 3,000 to save, less than a fifth \(KES 8,000\)/);
});

test("dates on a page show years once any of it is from another year", async () => {
  const { spanOf } = await import("../app/js/components/detail-page.js");
  assert.match(spanOf("2022-04-16", "2026-12-01", "2026-12-21"), /2022 – .*2026$/);
  assert.ok(!/20\d\d/.test(spanOf("2026-01-02", "2026-12-01", "2026-12-21")));
  assert.equal(spanOf(null, null), "No entries yet");
});
