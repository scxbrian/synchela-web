// One lender's own page (#loan/<id>), laid out as a category's: everything borrowed and repaid, the
// interest, when it would be gone, each loan in turn, and every entry.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatDaySmart, todayISO } from "../lib/dates.js";
import { errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { openPlanSheet } from "../components/plan-sheet.js";
import { count, detailHeader, historyCard, PAGE_SIZE, spanOf, stat, wireDetail } from "../components/detail-page.js";
import { loanCostText, loanFacts, loanRow } from "./bills.js";

const kes = (minor) => formatKES(minor, { cents: false });
const LOANS_SHOWN = 3;

/** When what's owed would be gone at this pace; once clear, how long it usually takes. */
export function payoffText(d, today = todayISO()) {
  if (d.plan) {
    const ends = `${formatDay(d.plan.ends_on)} ${d.plan.ends_on.slice(0, 4)}`;
    return d.plan.ends_on >= today
      ? `At ${kes(d.plan.daily_minor)} a day, the plan ends on ${ends}.`
      : `The plan was to end on ${ends}, with ${kes(d.plan.left_minor)} still to pay.`;
  }
  if (d.loan.owed_minor > 0) {
    return d.clear_by
      ? `At about ${kes(d.clear_by.monthly_minor)} a month, this is cleared around ${formatDay(d.clear_by.on)} ${d.clear_by.on.slice(0, 4)}.`
      : "At the pace of the last three months, this isn't going down yet.";
  }
  if (d.average_days == null) return "";
  return d.average_days === 0 ? "You usually clear it the same day." : `You usually clear it in about ${count(d.average_days, "day")}.`;
}

/** A set-price loan's interest: fixed the day it was given. */
export function planInterestText(p) {
  return `Interest is set once, when you get the loan: ${p.interest_pct}% of what you received. It doesn't grow.` +
    (p.yearly_rate_pct ? ` Paid daily, that's like ${p.yearly_rate_pct}% a year.` : "");
}

export function otherPaymentsText(o) {
  const day = (iso) => `${formatDay(iso)} ${iso.slice(0, 4)}`;
  return `${count(o.count, "payment")}, usually ${kes(o.usual_minor)}, ${day(o.from)} to ${day(o.to)}`;
}

export const accountText = (a) => `${a.account ? `Account ${a.account}` : "No account number"}: ${kes(a.paid_minor)} in ${count(a.count, "payment")}`;

function planCard(p) {
  const paid = p.to_repay_minor > 0 ? Math.min(100, Math.round((p.paid_minor * 100) / p.to_repay_minor)) : 0;
  return html`
    <section class="card stack" aria-label="This loan">
      <div class="grid-2">
        ${stat("You received", kes(p.received_minor))}
        ${stat("You pay back", kes(p.to_repay_minor))}
      </div>
      <div class="grid-2">
        ${stat("Paid so far", kes(p.paid_minor))}
        ${stat("Left to pay", kes(p.left_minor), { tone: "neg" })}
      </div>
      <progress class="insight-progress goal-bar" max="100" value="${paid}" aria-label="Paid so far">${paid}%</progress>
      <p class="field-hint">${planInterestText(p)}</p>
    </section>
  `;
}

const accountLine = (a, notMine) => html`
  <div class="loan-account">
    <span class="row-meta detail-wrap">${accountText(a)}</span>
    ${a.account ? html`<button type="button" class="btn btn-soft btn-sm" data-loan-account="${a.account}" data-not-mine="${String(notMine)}">${notMine ? "Not mine" : "It's mine"}</button>` : ""}
  </div>`;

/** Paid outside these loans, by account number; the person says which are someone else's. */
function otherPaymentsCard(o, theirs) {
  if (!o && !theirs.length) return "";
  const accounts = o?.accounts || [];
  return html`
    <section class="card" aria-label="Paid before these loans">
      ${o
        ? html`<ul class="rows"><li class="row">
            <div class="row-main">
              <span class="row-title detail-wrap">Paid before these loans</span>
              <span class="row-meta detail-wrap">${otherPaymentsText(o)}</span>
            </div>
            <span class="amount num">${kes(o.paid_minor)}</span>
          </li></ul>`
        : ""}
      ${accounts.length > 1 || (accounts.length && theirs.length)
        ? html`<div class="loan-accounts">${accounts.map((a) => accountLine(a, true))}</div>`
        : ""}
      ${theirs.length
        ? html`<div class="loan-accounts">
            <p class="field-hint">Someone else's. In your spending, not on this loan.</p>
            ${theirs.map((a) => accountLine(a, false))}
          </div>`
        : ""}
    </section>`;
}

export function pastLoanText(l) {
  if (l.closed_minor > 0) return `Closed by the next loan · ${l.repaid_minor > 0 ? `${kes(l.repaid_minor)} seen paid` : "no payments seen"}`;
  if (!l.to) return l.days ? `Not cleared yet · ${count(l.days, "day")} so far` : "Not cleared yet · since today";
  return l.days ? `Cleared in ${count(l.days, "day")}` : "Cleared the same day";
}

function eachLoan(d, all) {
  const shown = all ? d.loans : d.loans.slice(0, LOANS_SHOWN);
  return html`
    <section class="card" aria-label="Each loan">
      <div class="card-head"><h3 class="card-title">Each loan</h3></div>
      <ul class="rows">${shown.map((l) => html`
        <li class="row">
          <div class="row-main">
            <span class="row-title">${formatDaySmart(l.from)}</span>
            <span class="row-meta bill-due" data-tone="${l.to ? "" : "neg"}">${pastLoanText(l)}</span>
          </div>
          <span class="detail-side">
            <span class="amount num">${kes(l.borrowed_minor)}</span>
            ${l.interest_minor > 0 ? html`<span class="row-meta num neg">+ ${kes(l.interest_minor)} interest</span>` : ""}
          </span>
        </li>`)}</ul>
      ${d.loans.length > LOANS_SHOWN
        ? html`<button type="button" class="btn btn-soft btn-sm" data-all-loans aria-expanded="${all}">${all ? "See fewer" : `See ${d.loans.length - LOANS_SHOWN} more`}</button>`
        : ""}
      ${all && d.loan_count > d.loans.length ? html`<p class="field-hint">The latest ${d.loans.length} of ${d.loan_count}.</p>` : ""}
    </section>
  `;
}

export async function render(outlet, { signal, params }) {
  if (!params?.id) { location.hash = "#bills"; return; }
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--strip"></div><div class="skeleton skeleton--card"></div></div>`);
  const path = `/loans/${encodeURIComponent(params.id)}`;
  let d;
  try {
    d = await api.get(path, { query: { limit: PAGE_SIZE }, signal });
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  const l = d.loan;
  const s = d.summary;
  const cost = loanCostText(l);
  const payoff = payoffText(d);
  setHTML(outlet, html`
    <div class="stack">
      ${detailHeader({
        title: l.name, subtitle: `Loan · ${spanOf(s.first_seen, s.last_seen)}`,
        canDelete: d.can_delete, deleteLabel: "Delete loan and its data",
      })}
      <section class="card stack" aria-label="Loan totals">
        <div class="grid-2">
          ${stat("Total borrowed", kes(s.total_in_minor))}
          ${stat("Total repaid", kes(s.total_out_minor))}
        </div>
        <div class="grid-2">
          ${stat("Interest and charges", formatKES(s.interest_minor), { tone: s.interest_minor > 0 ? "neg" : "" })}
          ${stat("Number of entries", s.entry_count, { meta: count(d.loan_count, "loan") })}
        </div>
      </section>
      ${d.plan ? planCard(d.plan) : ""}
      <section class="card" aria-label="Now">
        <ul class="rows">${loanRow(l, { interactive: false })}</ul>
        ${payoff ? html`<p class="row-title detail-wrap">${payoff}</p>` : ""}
        ${loanFacts(l).map((t) => html`<p class="field-hint">${t}</p>`)}
        ${cost
          ? html`<p class="loan-real-cost">${cost}</p>`
          : l.cost ? "" : html`<button type="button" class="card-link" data-see-plans>See this loan's real yearly rate with Pro</button>`}
      </section>
      ${d.loans.length ? html`<div id="each-loan">${eachLoan(d, false)}</div>` : ""}
      ${otherPaymentsCard(d.other_payments, d.not_mine || [])}
      <div id="detail-history">${historyCard(d.transactions, d.total, "Entries appear here as the lender's messages come in.")}</div>
    </div>
  `);
  outlet.addEventListener("click", async (e) => {
    const line = e.target.closest("[data-loan-account]");
    if (line) {
      line.disabled = true;
      try {
        await api.post(`${path}/not-mine`, { account: line.dataset.loanAccount, not_mine: line.dataset.notMine === "true" });
        window.dispatchEvent(new HashChangeEvent("hashchange")); // draws the page again
      } catch (err) {
        line.disabled = false;
        showToast(err?.message || "Couldn't save that.");
      }
      return;
    }
    const all = e.target.closest("[data-all-loans]");
    if (all) setHTML(outlet.querySelector("#each-loan"), eachLoan(d, all.getAttribute("aria-expanded") !== "true"));
    if (e.target.closest("[data-see-plans]")) openPlanSheet({ reason: "Bills" });
  }, { signal });
  wireDetail(outlet, {
    path, data: { ...d, id: l.id, name: l.name }, signal, backTo: "#bills",
    deleteBody: `What it says you owe and its history (${count(s.entry_count, "entry", "entries")}) are deleted for good. ` +
      "Money it sent or took stays in your other accounts, so their balances don't change. This only changes SyncHela, not what you owe the lender. " +
      "New messages won't bring it back unless you track it again in Accounts.",
  });
}
