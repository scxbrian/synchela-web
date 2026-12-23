// A bill's own page (#bill/<id>), as on the phone since 23 Dec 2026: what it cost month by month
// over the last year or since the first payment, Kenya Power's units and price per unit, what
// ELDOWAS says you owe, then every payment.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatDaySmart } from "../lib/dates.js";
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
function bars(values, labels, picked, group) {
  const max = Math.max(1, ...values);
  return html`<div class="fig-bars" role="group" aria-label="Pick a bar">
    ${values.map((v, i) => html`<button type="button" class="fig-bar" data-${group}="${i}" aria-pressed="${i === picked}" aria-label="${labels[i]}">
      <span class="fig-bar-track"><span class="fig-bar-fill" data-css="height:${v > 0 ? Math.max(4, Math.round((v / max) * 100)) : 2}%"></span></span>
      <span class="fig-bar-label">${labels[i]}</span>
    </button>`)}
  </div>`;
}

function summaryCard(b, allTime) {
  const all = allTime ? b.all_time : null;
  const line = b.kind === "topup"
    ? `Prepaid · about ${kes(b.monthly_average_minor || 0)} a month`
    : `Usually ${kes(b.amount_minor)} · next ${formatDay(b.next_due)}`;
  const figs = all
    ? [[`Since ${formatDaySmart(all.since)}`, kes(all.total_minor)], ["Payments", String(all.count)], ["A month", kes(all.monthly_average_minor)]]
    : [["Last 12 months", kes(b.total_minor)], ["Payments", String(b.count)], ["A month", kes(b.monthly_average_minor || 0)]];
  return html`
    <section class="card stack" aria-label="${b.name}">
      <p class="row-meta">${line}</p>
      <div class="bill-figs">${figs.map(([l, v]) => html`<div class="stat"><span class="eyebrow">${l}</span><div class="stat-value num">${v}</div></div>`)}</div>
      ${b.auto ? html`<p class="field-hint">We track this automatically because you pay it regularly.${b.remind ? "" : " Reminders are off: turn them on in Edit bill."}</p>` : ""}
      <div class="bill-actions">
        <button type="button" class="btn btn-soft" data-edit>Edit bill</button>
        ${b.auto ? html`<button type="button" class="btn btn-soft" data-not-bill>Not a bill</button>` : ""}
      </div>
    </section>`;
}

function monthsCard(b, picked) {
  if (!b.months?.length) return "";
  const m = b.months[Math.min(picked, b.months.length - 1)];
  return html`
    <section class="card stack" aria-label="Over the last year">
      <div class="card-head"><h3 class="card-title">Over the last year</h3></div>
      <p class="row-title">${monthLabel(m.month)}: ${kes(m.minor)}${payments(m.count)}</p>
      ${bars(b.months.map((x) => x.minor), b.months.map((x) => monthLabel(x.month).slice(0, 1)), picked, "month")}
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

function allTimeCard(a, picked) {
  if (!a?.bars?.length) return "";
  const bar = a.bars[Math.min(picked, a.bars.length - 1)];
  const name = bar.label.length === 7 ? `${monthLabel(bar.label)} ${bar.label.slice(0, 4)}` : bar.label;
  return html`
    <section class="card stack" aria-label="Since the first payment">
      <div class="card-head"><h3 class="card-title">${bar.by === "year" ? "Each year" : "Since the first payment"}</h3></div>
      <p class="row-title">${name}: ${kes(bar.minor)}${payments(bar.count)}</p>
      ${bars(a.bars.map((x) => x.minor), allTimeLabels(a.bars), picked, "year")}
    </section>`;
}

function powerCard(m, picked) {
  const month = m.months[Math.min(picked, m.months.length - 1)];
  const total = Math.max(1, m.token_minor + m.other_minor);
  const pct = (v) => Math.trunc((v * 100) / total);
  const est = m.estimate || {};
  return html`
    <section class="card stack" aria-label="Units and what they cost">
      <div class="card-head"><h3 class="card-title">Units and what they cost</h3></div>
      ${month
        ? html`<p class="row-title">${monthLabel(month.month)}: ${trimUnits(month.units)} units for ${kes(month.paid_minor)}${month.per_unit_minor != null ? ` · ${perUnit(month.per_unit_minor)} a unit` : ""}</p>
            ${bars(m.months.map((x) => x.units), m.months.map((x) => monthLabel(x.month).slice(0, m.months.length > 6 ? 1 : 3)), picked, "unit")}`
        : ""}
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

function paymentsCard(b) {
  const paid = (b.payments || []).filter((p) => p.mark !== "skipped");
  const sum = paid.reduce((s, p) => s + p.amount_minor, 0);
  return html`
    <section class="card" aria-label="Payments">
      <div class="card-head"><h3 class="card-title">Payments · ${kes(sum)} · ${paid.length}</h3></div>
      ${paid.length
        ? html`<ul class="rows">${paid.map((p) => html`
            <li class="row${p.transaction_id ? " row--link" : ""}" ${p.transaction_id ? html`data-tx-id="${p.transaction_id}" tabindex="0" role="link"` : ""}>
              <div class="row-main">
                <span class="row-title">${p.name || (p.mark === "paid" ? "Marked as paid" : b.name)}</span>
                <span class="row-meta">${formatDaySmart(p.on)}</span>
              </div>
              <span class="amount num">-${kes(p.amount_minor)}</span>
            </li>`)}</ul>`
        : html`<p class="row-meta">No payments seen yet.</p>`}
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
  const picks = { month: (b.months?.length || 1) - 1, year: (b.all_time?.bars?.length || 1) - 1, unit: (b.meter?.months?.length || 1) - 1 };
  const paint = () => {
    const title = document.getElementById("page-title");
    if (title) title.textContent = b.name;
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
        ${summaryCard(b, allTime)}
        ${allTime && b.all_time ? allTimeCard(b.all_time, picks.year) : monthsCard(b, picks.month)}
        ${b.meter ? powerCard(b.meter, picks.unit) : ""}
        ${b.water ? waterCard(b.water) : ""}
        ${paymentsCard(b)}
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
    if (span) { allTime = span.dataset.span === "all"; paint(); return; }
    for (const group of ["month", "year", "unit"]) {
      const bar = e.target.closest(`[data-${group}]`);
      if (bar) { picks[group] = Number(bar.dataset[group]); paint(); return; }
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
