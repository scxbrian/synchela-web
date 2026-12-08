import { api, isAbort } from "../api/client.js";
import { getState } from "../state.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatMonth } from "../lib/dates.js";
import { icon } from "../components/icon.js";

const clamp = (n, min, max) => Math.max(min, Math.min(max, Math.round(n)));

export function computeScores(overview, txs) {
  const { income_minor = 0, expenses_minor = 0, saved_minor = 0, previous } = overview.summary || {};

  // 1. Savings Score (0-100): anchored on net savings rate (20%+ savings rate => 80+, 35%+ => 100)
  let savingsScore = 50;
  let savingsRatePct = null;
  if (income_minor > 0) {
    savingsRatePct = Math.round((saved_minor / income_minor) * 100);
    savingsScore = clamp(50 + savingsRatePct * 1.4, 0, 100);
  } else if (expenses_minor > 0) {
    savingsScore = 25;
  }

  // 2. Spend Control Score (0-100): expense-to-income ratio + month-over-month spend discipline + categorization
  let spendScore = 70;
  if (income_minor > 0) {
    const ratio = expenses_minor / income_minor;
    spendScore = clamp(105 - ratio * 55, 10, 100);
  }
  if (previous?.expenses_minor > 0 && expenses_minor > 0) {
    const deltaPct = (expenses_minor - previous.expenses_minor) / previous.expenses_minor;
    if (deltaPct <= -0.05) spendScore = clamp(spendScore + 8, 0, 100);
    else if (deltaPct >= 0.15) spendScore = clamp(spendScore - 10, 0, 100);
  }

  const expenses = txs.filter((t) => t.kind === "expense" || t.kind === "fee");
  const uncategorised = expenses.filter((t) => !t.category).length;
  const categorisedPct = expenses.length > 0 ? Math.round(((expenses.length - uncategorised) / expenses.length) * 100) : 100;
  if (uncategorised > 0) {
    spendScore = clamp(spendScore - Math.min(12, uncategorised * 2), 0, 100);
  }

  const overall = clamp((savingsScore + spendScore) / 2, 0, 100);

  return {
    overall,
    savingsScore,
    spendScore,
    savingsRatePct,
    categorisedPct,
    uncategorised,
    saved_minor,
    expenses_minor,
    prevExpenses: previous?.expenses_minor ?? null,
  };
}

function gradeLabel(score) {
  if (score >= 80) return "Strong";
  if (score >= 60) return "Steady";
  if (score >= 40) return "Watch";
  return "Tight";
}

export async function render(outlet, { signal }) {
  setHTML(
    outlet,
    html`
      <div class="stack" aria-hidden="true">
        <div class="skeleton skeleton--hero"></div>
        <div class="skeleton skeleton--card"></div>
      </div>
    `,
  );

  const month = getState().month;
  let overview;
  let txRes;
  try {
    [overview, txRes] = await Promise.all([
      api.get("/overview", { query: { month }, signal }),
      api.get("/transactions", { query: { month, limit: 200, offset: 0 }, signal }),
    ]);
  } catch (err) {
    if (isAbort(err)) return;
    throw err;
  }
  if (signal.aborted) return;

  const s = computeScores(overview, txRes.transactions || []);

  setHTML(
    outlet,
    html`
      <div class="stack">
        <p class="eyebrow">${formatMonth(overview.month)} · Ledger health</p>

        <section class="card">
          <div class="stat">
            <div class="stat-head"><span class="tile">${icon("wallet")}</span><span>Overall ledger score</span></div>
            <div class="stat-value stat-value--hero num">${s.overall} <span class="score-denom">/ 100 · ${gradeLabel(s.overall)}</span></div>
            <div class="stat-foot">
              <span>Computed from your monthly cashflow, savings rate, and ledger categorization.</span>
            </div>
          </div>
        </section>

        <div class="grid-cards">
          <section class="card stack">
            <div class="card-head">
              <h2 class="card-title">Savings score</h2>
              <span class="amount num">${s.savingsScore} / 100</span>
            </div>
            <div class="insight-track"><div class="insight-fill" data-fill="${s.savingsScore}"></div></div>
            <ul class="rows">
              <li class="row">
                <div class="row-main">
                  <span class="row-title">Net saved this period</span>
                  <span class="row-meta">${s.savingsRatePct !== null ? `${s.savingsRatePct}% of monthly income retained` : "Record income to measure savings rate"}</span>
                </div>
                <span class="amount num" data-tone="${s.saved_minor > 0 ? "pos" : ""}">${formatKES(s.saved_minor, { sign: true, cents: false })}</span>
              </li>
            </ul>
          </section>

          <section class="card stack">
            <div class="card-head">
              <h2 class="card-title">Spend discipline</h2>
              <span class="amount num">${s.spendScore} / 100</span>
            </div>
            <div class="insight-track"><div class="insight-fill" data-fill="${s.spendScore}"></div></div>
            <ul class="rows">
              <li class="row">
                <div class="row-main">
                  <span class="row-title">Categorization hygiene</span>
                  <span class="row-meta">
                    ${s.uncategorised === 0
                      ? "All expenses are categorized"
                      : `${s.uncategorised} uncategorised ${s.uncategorised === 1 ? "entry" : "entries"} — tap any row in Ledger to assign`}
                  </span>
                </div>
                <span class="amount num">${s.categorisedPct}%</span>
              </li>
              ${s.prevExpenses !== null
                ? html`
                    <li class="row">
                      <div class="row-main">
                        <span class="row-title">Period outflow comparison</span>
                        <span class="row-meta">Previous period: ${formatKES(s.prevExpenses, { cents: false })}</span>
                      </div>
                      <span class="amount num">${formatKES(s.expenses_minor, { cents: false })}</span>
                    </li>
                  `
                : ""}
            </ul>
          </section>
        </div>
      </div>
    `,
  );

  outlet.querySelectorAll(".insight-fill[data-fill]").forEach((fillEl) => {
    const pct = Math.max(0, Math.min(100, Number(fillEl.dataset.fill) || 0));
    fillEl.style.width = `${pct}%`;
  });
}