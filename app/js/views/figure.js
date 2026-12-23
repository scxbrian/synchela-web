// A figure opened up (#figure/<kind>), as on the phone since 23 Dec 2026: Income, Expenses, Saved,
// Fees, Available balance, Total saved, Net worth, You own or You owe. The total against last time,
// how it moved over recent periods (tap a bar to go there), what it's made of, then the entries.
// The page keeps its own period, starting from Home's, so stepping here leaves Home where it was.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatDayLong, formatRange, todayISO } from "../lib/dates.js";
import { errorNotice, notice } from "../components/notice.js";
import { formatPeriodLabel, stepGranularity } from "../components/month-nav.js";
import { groupByDay, stat } from "../components/detail-page.js";
import { transactionRow } from "../components/transaction-row.js";
import { showToast } from "../components/toast.js";
import { getState } from "../state.js";

export const FIGURE_KINDS = ["income", "expenses", "saved", "fees", "balance", "savings", "net_worth", "owned", "owed"];
const GRANULARITIES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All time"]];
const PAGE = 50;
const kes = (minor) => formatKES(minor, { cents: false });

/** The date the server is asked about for a period, the same way Home asks. */
export function dateFor(p) {
  if (p.granularity === "month" && p.month && (!p.anchorDate || !p.anchorDate.startsWith(p.month))) return `${p.month}-01`;
  return p.anchorDate || todayISO();
}

/** Spending, fees and debt are better when they go down; everything else when it goes up. */
const goodWhenUp = (kind) => !["expenses", "fees", "owed"].includes(kind);

/** "KES 1,200 more than last time (12%) · 1–30 Nov", or for a balance "KES 300 up on 30 Nov". */
export function compareText(d) {
  if (d.previous_minor == null) return { text: "", tone: "" };
  const diff = d.total_minor - d.previous_minor;
  const up = diff > 0;
  const tone = diff === 0 ? "" : up === goodWhenUp(d.kind) ? "pos" : "neg";
  const pct = d.previous_minor !== 0 ? ` (${Math.abs(Math.trunc((diff * 100) / d.previous_minor))}%)` : "";
  if (d.stock) {
    const when = d.previous_period ? formatDay(d.previous_period.to) : "last time";
    const lead = diff === 0 ? "Same as" : up ? `${kes(diff)} up on` : `${kes(-diff)} down on`;
    return { text: `${lead} ${when}${pct}`, tone };
  }
  const lead = diff === 0 ? "Same as last time" : up ? `${kes(diff)} more than last time${pct}` : `${kes(-diff)} less than last time${pct}`;
  const span = d.previous_period ? ` · ${formatRange(d.previous_period.from, d.previous_period.to)}` : "";
  return { text: lead + span, tone };
}

export function partsTitle(kind) {
  if (kind === "income" || kind === "expenses") return "By category";
  if (kind === "fees") return "By type";
  return kind === "owed" ? "By loan" : "By account";
}

/** Where a part opens: its category, the loan, or the account. */
export function partLink(kind, p) {
  if (p.category_id && kind !== "saved") return `#category/${encodeURIComponent(p.category_id)}`;
  if (!p.account_id) return "";
  return `#${kind === "owed" ? "loan" : "wallet"}/${encodeURIComponent(p.account_id)}`;
}

const share = (v) => (v % 1 === 0 ? String(v) : String(Math.trunc(v * 10) / 10));

function totalsCard(d) {
  const c = compareText(d);
  return html`
    <section class="card stack" aria-label="${d.label}">
      <div>
        <span class="eyebrow">${d.label}</span>
        <div class="hero-value num fig-total" data-tone="${d.total_minor < 0 ? "neg" : ""}">${kes(d.total_minor)}</div>
        ${c.text ? html`<p class="row-meta fig-compare" data-tone="${c.tone}">${c.text}</p>` : ""}
      </div>
      ${d.stock
        ? html`<div class="grid-2">${stat(d.in_label || "Money in", kes(d.money_in_minor))}${stat(d.out_label || "Money out", kes(d.money_out_minor))}</div>
            <div class="grid-2">${stat("Number of entries", String(d.count))}</div>`
        : html`<div class="grid-2">${stat("Number of entries", String(d.count))}${stat("A day, on average", kes(d.daily_average_minor))}</div>`}
    </section>`;
}

