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
  const savings = d.lines.filter((l) => l.group === "savings");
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

      ${d.pending?.length
        ? html`<section class="card">
            <div class="card-head"><h2 class="card-title">Coming once checked</h2></div>
            <ul class="rows">${d.pending.map((p) => html`<li class="row"><div class="row-main">
              <span class="row-title">${p.label}</span><span class="row-meta">${p.why}</span></div></li>`)}</ul>
          </section>`
        : ""}

      <section class="card">
        <div class="card-head"><h2 class="card-title">Rates used</h2></div>
        <ul class="rows">${(d.rates || []).map((r) => html`<li class="row"><div class="row-main">
          <span class="row-title">${r.label} · since ${formatDay(r.effective_from)}</span>
          ${r.source ? html`<span class="row-meta">${r.source}</span>` : ""}</div></li>`)}</ul>
      </section>`}
    </div>
  `;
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
}
