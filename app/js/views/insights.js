import { api, isAbort } from "../api/client.js";
import { getState, subscribe } from "../state.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatRange, todayISO } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { errorNotice, notice } from "../components/notice.js";
import { mountPeriodStepper } from "../components/month-nav.js";

function toLocalISO(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function outflowLabel(granularity, anchorDate) {
  if (granularity === "day") return anchorDate === todayISO() ? "Today's outflow" : "Daily outflow";
  if (granularity === "week") return "Weekly outflow";
  if (granularity === "year") return "Yearly outflow";
  if (granularity === "all") return "All-time outflow";
  return "Monthly outflow";
}

function computeScoresFromOverview(ov, categories) {
  const income = Number(ov.summary?.income_minor || 0);
  const spent = Number(ov.summary?.expenses_minor || 0);
  const saved = Number(ov.summary?.saved_minor || 0);

  const savingsRatePct = income > 0 ? Math.round((saved / income) * 100) : null;
  const savingsScore =
    savingsRatePct === null ? 50 : Math.max(0, Math.min(100, Math.round(savingsRatePct * 2.5)));

  const uncatRow = (categories || []).find((c) => c.name === "Uncategorised");
  const uncatMinor = Number(uncatRow?.minor || 0);
  const uncatCount = Number(uncatRow?.count || 0);
  const totalCatMinor = (categories || []).reduce((acc, c) => acc + Number(c.minor || 0), 0);
  const categorisedPct =
    totalCatMinor > 0 ? Math.max(0, Math.round(((totalCatMinor - uncatMinor) / totalCatMinor) * 100)) : 100;
  const spendScore = categorisedPct;

  const overall = Math.round(savingsScore * 0.55 + spendScore * 0.45);
  return {
    overall,
    savingsScore,
    spendScore,
    savingsRatePct,
    saved_minor: saved,
    categorisedPct,
    uncategorised: uncatCount,
    uncatMinor,
  };
}

function scoreGrade(score) {
  if (score >= 80) return "Strong";
  if (score >= 60) return "Steady";
  if (score >= 40) return "Watch";
  return "Tight";
}

function enumerateDays(fromISO, toISO) {
  const cleanFrom = String(fromISO || "").slice(0, 10);
  const cleanTo = String(toISO || "").slice(0, 10);
  if (!cleanFrom || !cleanTo || cleanFrom > cleanTo) return [];

  const start = new Date(`${cleanFrom}T12:00:00`);
  const end = new Date(`${cleanTo}T12:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const diffDays = Math.round((end - start) / 86400000);
  if (diffDays > 92) return [];

  const days = [];
  for (let i = 0; i <= diffDays; i += 1) {
    const d = new Date(start.getTime() + i * 86400000);
    days.push({
      iso: toLocalISO(d),
      dayNum: String(d.getDate()),
      outMinor: 0,
      inMinor: 0,
    });
  }
  return days;
}

function buildDailySeries(ov, transactions) {
  const from = ov.period?.from || `${(ov.month || todayISO().slice(0, 7))}-01`;
  const to = ov.period?.to || todayISO();
  const days = enumerateDays(from, to);

  const extractDay = (tx) => {
    const raw = tx.occurred_on || tx.occurred_at || tx.date || tx.created_at || "";
    return String(raw).slice(0, 10);
  };

  if (days.length > 0) {
    const byDay = new Map(days.map((d) => [d.iso, d]));
    for (const tx of transactions || []) {
      const dayKey = extractDay(tx);
      const bucket = byDay.get(dayKey);
      if (!bucket) continue;
      const amt = Number(tx.amount_minor || 0);
      const fee = Number(tx.fee_minor || 0);
      if (tx.kind === "expense") bucket.outMinor += amt + fee;
      else if (tx.kind === "income") bucket.inMinor += Math.max(0, amt - fee);
    }
    return days;
  }

  const map = new Map();
  for (const tx of transactions || []) {
    const iso = extractDay(tx);
    if (!iso) continue;
    if (!map.has(iso)) {
      map.set(iso, { iso, dayNum: iso.slice(5), outMinor: 0, inMinor: 0 });
    }
    const bucket = map.get(iso);
    const amt = Number(tx.amount_minor || 0);
    const fee = Number(tx.fee_minor || 0);
    if (tx.kind === "expense") bucket.outMinor += amt + fee;
    else if (tx.kind === "income") bucket.inMinor += Math.max(0, amt - fee);
  }
  return [...map.values()].sort((a, b) => a.iso.localeCompare(b.iso)).slice(-31);
}

function cashflowGraphCard(ov, transactions) {
  const series = buildDailySeries(ov, transactions);
  if (series.length === 0) return "";

  const txOut = series.reduce((s, d) => s + d.outMinor, 0);
  const summaryOut = Number(ov.summary?.expenses_minor || 0);
  const totalOut = txOut > 0 ? txOut : summaryOut;

  const peakDay = series.reduce(
    (best, d) => (d.outMinor > best.outMinor ? d : best),
    series[0],
  );
  const activeOutDays = series.filter((d) => d.outMinor > 0).length;
  const avgPerDay = Math.round(totalOut / series.length);

  const width = 360;
  const height = 152;
  const padLeft = 6;
  const padRight = 6;
  const padTop = 10;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...series.map((d) => Math.max(d.outMinor, d.inMinor)),
  );

  let runningOut = 0;
  const cumPoints = series.map((d, idx) => {
    runningOut += d.outMinor;
    return { idx, cumMinor: runningOut };
  });
  const maxCum = Math.max(1, runningOut);

  const slotW = plotW / series.length;
  const barW = Math.max(3, Math.min(12, slotW * 0.56));

  const xCenter = (idx) => padLeft + idx * slotW + slotW / 2;
  const yOut = (minor) => padTop + plotH - (minor / maxVal) * plotH;
  const yCum = (minor) => padTop + plotH - (minor / maxCum) * plotH;

  const polylinePoints = cumPoints
    .map((p) => `${xCenter(p.idx).toFixed(1)},${yCum(p.cumMinor).toFixed(1)}`)
    .join(" ");

  const firstLabel = series[0]?.dayNum || "";
  const midLabel = series[Math.floor((series.length - 1) / 2)]?.dayNum || "";
  const lastLabel = series[series.length - 1]?.dayNum || "";

  return html`
    <section class="card stack" aria-labelledby="ins-graph-title">
      <div class="card-head">
        <h2 id="ins-graph-title" class="card-title">Daily outflow &amp; pace</h2>
        <span class="eyebrow">${series.length}d</span>
      </div>

      <div class="insight-graph-wrap">
        <div class="insight-graph-legend">
          <span class="insight-legend-item">
            <span class="insight-legend-swatch insight-legend-swatch--out" aria-hidden="true"></span>
            Outflow
          </span>
          <span class="insight-legend-item">
            <span class="insight-legend-swatch insight-legend-swatch--in" aria-hidden="true"></span>
            Inflow
          </span>
          <span class="insight-legend-item">
            <span class="insight-legend-swatch insight-legend-swatch--pace" aria-hidden="true"></span>
            Cumulative spend
          </span>
        </div>

        <svg
          class="insight-svg"
          viewBox="0 0 ${width} ${height}"
          role="img"
          aria-label="Daily outflow, inflow, and cumulative spend chart"
        >
          <line class="insight-grid-line" x1="${padLeft}" y1="${padTop}" x2="${width - padRight}" y2="${padTop}" />
          <line
            class="insight-grid-line"
            x1="${padLeft}"
            y1="${(padTop + plotH / 2).toFixed(1)}"
            x2="${width - padRight}"
            y2="${(padTop + plotH / 2).toFixed(1)}"
          />
          <line class="insight-grid-line" x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" />

          ${series.map((d, idx) => {
            const cx = xCenter(idx);
            const hOut = d.outMinor > 0 ? Math.max(3, (d.outMinor / maxVal) * plotH) : 0;
            const hIn = d.inMinor > 0 ? Math.max(3, (d.inMinor / maxVal) * plotH) : 0;
            const outX = cx - barW / 2;
            const outY = padTop + plotH - hOut;
            const inX = cx - barW * 0.25;
            const inY = padTop + plotH - hIn;
            return html`
              ${hIn > 0
                ? html`<rect class="insight-bar-in" x="${inX.toFixed(1)}" y="${inY.toFixed(1)}" width="${(barW * 0.5).toFixed(1)}" height="${hIn.toFixed(1)}" rx="1.5" />`
                : ""}
              ${hOut > 0
                ? html`<rect class="insight-bar-out" x="${outX.toFixed(1)}" y="${outY.toFixed(1)}" width="${barW.toFixed(1)}" height="${hOut.toFixed(1)}" rx="1.5" />`
                : ""}
            `;
          })}

          ${runningOut > 0 && cumPoints.length > 1
            ? html`<polyline class="insight-pace-line" points="${polylinePoints}" />`
            : ""}

          <text class="insight-axis-label" x="${padLeft}" y="${height - 4}">${firstLabel}</text>
          <text class="insight-axis-label" x="${(width / 2).toFixed(1)}" y="${height - 4}" text-anchor="middle">${midLabel}</text>
          <text class="insight-axis-label" x="${width - padRight}" y="${height - 4}" text-anchor="end">${lastLabel}</text>
        </svg>

        <div class="insight-kpis">
          <div class="insight-kpi">
            <span class="eyebrow">Avg / day</span>
            <span class="insight-stat-val">${formatKES(avgPerDay, { cents: false })}</span>
          </div>
          <div class="insight-kpi">
            <span class="eyebrow">Peak day</span>
            <span class="insight-stat-val">
              ${peakDay.outMinor > 0 ? formatKES(peakDay.outMinor, { cents: false }) : "KES 0"}
            </span>
          </div>
          <div class="insight-kpi">
            <span class="eyebrow">Spend days</span>
            <span class="insight-stat-val">${activeOutDays} / ${series.length}</span>
          </div>
        </div>
      </div>
    </section>
  `;
}

function leakSignalsCard({ spent, fees, categories, channels, scores }) {
  const signals = [];

  if (scores.uncategorised > 0) {
    signals.push({
      title: `${scores.uncategorised} uncategorised ${scores.uncategorised === 1 ? "expense" : "expenses"}`,
      meta: `${formatKES(scores.uncatMinor, { cents: false })} has no category yet`,
      actionLabel: "Review",
      hash: "#categories",
    });
  }

  if (fees > 0 && spent > 0) {
    const feePct = ((fees / spent) * 100).toFixed(1);
    signals.push({
      title: `Transaction fees: ${formatKES(fees)}`,
      meta: `${feePct}% of period outflow went to transfer/paybill/withdrawal fees`,
      actionLabel: "Ledger",
      hash: "#ledger",
    });
  }

  const topChannel = (channels || [])[0];
  if (topChannel && spent > 0) {
    const chPct = Math.round((topChannel.minor / spent) * 100);
    signals.push({
      title: `Top channel: ${topChannel.name}`,
      meta: `${formatKES(topChannel.minor, { cents: false })} (${chPct}% of outflow)`,
      actionLabel: "Filter",
      query: topChannel.name,
    });
  }

  const topCat = (categories || []).find((c) => c.name !== "Uncategorised") || (categories || [])[0];
  if (topCat && spent > 0) {
    const catPct = Math.round((topCat.minor / spent) * 100);
    signals.push({
      title: `Highest category: ${topCat.name}`,
      meta: `${formatKES(topCat.minor, { cents: false })} across ${topCat.count} ${topCat.count === 1 ? "entry" : "entries"} (${catPct}%)`,
      actionLabel: "Budgets",
      hash: "#budgets",
    });
  }

  if (signals.length === 0) return "";

  return html`
    <section class="card stack" aria-labelledby="ins-signals-title">
      <div class="card-head">
        <h2 id="ins-signals-title" class="card-title">Where money moved</h2>
        <span class="eyebrow">Signals</span>
      </div>
      <ul class="insight-callout-list">
        ${signals.slice(0, 4).map(
          (sig) => html`
            <li class="insight-callout-item">
              <div class="row-main">
                <span class="row-title">${sig.title}</span>
                <span class="row-meta">${sig.meta}</span>
              </div>
              ${sig.query
                ? html`<button type="button" class="chip-btn" data-cp-name="${sig.query}">${sig.actionLabel}</button>`
                : html`<a class="chip-btn" href="${sig.hash}">${sig.actionLabel}</a>`}
            </li>
          `,
        )}
      </ul>
    </section>
  `;
}

function barRows(items, totalMinor, emptyText, { clickableCounterparty = false, maxItems = 4 } = {}) {
  const list = (items || []).slice(0, maxItems);
  if (list.length === 0) {
    return html`<p class="eyebrow">${emptyText}</p>`;
  }
  return html`
    <ul class="insight-bars">
      ${list.map((item) => {
        const pct = totalMinor > 0 ? Math.min(100, Math.round((item.minor / totalMinor) * 100)) : 0;
        const inner = html`
          <div class="insight-bar-top">
            <span class="row-title">${item.name}${clickableCounterparty ? " ›" : ""}</span>
            <span class="amount num">${formatKES(item.minor, { cents: false })} · ${pct}%</span>
          </div>
          <progress class="insight-progress" value="${pct}" max="100"></progress>
          <span class="row-meta">${item.count} ${item.count === 1 ? "transaction" : "transactions"}</span>
        `;
        return html`
          <li class="insight-bar-item">
            ${clickableCounterparty
              ? html`<button type="button" class="insight-cp-btn" data-cp-name="${item.name}">${inner}</button>`
              : inner}
          </li>
        `;
      })}
    </ul>
  `;
}

const TARGET_SAVE_PCT = 20;

/** The ledger score (25 Dec 2026, as on the phone): each part says what would raise it and goes there. */
function scoresSection(s, income) {
  const gap = income > 0 ? Math.max(0, Math.round(income * TARGET_SAVE_PCT / 100) - s.saved_minor) : 0;
  const kept = income > 0
    ? (gap > 0 ? `Keeping ${TARGET_SAVE_PCT}% would mean ${formatKES(gap, { cents: false })} more. Set a goal ›`
      : `You kept ${TARGET_SAVE_PCT}% or more. A goal puts it to work ›`)
    : "";
  const n = s.uncategorised;
  return html`
    <section class="card stack" aria-labelledby="ins-score-title">
      <div class="card-head">
        <h2 id="ins-score-title" class="card-title">Ledger score</h2>
        <span class="amount num">${s.overall} / 100 · ${scoreGrade(s.overall)}</span>
      </div>
      <div class="grid-cards">
        <div class="stack">
          <div class="insight-bar-top">
            <span class="row-title">Money kept</span>
            <span class="amount num">${s.savingsScore} / 100</span>
          </div>
          <progress class="insight-progress" value="${s.savingsScore}" max="100"></progress>
          <span class="row-meta">
            ${s.savingsRatePct !== null
              ? `${s.savingsRatePct}% of what came in · ${formatKES(s.saved_minor, { sign: true, cents: false })}`
              : "No income in this period to measure against"}
          </span>
          ${kept ? html`<a class="card-link" href="#goals">${kept}</a>` : ""}
        </div>
        <div class="stack">
          <div class="insight-bar-top">
            <span class="row-title">Spending sorted</span>
            <span class="amount num">${s.spendScore} / 100</span>
          </div>
          <progress class="insight-progress" value="${s.spendScore}" max="100"></progress>
          <span class="row-meta">${s.categorisedPct}% of spending has a category</span>
          ${n > 0 ? html`<a class="card-link" href="#categories">Sort ${n} ${n === 1 ? "payment" : "payments"} (${formatKES(s.uncatMinor, { cents: false })}) to raise this. SyncHela suggests most ›</a>` : ""}
        </div>
      </div>
    </section>
  `;
}

function page(data, transactions) {
  const ov = data.overview;
  const st = getState();
  const granularity = ov.granularity || st.granularity || "month";
  const anchorDate = ov.anchor_date || st.anchorDate || todayISO();
  const income = Number(ov.summary?.income_minor || 0);
  const spent = Number(ov.summary?.expenses_minor || 0);
  const fees = Number(ov.summary?.fees_minor || 0);
  const burnRatio = income > 0 ? Math.round((spent / income) * 100) : null;

  const categories = data.categories || [];
  const wallets = data.wallets || [];
  const channels = data.channels || [];
  const counterparties = data.counterparties || [];

  const catTotal = categories.reduce((acc, c) => acc + c.minor, 0) || spent;
  const walletTotal = wallets.reduce((acc, w) => acc + w.minor, 0) || spent;
  const channelTotal = channels.reduce((acc, ch) => acc + ch.minor, 0) || spent;
  const hasActivity = spent > 0 || income > 0 || categories.length > 0;
  const scores = computeScoresFromOverview(ov, categories);

  return html`
    <div class="stack">
      <div class="card-head">
        <p class="eyebrow">
          ${granularity === "all"
            ? "All recorded history"
            : formatRange(ov.period.from, ov.period.to)}
        </p>
        <div id="insights-period-stepper"></div>
      </div>

      <section class="card">
        <div class="stat">
          <div class="stat-head">
            <span class="tile">${icon("expense")}</span>
            <span>${outflowLabel(granularity, anchorDate)}</span>
          </div>
          <div class="stat-value stat-value--hero num">${formatKES(spent, { cents: false })}</div>
          <div class="stat-foot">
            <span>
              ${burnRatio !== null ? `${burnRatio}% of period income` : "Recorded outflows"}
              ${fees > 0 ? ` · ${formatKES(fees)} in transaction fees` : ""}
            </span>
          </div>
        </div>
      </section>

      ${cashflowGraphCard(ov, transactions)}

      ${leakSignalsCard({ spent, fees, categories, channels, scores })}

      ${scoresSection(scores, income)}

      ${!hasActivity
        ? notice({
            title: "No activity in this period yet",
            body: "Record an expense or sync M-Pesa SMS messages to unlock channel, category, and wallet trends.",
          })
        : html`
            <div class="grid-cards">
              <section class="card" aria-labelledby="ins-chan-title">
                <div class="card-head">
                  <h2 id="ins-chan-title" class="card-title">Payment channels</h2>
                </div>
                ${barRows(channels, channelTotal, "No payment channel data yet.")}
              </section>

              <section class="card" aria-labelledby="ins-cat-title">
                <div class="card-head">
                  <h2 id="ins-cat-title" class="card-title">Spending by category</h2>
                </div>
                ${barRows(categories.filter((c) => c.name !== "Uncategorised"), catTotal, "Nothing sorted into a category yet.")}
                ${scores.uncategorised > 0 ? html`<a class="card-link" href="#categories">Not sorted yet: ${formatKES(scores.uncatMinor, { cents: false })} in ${scores.uncategorised} ${scores.uncategorised === 1 ? "payment" : "payments"} · Sort ›</a>` : ""}
              </section>
            </div>

            <div class="grid-cards">
              <section class="card" aria-labelledby="ins-wallet-title">
                <div class="card-head">
                  <h2 id="ins-wallet-title" class="card-title">Outflow by wallet</h2>
                </div>
                ${barRows(wallets, walletTotal, "No wallet outflows yet.")}
              </section>

              <section class="card" aria-labelledby="ins-merch-title">
                <div class="card-head">
                  <h2 id="ins-merch-title" class="card-title">Top counterparties</h2>
                </div>
                ${barRows(counterparties, spent, "No counterparties recorded yet.", {
                  clickableCounterparty: true,
                })}
              </section>
            </div>
          `}
    </div>
  `;
}

export async function render(outlet, { signal }) {
  let activeFetch = null;
  let unmountStepper = () => {};

  const load = async () => {
    if (activeFetch) activeFetch.abort();
    const ctrl = new AbortController();
    activeFetch = ctrl;
    const onOuterAbort = () => ctrl.abort();
    signal.addEventListener("abort", onOuterAbort, { once: true });

    setHTML(
      outlet,
      html`
        <div class="stack" aria-hidden="true">
          <div class="skeleton skeleton--hero"></div>
          <div class="skeleton skeleton--card"></div>
        </div>
      `,
    );

    const st = getState();
    const granularity = st.granularity || "month";
    const dateParam =
      granularity === "month" && st.month && (!st.anchorDate || !st.anchorDate.startsWith(st.month))
        ? `${st.month}-01`
        : st.anchorDate || todayISO();

    try {
      const [data, txRes] = await Promise.all([
        api.get("/insights", {
          query: { granularity, date: dateParam },
          signal: ctrl.signal,
        }),
        api
          .get("/transactions", {
            query:
              granularity === "all"
                ? { all_time: true, granularity: "all", limit: 500, offset: 0 }
                : { granularity, date: dateParam, limit: 500, offset: 0 },
            signal: ctrl.signal,
          })
          .catch(() => ({ transactions: [] })),
      ]);
      if (signal.aborted || ctrl.signal.aborted) return;

      const list = Array.isArray(txRes)
        ? txRes
        : txRes?.transactions || txRes?.items || [];

      unmountStepper();
      setHTML(outlet, page(data, list));
      unmountStepper = mountPeriodStepper(outlet.querySelector("#insights-period-stepper"));
    } catch (err) {
      if (isAbort(err) || signal.aborted) return;
      setHTML(outlet, errorNotice(err));
    } finally {
      signal.removeEventListener("abort", onOuterAbort);
      if (activeFetch === ctrl) activeFetch = null;
    }
  };

  const onClick = (event) => {
    const cpBtn = event.target.closest("[data-cp-name]");
    if (!cpBtn) return;
    const name = cpBtn.dataset.cpName;
    if (name) sessionStorage.setItem("synchela_ledger_q", name);
    location.hash = "#ledger";
  };

  outlet.addEventListener("click", onClick);

  const unsubscribe = subscribe((_state, changed) => {
    if (changed.includes("granularity") || changed.includes("anchorDate") || changed.includes("month")) {
      load();
    }
  });

  await load();

  return () => {
    if (activeFetch) activeFetch.abort();
    unsubscribe();
    unmountStepper();
    outlet.removeEventListener("click", onClick);
  };
}