function trendCard(d, picked) {
  const bars = d.history;
  const at = bars[Math.max(0, Math.min(picked, bars.length - 1))];
  const max = Math.max(1, ...bars.map((b) => Math.abs(b.minor)));
  const today = todayISO();
  const head = d.stock
    ? `${formatDay(at.to < today ? at.to : today)}: ${kes(at.minor)}`
    : `${formatRange(at.from, at.to)}: ${kes(at.minor)}`;
  return html`
    <section class="card stack" aria-label="Over time">
      <div class="card-head"><h3 class="card-title">${d.stock ? "At the end of each period" : "Over time"}</h3></div>
      <p class="row-title">${head}</p>
      <div class="fig-bars" role="group" aria-label="Pick a period">
        ${bars.map((b, i) => {
          const h = b.minor === 0 ? 2 : Math.max(4, Math.round((Math.abs(b.minor) / max) * 100));
          return html`<button type="button" class="fig-bar" data-bar="${i}" aria-pressed="${i === picked}" aria-label="${b.label}: ${kes(b.minor)}">
            <span class="fig-bar-track"><span class="fig-bar-fill" data-neg="${b.minor < 0}" data-css="height:${h}%"></span></span>
            <span class="fig-bar-label">${b.label}</span>
          </button>`;
        })}
      </div>
    </section>`;
}

function partsCard(d) {
  return html`
    <section class="card" aria-label="${partsTitle(d.kind)}">
      <div class="card-head"><h3 class="card-title">${partsTitle(d.kind)}</h3></div>
      <ul class="rows">${d.parts.map((p) => {
        const link = partLink(d.kind, p);
        const body = html`
          <span class="fig-part-top">
            <span class="row-title">${p.label}</span>
            <strong class="num" data-tone="${p.minor < 0 ? "neg" : ""}">${kes(p.minor)}</strong>
          </span>
          <span class="fig-part-bottom">
            <span class="fig-share"><span data-css="width:${Math.max(1, Math.min(100, p.share_pct))}%"></span></span>
            <span class="row-meta">${share(p.share_pct)}% · ${p.count} ${p.count === 1 ? "entry" : "entries"}</span>
          </span>`;
        return html`<li>${link ? html`<a class="fig-part" href="${link}">${body}</a>` : html`<div class="fig-part">${body}</div>`}</li>`;
      })}</ul>
    </section>`;
}

function entriesCard(rows, total) {
  const left = total - rows.length;
  return html`
    <section class="card stack" aria-label="Transactions">
      <div class="card-head">
        <h3 class="card-title">Transactions</h3>
        <span class="eyebrow">${left > 0 ? `${rows.length} of ${total}` : `${rows.length} shown`}</span>
      </div>
      ${rows.length
        ? html`<div>${groupByDay(rows).map((g) => html`
            <section class="day"><h4 class="day-title">${formatDayLong(g.day)}</h4><ul class="rows">${g.rows.map(transactionRow)}</ul></section>`)}</div>`
        : notice({ title: "Nothing here", body: "Nothing here for this period." })}
      ${left > 0 ? html`<button type="button" class="btn btn-soft btn-block" data-more>Load ${Math.min(left, PAGE)} more (${left} left)</button>` : ""}
    </section>`;
}

