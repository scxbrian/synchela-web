// Wealth › Interest (#interest, 27 Dec 2026): what each savings account and money market fund
// earns after the 15% withholding tax and before it (the rate funds advertise), in its own
// currency, beside what each loan really costs a year and over 30 days.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { errorNotice } from "../components/notice.js";
import { openPlanSheet } from "../components/plan-sheet.js";

/** 4000, "USD" -> "USD 40.00"; shillings as everywhere else. */
export function inCurrency(minor, currency = "KES") {
  const kes = formatKES(minor);
  return currency && currency !== "KES" ? kes.replace("KES", currency) : kes;
}

export function savingLines(s, taxPct) {
  const lines = [];
  if (s.gross_rate_pct != null && taxPct != null) lines.push(`After the ${taxPct}% tax. ${s.gross_rate_pct}% before it.`);
  else if (s.rate_pct == null) lines.push("Too little history to tell the rate yet.");
  const tax = s.tax_year_minor > 0 ? `, about ${inCurrency(s.tax_year_minor, s.currency)} tax kept` : "";
  lines.push(`Earned ${inCurrency(s.earned_year_minor, s.currency)} in the last year${tax}.`);
  return lines;
}

function savingRow(s, taxPct) {
  return html`<li><a class="row" href="#wallet/${encodeURIComponent(s.account_id)}">
    <span class="row-main">
      <span class="row-title">${s.name}${s.currency !== "KES" ? ` · ${s.currency}` : ""}</span>
      ${savingLines(s, taxPct).map((l) => html`<span class="row-meta">${l}</span>`)}
    </span>
    <strong class="num" data-tone="pos">${s.rate_pct != null ? `${s.rate_pct}% a year` : "—"}</strong>
  </a></li>`;
}

function loanRow(l) {
  const head = l.yearly_rate_pct != null ? `${l.yearly_rate_pct.toLocaleString("en-KE")}% a year` : l.stated_rate_pct != null ? `${l.stated_rate_pct}% a year` : l.locked ? "Pro" : "—";
  let meta = "";
  if (l.locked && l.stated_rate_pct == null) meta = html`<button type="button" class="link" data-see-plans>What it really costs is in Pro</button>`;
  else if (l.month_rate_pct != null) meta = `${l.month_rate_pct}% a month${l.fees_year_minor > 0 ? `. ${formatKES(l.fees_year_minor)} in fees over the last year` : ""}.`;
  else if (l.stated_rate_pct != null) meta = "The rate the lender states.";
  return html`<li><div class="row">
    <span class="row-main">
      <a class="row-title" href="#loan/${encodeURIComponent(l.id)}">${l.name}</a>
      ${meta ? html`<span class="row-meta">${meta}</span>` : ""}
      ${l.owed_minor > 0 ? html`<span class="row-meta">Owed now: ${formatKES(l.owed_minor)}</span>` : ""}
    </span>
    <strong class="num" data-tone="${head === "Pro" ? "" : "neg"}">${head}</strong>
  </div></li>`;
}

function page(d) {
  return html`<div class="stack stack--gap4">
    <section class="card">
      <p class="row-meta">Interest over the last year</p>
      <p class="num" data-tone="pos"><strong>Earned ${formatKES(d.earned_year_minor)}</strong></p>
      ${d.fees_year_minor > 0 ? html`<p class="num" data-tone="neg">Paid on loans ${formatKES(d.fees_year_minor)}</p>` : ""}
      ${d.tax_year_minor > 0 && d.tax_rate_pct != null ? html`<p class="field-hint">About ${formatKES(d.tax_year_minor)} of withholding tax (${d.tax_rate_pct}%) was kept before your interest arrived.</p>` : ""}
    </section>
    <section class="card" aria-label="Savings and funds">
      <div class="card-head"><h3 class="card-title">Savings and funds</h3></div>
      ${d.savings.length ? html`<ul class="rows">${d.savings.map((s) => savingRow(s, d.tax_rate_pct))}</ul>`
        : html`<p class="row-meta">No interest has arrived in a savings account or fund yet. It shows here once a fund adds some.</p>`}
    </section>
    <section class="card" aria-label="Loans">
      <div class="card-head"><h3 class="card-title">Loans</h3></div>
      ${d.loans.length ? html`<ul class="rows">${d.loans.map(loanRow)}</ul>` : html`<p class="row-meta">No loans in the last year.</p>`}
    </section>
    <p class="field-hint">Rates are worked out from what actually arrived or was charged, so they're estimates. A fund's rate before tax is the one fund managers advertise; after tax is what you get.</p>
  </div>`;
}

export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let data;
  try {
    data = await api.get("/wealth/interest", { signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, errorNotice(error));
    return;
  }
  setHTML(outlet, page(data));
  outlet.querySelectorAll("[data-see-plans]").forEach((b) => b.addEventListener("click", () => openPlanSheet({ reason: "Loans" })));
}
