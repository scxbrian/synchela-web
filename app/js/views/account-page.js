// One account's own page (#wallet/<id>), laid out as a category's: balance with the estimated rate
// beside it, money in and out, what it earns, its statement, and every entry.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { errorNotice } from "../components/notice.js";
import { inCurrency } from "./interest.js";
import { count, detailHeader, historyCard, PAGE_SIZE, spanOf, stat, wireDetail } from "../components/detail-page.js";

const SUBTYPES = {
  mpesa: "Mobile money", bank: "Bank account", cash: "Cash", mmf: "Money market fund", savings: "Savings",
  sacco: "SACCO", chama: "Chama", shares: "Shares", bond: "T-bill or bond", pension: "Pension",
  policy: "Policy", property: "Land", investment: "Investment", card: "Credit card", loan: "Loan",
};
const kes = (minor) => formatKES(minor, { cents: false });

function interestCard(i) {
  return html`
    <section class="card" aria-label="What it earns">
      <div class="card-head"><h3 class="card-title">What it earns</h3></div>
      <p class="row-meta detail-wrap">About ${inCurrency(i.monthly_minor, i.currency)} a month on average, ${inCurrency(i.this_year_minor, i.currency)} so far this year.</p>
      ${i.last_on ? html`<p class="row-meta detail-wrap">Last: ${inCurrency(i.last_minor, i.currency)} on ${formatDay(i.last_on.slice(0, 10))}.</p>` : ""}
      ${i.rate_pct != null && i.gross_rate_pct != null && i.tax_rate_pct != null
        ? html`<p class="row-meta detail-wrap">About ${i.rate_pct}% a year after the ${i.tax_rate_pct}% tax, ${i.gross_rate_pct}% before it (the rate funds advertise).</p>`
        : ""}
      ${i.tax_rate_pct != null && i.tax_this_year_minor > 0
        ? html`<p class="row-meta detail-wrap">Withholding tax (${i.tax_rate_pct}%) already taken this year: about ${inCurrency(i.tax_this_year_minor, i.currency)}.</p>`
        : ""}
      <p class="field-hint">The rate and the tax are estimates.</p>
    </section>
  `;
}

function statementCard(name, s) {
  return html`
    <section class="card stack" aria-label="Statement">
      <div class="card-head"><h3 class="card-title">Statement</h3></div>
      <p class="row-meta detail-wrap">${s.lines > 0
        ? `${count(s.lines, "line")} imported, ${spanOf(s.from, s.to)}. Upload a newer one to fill any gaps.`
        : `Messages can miss things. Upload the ${name} statement to fill in its full history.`}</p>
      <a class="btn ${s.lines > 0 ? "btn-soft" : "btn-primary"} btn-block" href="#import${s.provider_key ? `?provider=${encodeURIComponent(s.provider_key)}` : ""}">Upload statement</a>
    </section>
  `;
}

export function deleteText(d) {
  const goals = d.goals ? ` ${d.goals} savings ${d.goals === 1 ? "goal kept here goes" : "goals kept here go"} too.` : "";
  return `Its balance and history (${count(d.summary.entry_count, "entry", "entries")}) are deleted for good. ` +
    `Transfers stay in your other accounts, so those balances don't change.${goals} ` +
    "New messages won't bring it back unless you track it again. To hide it and keep everything, switch it off in Accounts instead.";
}

export async function render(outlet, { signal, params }) {
  if (!params?.id) { location.hash = "#wallets"; return; }
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--strip"></div><div class="skeleton skeleton--card"></div></div>`);
  const path = `/accounts/${encodeURIComponent(params.id)}/detail`;
  let d;
  try {
    d = await api.get(path, { query: { limit: PAGE_SIZE }, signal });
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  const a = d.account;
  const s = d.summary;
  setHTML(outlet, html`
    <div class="stack">
      ${detailHeader({
        title: a.name, subtitle: `${SUBTYPES[a.subtype] || "Account"} · ${spanOf(s.first_seen, s.last_seen)}`,
        canDelete: d.can_delete, deleteLabel: "Delete account and its data",
      })}
      <section class="card stack" aria-label="Account totals">
        <div class="stat">
          <span class="eyebrow">Balance</span>
          <div class="detail-balance">
            <span class="stat-value num${a.balance_minor < 0 ? " neg" : ""}">${kes(a.balance_minor)}</span>
            ${d.interest?.rate_pct != null ? html`<span class="rate-tag">about ${d.interest.rate_pct}% a year</span>` : ""}
          </div>
        </div>
        <div class="grid-2">
          ${stat("Money in", kes(s.total_in_minor))}
          ${stat("Money out", kes(s.total_out_minor))}
        </div>
        <div class="grid-2">
          ${stat("Number of entries", s.entry_count)}
          ${d.interest ? stat("Interest earned", formatKES(d.interest.total_minor)) : ""}
        </div>
      </section>
      ${d.interest ? interestCard(d.interest) : ""}
      ${a.kind === "asset" ? statementCard(a.name, d.statement) : ""}
      <div id="detail-history">${historyCard(d.transactions, d.total, "Entries appear here as messages and statements come in.")}</div>
    </div>
  `);
  wireDetail(outlet, { path, data: { ...d, id: a.id, name: a.name }, signal, deleteBody: deleteText(d), backTo: "#wallets" });
}