export async function render(outlet, { signal, params }) {
  const kind = params?.id;
  if (!FIGURE_KINDS.includes(kind)) { location.hash = "#overview"; return; }
  const st = getState();
  let period = { granularity: st.granularity || "month", anchorDate: st.anchorDate || todayISO(), month: st.month || todayISO().slice(0, 7) };
  let d = null;
  let rows = [];
  let picked = 0;
  let loading = "";

  const paint = () => {
    const sub = loading || (d?.period ? formatRange(d.period.from, d.period.to) : "");
    const atLatest = period.granularity === "all" || (d?.period && d.period.to >= todayISO() && !loading);
    setHTML(outlet, html`
      <div class="stack">
        <header class="tx-topbar">
          <div class="tx-topbar-left">
            <button type="button" class="tx-ghost-btn" data-back aria-label="Back">←</button>
            <div><h2 class="tx-topbar-title">${d?.label || "Loading…"}</h2><p class="eyebrow">${sub}</p></div>
          </div>
        </header>
        <div class="overview-period-row">
          <div class="period-bar"><label class="period-dropdown-wrap">
            <select class="period-select" data-gran aria-label="Timeframe">
              ${GRANULARITIES.map(([v, l]) => html`<option value="${v}" ${period.granularity === v ? "selected" : ""}>${l}</option>`)}
            </select>
          </label></div>
          <div class="month-nav" role="group" aria-label="Period navigation">
            <button type="button" class="icon-btn" data-step="-1" aria-label="Previous" ${period.granularity === "all" ? "disabled" : ""}>‹</button>
            <span class="month-label" aria-live="polite">${formatPeriodLabel(period)}</span>
            <button type="button" class="icon-btn" data-step="1" aria-label="Next" ${atLatest ? "disabled" : ""}>›</button>
          </div>
        </div>
        ${d
          ? html`<div class="stack" data-stale="${Boolean(loading)}">
              ${totalsCard(d)}
              ${d.history.length > 1 ? trendCard(d, picked) : ""}
              ${d.parts.length ? partsCard(d) : ""}
              ${loading ? "" : entriesCard(rows, Math.max(d.count, rows.length))}
            </div>`
          : html`<div class="skeleton skeleton--card" aria-hidden="true"></div>`}
      </div>`);
  };

  const load = async () => {
    loading = d ? `Loading ${formatPeriodLabel(period)}…` : "";
    paint();
    try {
      const next = await api.get("/overview/figure", { query: { kind, granularity: period.granularity, date: dateFor(period), limit: PAGE }, signal });
      d = next;
      rows = [...(next.transactions || [])];
      picked = Math.max(0, (next.history || []).findIndex((b) => b.current));
      if (!(next.history || []).some((b) => b.current)) picked = (next.history || []).length - 1;
      loading = "";
      // The bar at the top names the figure, not "Figure".
      const title = document.getElementById("page-title");
      if (title) title.textContent = next.label;
      document.title = `${next.label} · SyncHela`;
      paint();
    } catch (err) {
      if (isAbort(err)) return;
      if (!d) { setHTML(outlet, errorNotice(err)); return; }
      loading = `Couldn't load ${formatPeriodLabel(period)}. Check your connection.`;
      paint();
    }
  };

  outlet.addEventListener("click", async (e) => {
    if (e.target.closest("[data-back]")) {
      if (window.history.length > 1) window.history.back();
      else location.hash = "#overview";
      return;
    }
    const step = e.target.closest("[data-step]");
    if (step && !step.disabled) {
      period = { ...period, ...stepGranularity(period, Number(step.dataset.step)) };
      load();
      return;
    }
    const bar = e.target.closest("[data-bar]");
    if (bar && d) {
      const b = d.history[Number(bar.dataset.bar)];
      if (b.current) return;
      period = { ...period, anchorDate: b.from, month: b.from.slice(0, 7) };
      load();
      return;
    }
    const more = e.target.closest("[data-more]");
    if (more) {
      more.disabled = true;
      more.textContent = "Loading…";
      try {
        const page = await api.get("/overview/figure", { query: { kind, granularity: period.granularity, date: dateFor(period), limit: PAGE, offset: rows.length }, signal });
        const seen = new Set(rows.map((r) => r.id));
        rows.push(...(page.transactions || []).filter((r) => !seen.has(r.id)));
        paint();
      } catch (err) {
        if (signal?.aborted) return;
        more.disabled = false;
        more.textContent = "Try again";
        showToast(err?.message || "Couldn't load more.");
      }
      return;
    }
    const row = e.target.closest("[data-tx-id]");
    if (row) location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  }, { signal });
  outlet.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-gran]");
    if (!sel) return;
    const today = todayISO();
    period = { granularity: sel.value, anchorDate: today, month: today.slice(0, 7) };
    load();
  }, { signal });

  await load();
}
