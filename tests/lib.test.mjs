import test from "node:test";
import assert from "node:assert/strict";

import { esc, html, raw, setHTML } from "../app/js/lib/dom.js";
import { parseKES, formatKES } from "../app/js/lib/money.js";
import { currentMonth, shiftMonth, formatMonth, todayISO, formatDayLong } from "../app/js/lib/dates.js";
import { describeChange } from "../app/js/lib/delta.js";

test("html`` escapes every interpolated value unless it is marked safe", () => {
  const evil = `<img src=x onerror="alert(1)">`;
  assert.equal(String(html`<p>${evil}</p>`), "<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>");
  assert.equal(String(html`<p>${raw("<b>ok</b>")}</p>`), "<p><b>ok</b></p>");
  assert.equal(String(html`<ul>${["a", "<b>"].map((x) => html`<li>${x}</li>`)}</ul>`), "<ul><li>a</li><li>&lt;b&gt;</li></ul>");
  assert.equal(String(html`${false}${null}${undefined}${0}`), "0");
  assert.equal(esc(`'"&<>`), "&#39;&quot;&amp;&lt;&gt;");
});

test("setHTML refuses a plain string", () => {
  assert.throws(() => setHTML({}, "<p>x</p>"), TypeError);
  const el = {};
  setHTML(el, html`<p>x</p>`);
  assert.equal(el.innerHTML, "<p>x</p>");
});

test("parseKES reads amounts as exact integers of cents", () => {
  assert.equal(parseKES("1,250.50"), 125050);
  assert.equal(parseKES("KES 100"), 10000);
  assert.equal(parseKES("1.005"), null); // never rounds a third decimal
  assert.equal(parseKES("1.1"), 110);
  for (const bad of ["", ".5", "12.345", "1e3", "-5", "abc", "9".repeat(13)]) assert.equal(parseKES(bad), null, bad);
});

test("formatKES is exact, signed and grouped", () => {
  assert.equal(formatKES(125050), "KES 1,250.50");
  assert.equal(formatKES(-234000), "-KES 2,340.00");
  assert.equal(formatKES(5, { sign: true }), "+KES 0.05");
  assert.equal(formatKES(14695000, { cents: false }), "KES 146,950");
  assert.equal(formatKES(NaN), "KES —");
});

test("month arithmetic crosses years both ways", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-11", -11), "2025-12");
  assert.equal(formatMonth("2026-11"), "November 2026");
});

test("dates use the local calendar, never UTC", () => {
  // 01:30 local on the 16th must still be the 16th, whatever UTC says.
  assert.equal(todayISO(new Date(2026, 10, 16, 1, 30)), "2026-11-16");
  assert.equal(currentMonth(new Date(2026, 10, 30, 23, 59)), "2026-11");
  assert.match(formatDayLong("2026-11-14"), /Sat.*14.*Nov/);
});

test("describeChange separates direction from whether it is good news", () => {
  assert.deepEqual(describeChange(3_124_000, 3_680_000, { goodWhen: "down" }), {
    text: "15.1%", glyph: "arrow-down", tone: "pos", word: "down",
  });
  assert.equal(describeChange(110, 100, { goodWhen: "down" }).tone, "neg");
  assert.equal(describeChange(100, 0), null);
  assert.equal(describeChange(100, 100).tone, "flat");
});
// ---- Bills & loans: the real cost of borrowing ---------------------------------------------
test("a loan's real cost reads as per-1,000 and a yearly rate", async () => {
  const { loanCostText } = await import("../app/js/views/bills.js");
  const cost = { fees_minor: 207, borrowed_minor: 20700, per_1000_minor: 1000, yearly_rate_pct: 1095 };
  assert.equal(
    loanCostText({ name: "Fuliza", cost }),
    "Fuliza cost you KES 2.07 in the last 12 months: KES 10.00 for every KES 1,000 borrowed. That's like a loan at 1,095% a year.",
  );
  assert.match(loanCostText({ name: "Fuliza", cost: { ...cost, yearly_rate_pct: 182, month_rate_pct: 15 } }), /182% a year, or 15% a month\.$/);
  assert.equal(loanCostText({ name: "Fuliza", cost: null }), ""); // Free: the Pro line says it instead
  assert.equal(loanCostText({ name: "Fuliza", cost: { ...cost, fees_minor: 0 } }), "");
});

// ---- Help add your bank: masking a pasted message ----------------------------------------
test("a pasted message is masked exactly as the phone and the server mask it", async () => {
  const { maskSms, smsTokens, likelyNames, joinTokens } = await import("../app/js/lib/formats.js");
  const cases = [
    ["Ksh1,234.50 sent to 0712345678. Ref SFK7L2M9QP", "Ksh#,###.## sent to ##########. Ref XXX#X#X#XX"],
    ["Dear Customer, your A/C ****1234 was credited KES 5,000.00 on 12/12/26.",
      "Dear Customer, your A/C ****#### was credited KES #,###.## on ##/##/##."],
    ["Statement at https://bank.co.ke/s?id=9 or mail help@bank.co.ke", "Statement at [link] or mail [email]"],
    ["Your balance is Ksh 3.5M", "Your balance is Ksh #.#M"],
    ["KES150000 paid. Ksh500 fee", "KES###### paid. Ksh### fee"],
    ["Already masked: Ksh#,###.## Ref XXX#X#X#XX [hidden]", "Already masked: Ksh#,###.## Ref XXX#X#X#XX [hidden]"],
  ];
  for (const [raw, masked] of cases) {
    assert.equal(maskSms(raw), masked, raw);
    assert.equal(maskSms(masked), masked);
  }
  const tokens = smsTokens(maskSms("Dear JOHN, Ksh500 received from Mary Wanjiru Kamau on 1/2/26. Bal KES 900"));
  assert.equal(
    joinTokens(tokens, likelyNames(tokens)),
    "Dear [hidden] Ksh### received from [hidden] [hidden] [hidden] on #/#/##. Bal KES ###",
  );
});
