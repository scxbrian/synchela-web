// Plan → Tax: tax paid this year as far as SyncHela can see it (the phone's Tax tab).
// PAYE, SHIF, Housing Levy and NSSF from the Pay setup, VAT printed on scanned receipts, the
// rates used (each with the date it took effect) and rates still waiting to be checked.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { errorNotice, proLock } from "../components/notice.js";
import { ledgerSwitch } from "../components/view-switch.js";
import { openPlanSheet } from "../components/plan-sheet.js";

const thisYear = () => new Date().getFullYear();

function line(l) {
  return html`
    <li class="tax-line">
      <details>
        <summary>
          <span class="row-title">${l.label}</span>
          <span class="amount num">${formatKES(l.amount_minor, { cents: false })}</span>
        </summary>
        ${l.monthly_minor != null ? html`<p class="row-meta num">${formatKES(l.monthly_minor, { cents: false })} a month</p>` : ""}
        <p class="field-hint">${l.basis || "Nothing to count yet."}</p>
      </details>
    </li>
  `;
}

function page(d, year) {
  const pay = d.lines.filter((l) => l.group === "pay");
  const savings = d.lines.filter((l) => l.group === "savings" && Number(l.amount_minor) !== 0);
  const spending = d.lines.filter((l) => l.group !== "pay" && l.group !== "savings");
  return html`
    <div class="stack stack--gap4">
      ${ledgerSwitch("tax")}
      <div class="tax-year">
        <h2 class="card-title">Tax in ${year}</h2>
        <div class="tax-year-btns">
          <button type="button" class="chip-btn" data-year="${year - 1}">‹ ${year - 1}</button>
          ${year < thisYear() ? html`<button type="button" class="chip-btn" data-year="${year + 1}">${year + 1} ›</button>` : ""}
        </div>
      </div>

      <section class="card">
        <span class="eyebrow">Tax you've paid, as far as SyncHela can see</span>
        <strong class="tax-total num">${formatKES(d.total_minor, { cents: false })}</strong>
        <p class="field-hint">${d.note}</p>
      </section>

      ${d.locked ? proLock({
        title: "Where it went",
        body: "See PAYE, SHIF, the Housing Levy, NSSF and the VAT on your receipts line by line, earlier years, and an export for filing.",
        cta: "What's in Pro",
      }) : html`
      <section class="card">
        <div class="card-head"><h2 class="card-title">From your pay</h2></div>
        ${d.pay_locked
          ? html`<p class="row-meta">PAYE, SHIF, Housing Levy and NSSF come from Pay, which is in Pro.</p>
              <button type="button" class="btn btn-soft" data-see-plans>What's in Pro</button>`
          : !d.has_pay
            ? html`<p class="row-meta">Set up your salary in Plan → Pay to see PAYE, SHIF, Housing Levy and NSSF here.</p>
                <a class="btn btn-soft" href="#pay">Open Pay</a>`
            : html`<ul class="rows">${pay.map(line)}</ul>`}
      </section>

      <section class="card">
        <div class="card-head"><h2 class="card-title">On what you buy</h2></div>
        <ul class="rows">${spending.map(line)}</ul>
        <p class="field-hint">Scan receipts in the phone app and the VAT printed on them adds up here.</p>
      </section>

      ${savings.length
        ? html`<section class="card">
            <div class="card-head"><h2 class="card-title">On what you earn from savings</h2></div>
            <ul class="rows">${savings.map(line)}</ul>
          </section>`
        : ""}

      <section class="card">
        <div class="card-head"><h2 class="card-title">Export for filing</h2></div>
        <p class="field-hint">A spreadsheet of ${d.year}: each tax, its monthly figure, what it was worked out from, and the rates used. Bring it when you file on iTax.</p>
        <button type="button" class="btn btn-soft btn-block" data-tax-csv>Save ${d.year} as a spreadsheet (CSV)</button>
      </section>

      <section class="card">
        <div class="card-head"><h2 class="card-title">Rates used</h2></div>
        <ul class="rows">${(d.rates || []).map((r) => html`<li class="row"><div class="row-main">
          <span class="row-title">${r.label} · since ${formatDay(r.effective_from)}</span>
          ${r.source ? html`<span class="row-meta">${r.source}</span>` : ""}</div></li>`)}</ul>
      </section>`}
    </div>
  `;
}

const GROUPS = { pay: "From your pay", spending: "On what you buy", savings: "On savings interest" };

function shillings(minor) {
  const m = Math.abs(minor);
  return `${minor < 0 ? "-" : ""}${Math.floor(m / 100)}.${String(m % 100).padStart(2, "0")}`;
}

function cell(value) {
  let s = String(value ?? "");
  // A leading = + @ (or a - that isn't a number) would run as a formula in a spreadsheet.
  if (/^[=+@]/.test(s) || (/^-/.test(s) && Number.isNaN(Number(s)))) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The Tax page's export for filing (Pro, 27 Dec 2026); the phone builds the same file. */
export function taxCsv(d) {
  const row = (...cells) => cells.map(cell).join(",");
  const out = [row("Year", "Group", "Tax", "Amount (KES)", "Monthly (KES)", "Worked out from")];
  for (const l of d.lines || []) {
    out.push(row(d.year, GROUPS[l.group] || l.group, l.label, shillings(l.amount_minor),
      l.monthly_minor == null ? "" : shillings(l.monthly_minor), l.basis || ""));
  }
  out.push(row(d.year, "", "Total", shillings(d.total_minor), "", ""), "", row("Rate", "In force since", "Source"));
  for (const r of d.rates || []) out.push(row(r.label, r.effective_from, r.source || ""));
  out.push("", row(d.note || ""));
  return out.join("\n") + "\n";
}

export async function render(outlet, { signal }, year = thisYear()) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let data;
  try {
    data = await api.get("/tax/summary", { query: { year }, signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, html`<div class="stack stack--gap4">${ledgerSwitch("tax")}${errorNotice(error)}</div>`);
    return;
  }
  setHTML(outlet, page(data, year));
  outlet.querySelectorAll("[data-year]").forEach((b) =>
    b.addEventListener("click", () => render(outlet, { signal }, Number(b.dataset.year))));
  outlet.querySelector("[data-see-plans]")?.addEventListener("click", () => openPlanSheet({ reason: "Pay" }));
  outlet.querySelector("[data-tax-csv]")?.addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([taxCsv(data)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `SyncHela-tax-${data.year}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
