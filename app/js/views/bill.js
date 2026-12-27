// A bill's own page (#bill/<id>), as on the phone: what it cost month by month over the last year
// or since the first payment, Kenya Power's units and price per unit, what ELDOWAS says you owe,
// then every payment. Since 24 Dec 2026 one choice drives the page: the period, or one tapped
// bar, sets every figure, the price per unit at the top, the units and the payments.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatDaySmart, formatMonth } from "../lib/dates.js";
import { errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { openBillSheet } from "./bills.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const kes = (minor) => formatKES(minor, { cents: false });
export const monthLabel = (ym) => MONTHS[(Number(String(ym).slice(5, 7)) || 1) - 1] || ym;
/** KES per unit with its cents: "KES 31.42". */
export const perUnit = (minor) => (minor == null ? "—" : `KES ${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, "0")}`);
export const trimUnits = (u) => (u % 1 === 0 ? String(u) : String(Math.trunc(u * 10) / 10));
const payments = (n) => (n > 0 ? ` · ${n} ${n === 1 ? "payment" : "payments"}` : " · nothing paid");

/** Bars with their labels under them; tapping one shows its figure. */
function bars(values, labels, picked, group, allLit = false) {
  const max = Math.max(1, ...values);
  return html`<div class="fig-bars" role="group" aria-label="Pick a bar">
    ${values.map((v, i) => html`<button type="button" class="fig-bar" data-${group}="${i}" aria-pressed="${allLit || i === picked}" aria-label="${labels[i]}">
      <span class="fig-bar-track"><span class="fig-bar-fill" data-css="height:${v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 2}%"></span></span>
      <span class="fig-bar-label">${labels[i]}</span>
    </button>`)}
  </div>`;
}

/** Does a payment or meter month (YYYY-MM…) fall in the picked bar ("YYYY-MM" or "YYYY")? */
const covers = (key, on) => key == null || String(on).startsWith(key);
const periodName = (key) => (key.length === 7 ? `${monthLabel(key)} ${key.slice(0, 4)}` : key);

/** Kenya Power figures summed over the months a pick covers. */
export function powerAgg(months) {
  if (!months.length) return null;
  const sum = (f) => months.reduce((s, m) => s + (m[f] || 0), 0);
  const units = months.reduce((s, m) => s + m.units, 0);
  const paid = sum("paid_minor"), token = sum("token_minor"), other = sum("other_minor");
  const rate = (minor) => (units > 0 ? Math.round(minor / units) : null);
  const est = {};
  if (months.every((m) => m.estimate && Object.keys(m.estimate).length)) {
    for (const k of Object.keys(months[0].estimate)) est[k] = months.reduce((s, m) => s + (m.estimate[k] || 0), 0);
  }
  return { units, paid_minor: paid, token_minor: token, other_minor: other, per_unit_minor: rate(paid), token_per_unit_minor: rate(token), estimate: est };
}

/** The bars for the chosen period, each with its key, label, money and count. */
function periodBars(b, allTime) {
  if (allTime && b.all_time?.bars?.length) {
    const labels = allTimeLabels(b.all_time.bars);
    return b.all_time.bars.map((x, i) => ({ key: x.label, label: labels[i], minor: x.minor, count: x.count }));
  }
  const n = (b.months || []).length;
  return (b.months || []).map((x) => ({ key: x.month, label: monthLabel(x.month).slice(0, n > 6 ? 1 : 3), minor: x.minor, count: x.count }));
}

function summaryCard(b, allTime, picked, bars, power) {
  const line = b.kind === "topup"
    ? `Prepaid · about ${kes(b.monthly_average_minor || 0)} a month`
    : `Usually ${kes(b.amount_minor)} · next ${formatDay(b.next_due)}`;
  let figs;
  if (picked != null) {
    const bar = bars.find((x) => x.key === picked) || { minor: 0, count: 0 };
    figs = [[periodName(picked), kes(bar.minor)], ["Payments", String(bar.count)]];
    if (picked.length === 4) figs.push(["A month", kes(Math.round(bar.minor / 12))]);
  } else if (allTime && b.all_time) {
    figs = [[`Since ${formatDaySmart(b.all_time.since)}`, kes(b.all_time.total_minor)], ["Payments", String(b.all_time.count)], ["A month", kes(b.all_time.monthly_average_minor)]];
  } else {
    figs = [["Last 12 months", kes(b.total_minor)], ["Payments", String(b.count)], ["A month", kes(b.monthly_average_minor || 0)]];
  }
  const scope = picked != null ? `in ${periodName(picked)}` : allTime ? "since the first token" : "over the last 12 months";
  return html`
    <section class="card stack" aria-label="${b.name}">
      ${b.account ? html`<p class="field-hint">Only payments for ${b.account}</p>` : ""}
      <p class="row-meta">${line}</p>
      ${power?.per_unit_minor != null
        ? html`<div class="bill-rate">
            <span class="eyebrow">Price per unit, all in</span>
            <div class="bill-rate-value num">${perUnit(power.per_unit_minor)} <small>a unit</small></div>
            <span class="row-meta">${scope} · power alone ${perUnit(power.token_per_unit_minor)} · ${trimUnits(power.units)} units</span>
          </div>`
        : ""}
      <div class="bill-figs">${figs.map(([l, v]) => html`<div class="stat"><span class="eyebrow">${l}</span><div class="stat-value num">${v}</div></div>`)}</div>
      ${b.auto ? html`<p class="field-hint">We track this automatically because you pay it regularly.${b.remind ? "" : " Reminders are off: turn them on in Edit bill."}</p>` : ""}
      <div class="bill-actions">
        <button type="button" class="btn btn-soft" data-edit>Edit bill</button>
        ${b.auto ? html`<button type="button" class="btn btn-soft" data-not-bill>Not a bill</button>` : ""}
      </div>
    </section>`;
}

/** Short labels so many bars fit: a year's last two digits, or a month's initial with each January's year. */
export function allTimeLabels(list) {
  return list.map((b) => {
    if (b.by === "year") return list.length > 6 ? `'${b.label.slice(2)}` : b.label;
    if (b.label.endsWith("-01") && list.length > 12) return `'${b.label.slice(2, 4)}`;
    return monthLabel(b.label).slice(0, list.length > 6 ? 1 : 3);
  });
}

/** Money bars: none picked lights them all (the whole period); one picked narrows the page to it. */
function moneyCard(b, allTime, picked, list) {
  if (!list.length) return "";
  const title = allTime ? (b.all_time?.bars?.[0]?.by === "year" ? "Each year" : "Since the first payment") : "Over the last year";
  const idx = list.findIndex((x) => x.key === picked);
  return html`
    <section class="card stack" aria-label="${title}">
      <div class="card-head"><h3 class="card-title">${title}</h3>
        ${picked != null ? html`<button type="button" class="btn btn-soft btn-sm" data-clear>Whole period</button>` : ""}</div>
      <p class="row-meta">${picked != null ? `Just ${periodName(picked)}. Tap it again to see all.` : "Tap a bar to see just that period."}</p>
      ${bars(list.map((x) => x.minor), list.map((x) => x.label), idx, "pick", idx < 0)}
    </section>`;
}

function powerCard(m, picked, list, meterMonths) {
  if (!m) return html`<section class="card stack"><div class="card-head"><h3 class="card-title">Units and what they cost</h3></div>
    <p class="row-meta">${picked != null ? `No token messages in ${periodName(picked)}.` : "No Kenya Power token message read yet."}</p></section>`;
  // Units per bar, on the same bars as the money above.
  const unitsFor = (key) => meterMonths.filter((x) => covers(key, x.month)).reduce((s, x) => s + x.units, 0);
  const idx = list.findIndex((x) => x.key === picked);
  const total = Math.max(1, m.token_minor + m.other_minor);
  const pct = (v) => Math.trunc((v * 100) / total);
  const est = m.estimate || {};
  return html`
    <section class="card stack" aria-label="Units and what they cost">
      <div class="card-head"><h3 class="card-title">Units and what they cost</h3></div>
      <p class="row-title">${picked != null ? periodName(picked) : "Whole period"}: ${trimUnits(m.units)} units for ${kes(m.paid_minor)}</p>
      ${list.length ? bars(list.map((x) => unitsFor(x.key)), list.map((x) => x.label), idx, "pick", idx < 0) : ""}
      <div class="bill-figs">
        <div class="stat"><span class="eyebrow">Units</span><div class="stat-value num">${trimUnits(m.units)}</div></div>
        <div class="stat"><span class="eyebrow">Per unit, all in</span><div class="stat-value num">${perUnit(m.per_unit_minor)}</div></div>
        <div class="stat"><span class="eyebrow">Power only</span><div class="stat-value num">${perUnit(m.token_per_unit_minor)}</div></div>
      </div>
      <p class="row-title">Where the money went</p>
      <div class="bill-split" aria-hidden="true"><span data-css="flex:${Math.max(m.token_minor, 1)}"></span><span data-css="flex:${Math.max(m.other_minor, 1)}"></span></div>
      <ul class="rows">
        <li class="row"><span class="row-main"><span class="row-title"><i class="bill-dot"></i>Electricity (your tokens)</span></span><strong class="num">${kes(m.token_minor)} · ${pct(m.token_minor)}%</strong></li>
        <li class="row"><span class="row-main"><span class="row-title"><i class="bill-dot bill-dot--other"></i>Taxes, levies and other charges</span></span><strong class="num">${kes(m.other_minor)} · ${pct(m.other_minor)}%</strong></li>
        ${est.vat_minor != null ? html`<li class="row bill-sub"><span class="row-meta">≈ VAT (16%)</span><span class="row-meta num">${kes(est.vat_minor)}</span></li>` : ""}
        ${est.fuel_forex_minor != null ? html`<li class="row bill-sub"><span class="row-meta">≈ Fuel and forex charges</span><span class="row-meta num">${kes(est.fuel_forex_minor)}</span></li>` : ""}
        ${est.levies_minor != null ? html`<li class="row bill-sub"><span class="row-meta">≈ EPRA, REP and water levies</span><span class="row-meta num">${kes(est.levies_minor)}</span></li>` : ""}
      </ul>
      ${Object.keys(est).length ? html`<p class="field-hint">Electricity and other charges are from KPLC's messages. The split of other charges is our estimate from EPRA's published rates; dial *977# for an exact receipt.</p>` : ""}
    </section>`;
}

export function waterNoticeText(n) {
  return `${n.kind === "paid" ? "Payment received" : n.kind === "due" ? "Bill sent" : "Balance notice"} · ${formatDaySmart(n.on)}`;
}

function waterCard(w) {
  return html`
    <section class="card stack" aria-label="What ${w.provider} says you owe">
      <div class="card-head"><h3 class="card-title">What ${w.provider} says you owe</h3></div>
      ${w.accounts.map((a) => html`
        <div class="bill-water">
          <div>
            <span class="eyebrow">${w.accounts.length > 1 ? `Account ending ${a.account_suffix}` : "Owed now"}</span>
            <div class="stat-value num" data-tone="${a.owed_minor != null && a.owed_minor <= 0 ? "pos" : ""}">${a.owed_minor == null ? "—" : a.owed_minor <= 0 ? "Nothing · all paid" : formatKES(a.owed_minor)}</div>
          </div>
          ${a.owed_on ? html`<span class="row-meta">as of ${formatDaySmart(a.owed_on)}</span>` : ""}
        </div>
        <ul class="rows">${(a.notices || []).slice(0, 5).map((n) => html`
          <li class="row"><span class="row-main"><span class="row-meta">${waterNoticeText(n)}</span></span><strong class="num" data-tone="${n.kind === "paid" ? "pos" : ""}">${formatKES(n.amount_minor)}</strong></li>`)}</ul>`)}
      <p class="field-hint">From ${w.provider}'s own messages to this phone.</p>
    </section>`;
}

/** Payments grouped by month, newest first (as on the phone, 1.0.54). */
function byMonth(list) {
  const groups = new Map();
  for (const p of list) {
    const m = p.on.slice(0, 7);
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(p);
  }
  return [...groups.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

/** What it costs and when that changed (the phone's price line, 1.0.54): the price now, then
 * each change; months that were only small top-ups are left out of the reading. */
function priceCard(b) {
  const pr = b.prices;
  if (!pr?.points?.length || pr.points.length < 2) return "";
  const real = pr.points.filter((x) => !x.topups_only);
  const lo = Math.min(...real.map((x) => x.minor)), hi = Math.max(...real.map((x) => x.minor));
  return html`
    <section class="card" aria-label="What it costs">
      <div class="card-head"><h3 class="card-title">What it costs</h3><span class="amount num">${kes(pr.current_minor)}</span></div>
      ${pr.changes?.length
        ? html`<ul class="rows">${[...pr.changes].reverse().map((c) => html`
            <li class="row"><div class="row-main"><span class="row-title">${c.to_minor > c.from_minor ? "Went up" : "Went down"} in ${formatMonth(c.month)}</span>
              <span class="row-meta">${kes(c.from_minor)} → ${kes(c.to_minor)}</span></div></li>`)}</ul>`
        : html`<p class="row-meta">${lo === hi ? `The same ${kes(hi)} every time.` : `Between ${kes(lo)} and ${kes(hi)}, with no lasting change.`}</p>`}
      ${pr.small_below_minor ? html`<p class="field-hint">Months of only small top-ups (under ${kes(pr.small_below_minor)}) aren't read as a price.</p>` : ""}
    </section>`;
}

function paymentsCard(b, picked, since) {
  const paid = (b.payments || []).filter((p) => p.mark !== "skipped" && covers(picked, p.on) && (picked != null || !since || p.on >= since));
  const sum = paid.reduce((s, p) => s + p.amount_minor, 0);
  return html`
    <section class="card" aria-label="Payments">
      <div class="card-head"><h3 class="card-title">Payments${picked != null ? ` in ${periodName(picked)}` : ""} · ${kes(sum)} · ${paid.length}</h3></div>
      ${paid.length
        ? byMonth(paid).map(([month, list]) => html`
            <h4 class="eyebrow bill-month-head">${formatMonth(month)} · ${kes(list.reduce((t, p) => t + p.amount_minor, 0))}</h4>
            <ul class="rows">${list.map((p) => html`
            <li class="row${p.transaction_id ? " row--link" : ""}" ${p.transaction_id ? html`data-tx-id="${p.transaction_id}" tabindex="0" role="link"` : ""}>
              <div class="row-main">
                <span class="row-title">${p.name || (p.mark === "paid" ? "Marked as paid" : b.name)}</span>
                <span class="row-meta">${formatDaySmart(p.on)}</span>
              </div>
              <span class="amount num">-${kes(p.amount_minor)}</span>
            </li>`)}</ul>`)
        : html`<p class="row-meta">No payments seen yet.</p>`}
    </section>`;
}

/** A subscription's trial, share and newest price change (1.0.54, on the web 1.0.56). */
function subFacts(b) {
  const rows = [];
  if (b.price_change) {
    const c = b.price_change;
    rows.push([`Price went ${c.to_minor > c.from_minor ? "up" : "down"}`, `${kes(c.from_minor)} → ${kes(c.to_minor)} · ${formatDay(c.on)}`]);
  }
  if (b.trial_ends_on) rows.push(["Free trial ends", `${formatDay(b.trial_ends_on)} · cancel before then if you don't want it`]);
  if (b.share) {
    const s = b.share;
    rows.push([`Shared by ${s.people}`, `Your part ${kes(s.yours_minor)}${s.refs?.length ? ` · ${kes(s.back_minor)} of ${kes(s.expected_back_minor)} paid back this time` : ""}`]);
  }
  if (!rows.length && b.group !== "subscription") return "";
  return html`
    <section class="card" aria-label="About this subscription">
      ${rows.length ? html`<ul class="rows">${rows.map(([t, m]) => html`
        <li class="row"><div class="row-main"><span class="row-title">${t}</span><span class="row-meta">${m}</span></div></li>`)}</ul>` : ""}
      ${b.group === "subscription" ? html`<button type="button" class="btn btn-soft btn-sm" data-edit>Free trial or sharing…</button>` : ""}
    </section>`;
}

export async function render(outlet, { signal, params }) {
  if (!params?.id) { location.hash = "#bills"; return; }
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let b;
  const load = async () => (await api.get(`/bills/${encodeURIComponent(params.id)}`, { signal })).bill;
  try {
    b = await load();
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  let allTime = false;
  let picked = null; // null: the whole period; else a bar's key ("YYYY-MM" or "YYYY")
  const paint = () => {
    const title = document.getElementById("page-title");
    if (title) title.textContent = b.name;
    const list = periodBars(b, allTime);
    const meter = allTime ? (b.meter_all || b.meter) : b.meter;
    const meterMonths = meter?.months || [];
    const power = meter ? powerAgg(meterMonths.filter((x) => covers(picked, x.month))) : null;
    // The last 12 months' payments start where the first bar starts.
    const since = allTime || !list.length ? null : `${list[0].key}-01`;
    setHTML(outlet, html`
      <div class="stack">
        <header class="tx-topbar">
          <div class="tx-topbar-left">
            <button type="button" class="tx-ghost-btn" data-back aria-label="Back">←</button>
            <div><h2 class="tx-topbar-title">${b.name}</h2><p class="eyebrow">${b.kind === "topup" ? "Prepaid" : "Bill"}</p></div>
          </div>
        </header>
        ${b.all_time
          ? html`<nav class="view-switch" aria-label="Period">
              <button type="button" class="view-switch-tab" ${allTime ? "" : html`aria-current="page"`} data-span="12">Last 12 months</button>
              <button type="button" class="view-switch-tab" ${allTime ? html`aria-current="page"` : ""} data-span="all">All time</button>
            </nav>`
          : ""}
        ${summaryCard(b, allTime, picked, list, power)}
        ${moneyCard(b, allTime, picked, list)}
        ${meter ? powerCard(power, picked, list, meterMonths) : ""}
        ${b.water ? waterCard(b.water) : ""}
        ${priceCard(b)}
        ${subFacts(b)}
        ${paymentsCard(b, picked, since)}
      </div>`);
  };
  paint();
  outlet.addEventListener("click", async (e) => {
    if (e.target.closest("[data-back]")) {
      if (window.history.length > 1) window.history.back();
      else location.hash = "#bills";
      return;
    }
    const span = e.target.closest("[data-span]");
    if (span) { allTime = span.dataset.span === "all"; picked = null; paint(); return; }
    if (e.target.closest("[data-clear]")) { picked = null; paint(); return; }
    const bar = e.target.closest("[data-pick]");
    if (bar) {
      const key = periodBars(b, allTime)[Number(bar.dataset.pick)]?.key ?? null;
      picked = picked === key ? null : key;
      paint();
      return;
    }
    if (e.target.closest("[data-edit]")) {
      openBillSheet(b.id, async () => {
        try { b = await load(); paint(); } catch { location.hash = "#bills"; }
      });
      return;
    }
    const stop = e.target.closest("[data-not-bill]");
    if (stop) {
      stop.disabled = true;
      try {
        await api.del(`/bills/${encodeURIComponent(b.id)}`);
        showToast(`${b.name} won't be tracked or suggested again.`);
        location.hash = "#bills";
      } catch (err) {
        stop.disabled = false;
        showToast(err?.message || "Couldn't do that.");
      }
      return;
    }
    const row = e.target.closest("[data-tx-id]");
    if (row) location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  }, { signal });
}
