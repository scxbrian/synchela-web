// Fuel and tolls (1.0.54 on the phone, 25 Dec 2026 on the web): what fuel and road tolls cost by
// month, by station, what a litre cost against EPRA's price, and the last fill-up to give litres for.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatMonth } from "../lib/dates.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

const kes = (minor) => formatKES(minor, { cents: false });
const TYPES = [["super", "Super petrol"], ["diesel", "Diesel"], ["kerosene", "Kerosene"]];
const litres = (n) => `${Number(n).toLocaleString("en-KE", { maximumFractionDigits: 1 })} L`;

function page(f) {
  if (!f.fuel_minor && !f.toll_minor) {
    return notice({ title: "No fuel or tolls yet", body: "Payments to petrol stations and road tolls show here once their messages come in." });
  }
  const type = f.fuel_type || "super";
  const epra = f.epra?.[type];
  return html`
    <div class="stack">
      <section class="card bills-summary" aria-label="Totals">
        <div><span class="eyebrow">Fuel · ${f.fills} ${f.fills === 1 ? "fill-up" : "fill-ups"}</span><strong class="num">${kes(f.fuel_minor)}</strong>
          ${f.litres ? html`<span class="row-meta">${litres(f.litres)}</span>` : ""}</div>
        <div><span class="eyebrow">Tolls · ${f.trips} ${f.trips === 1 ? "trip" : "trips"}</span><strong class="num">${kes(f.toll_minor)}</strong>
          ${f.cards_minor ? html`<span class="row-meta">${kes(f.cards_minor)} on fuel cards</span>` : ""}</div>
      </section>

      ${f.ask ? html`
        <section class="card stack" aria-label="Your last fill-up">
          <div class="card-head"><h2 class="card-title">How many litres?</h2></div>
          <p class="row-meta">${f.ask.station || f.ask.name} · ${formatDay(f.ask.on)} · ${kes(f.ask.amount_minor)}</p>
          <form id="fuel-ask" class="row" novalidate>
            <input class="input" name="litres" type="number" min="0.1" step="0.1" inputmode="decimal" placeholder="Litres" required>
            <button type="submit" class="btn btn-primary btn-sm">Save</button>
          </form>
        </section>` : ""}

      <section class="card stack" aria-label="Price per litre">
        <div class="card-head"><h2 class="card-title">Price per litre</h2>
          <select id="fuel-type" class="input input--sm" aria-label="Your fuel">${TYPES.map(([v, l]) => html`<option value="${v}" ${v === type ? "selected" : ""}>${l}</option>`)}</select></div>
        ${epra ? html`<p class="row-meta">EPRA's Nairobi price${f.epra.since ? ` since ${formatDay(f.epra.since)}` : ""}: KES ${epra.toFixed(2)}${f.epra.yours_minor ? ` · you paid about KES ${(f.epra.yours_minor / 100).toFixed(2)}` : ""}</p>` : ""}
        ${f.stations?.length ? html`<ul class="rows">${f.stations.map((s) => html`
          <li class="row"><div class="row-main"><span class="row-title">${s.station}</span>
            <span class="row-meta">${s.fills} ${s.fills === 1 ? "fill-up" : "fill-ups"}${s.per_litre_minor ? ` · KES ${(s.per_litre_minor / 100).toFixed(2)} a litre` : ""}</span></div>
            <span class="amount num">${kes(s.minor)}</span></li>`)}</ul>` : ""}
      </section>

      ${f.months?.length ? html`
        <section class="card" aria-label="By month">
          <div class="card-head"><h2 class="card-title">By month</h2></div>
          <ul class="rows">${[...f.months].reverse().map((m) => html`
            <li class="row"><div class="row-main"><span class="row-title">${formatMonth(m.month)}</span>
              <span class="row-meta">Fuel ${kes(m.fuel_minor)}${m.litres ? ` · ${litres(m.litres)}` : ""} · tolls ${kes(m.toll_minor)}</span></div>
              <span class="amount num">${kes(m.fuel_minor + m.toll_minor)}</span></li>`)}</ul>
        </section>` : ""}

      ${f.payments?.length ? html`
        <section class="card" aria-label="Payments">
          <div class="card-head"><h2 class="card-title">Payments</h2></div>
          <ul class="rows">${f.payments.map((p) => html`
            <li class="row row--link" data-tx-id="${p.transaction_id}" tabindex="0" role="link"><div class="row-main">
              <span class="row-title">${p.station || p.name}</span>
              <span class="row-meta">${formatDay(p.on)} · ${p.kind === "toll" ? "Toll" : p.kind === "card" ? "Fuel card top-up" : "Fuel"}${p.litres ? ` · ${p.estimated ? "about " : ""}${litres(p.litres)}` : ""}</span></div>
              <span class="amount num">-${kes(p.amount_minor)}</span></li>`)}</ul>
        </section>` : ""}
    </div>`;
}

export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let f;
  try {
    f = (await api.get("/fuel", { signal })).fuel;
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  const paint = () => setHTML(outlet, page(f));
  paint();
  outlet.addEventListener("change", async (e) => {
    if (e.target.id !== "fuel-type") return;
    try { f = (await api.put("/fuel/settings", { fuel_type: e.target.value })).fuel; paint(); }
    catch (err) { showToast(err?.message || "Couldn't save that."); }
  }, { signal });
  outlet.addEventListener("submit", async (e) => {
    if (e.target.id !== "fuel-ask") return;
    e.preventDefault();
    const n = Number(e.target.litres.value);
    if (!(n > 0)) { e.target.litres.focus(); return; }
    try {
      f = (await api.post("/fuel/fills", { transaction_id: f.ask.transaction_id, litres: n })).fuel;
      showToast("Saved.");
      paint();
    } catch (err) { showToast(err?.message || "Couldn't save that."); }
  }, { signal });
  outlet.addEventListener("click", (e) => {
    const row = e.target.closest("[data-tx-id]");
    if (row) location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  }, { signal });
}
