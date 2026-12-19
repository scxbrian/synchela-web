// Ledger → Receipts (the phone's Receipts view): Shops, what scanned receipts add up to per
// shop over a week, month or year; Items, everything bought, with the last price and where.
// Receipts are scanned in the phone app; they never add to spending.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, todayISO } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { ledgerSwitch } from "../components/view-switch.js";
import { notice } from "../components/notice.js";

const ZOOMS = [["week", "Week"], ["month", "Month"], ["year", "Year"]];
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function shift(iso, zoom, delta) {
  const d = new Date(`${iso}T12:00:00`);
  if (zoom === "week") d.setDate(d.getDate() + 7 * delta);
  else if (zoom === "year") d.setFullYear(d.getFullYear() + delta);
  else d.setMonth(d.getMonth() + delta, 1);
  return d.toISOString().slice(0, 10);
}

function periodLabel(iso, zoom) {
  const d = new Date(`${iso}T12:00:00`);
  if (zoom === "year") return String(d.getFullYear());
  if (zoom === "month") return d.toLocaleDateString("en-KE", { month: "long", year: "numeric" });
  const start = new Date(d);
  start.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `Week of ${formatDay(start.toISOString().slice(0, 10))}`;
}

export function perUnitText(minor, unit) {
  if (minor == null || !unit) return "";
  return `${formatKES(minor)} / ${unit === "litre" ? "L" : unit}`;
}

function chainCard(c, zoom, open) {
  const change = c.previous_total_minor > 0 && c.total_minor !== c.previous_total_minor
    ? (c.total_minor >= c.previous_total_minor
      ? `up ${formatKES(c.total_minor - c.previous_total_minor, { cents: false })} on the ${zoom} before`
      : `down ${formatKES(c.previous_total_minor - c.total_minor, { cents: false })} on the ${zoom} before`)
    : null;
  return html`
    <section class="card">
      <button type="button" class="receipt-chain" data-chain="${c.key}" aria-expanded="${open}">
        <span class="row-main">
          <span class="row-title">${c.name}</span>
          <span class="row-meta">${[plural(c.receipts, "receipt"), c.items ? `${c.items} items` : null, change].filter(Boolean).join(" · ")}</span>
        </span>
        <span class="amount num">${formatKES(c.total_minor, { cents: false })}</span>
        ${icon("chevron-right")}
      </button>
      ${open ? html`
        <ul class="rows">
          ${c.recent.map((r) => html`<li><a class="row row--interactive" href="#receipt/${encodeURIComponent(r.id)}">
            <span class="row-main"><span class="row-meta">${[formatDay(r.occurred_on), r.items ? `${r.items} items` : null].filter(Boolean).join(" · ")}</span></span>
            <span class="amount num">${formatKES(r.total_minor)}</span></a></li>`)}
        </ul>
        ${c.receipts > c.recent.length ? html`<p class="field-hint">Showing the latest ${c.recent.length}.</p>` : ""}
      ` : ""}
    </section>
  `;
}

function itemRow(it) {
  const unit = it.per_unit ? (it.per_unit === "litre" ? "/L" : `/${it.per_unit}`) : "";
  return html`
    <li><a class="row row--interactive" href="#receipt-item/${encodeURIComponent(it.key)}?name=${encodeURIComponent(it.name)}">
      <span class="row-main">
        <span class="row-title">${it.name}</span>
        <span class="row-meta">${[it.last_shop || null, formatDay(it.last_on), it.times > 1 ? `bought ${it.times} times` : null].filter(Boolean).join(" · ")}</span>
        ${it.cheapest_shop ? html`<span class="field-hint">Cheapest at ${it.cheapest_shop}</span>` : ""}
      </span>
      <span class="receipt-item-price">
        <span class="amount num">${formatKES(it.last_unit_price_minor)}</span>
        ${perUnitText(it.per_unit_minor, it.per_unit) ? html`<span class="field-hint">${perUnitText(it.per_unit_minor, it.per_unit)}</span>` : ""}
        ${it.change_minor ? html`<span class="receipt-change" data-tone="${it.change_minor > 0 ? "neg" : "pos"}">${it.change_minor > 0 ? "▲" : "▼"} ${formatKES(Math.abs(it.change_minor))}${unit}</span>` : ""}
      </span>
    </a></li>
  `;
}

export async function render(outlet, { signal }) {
  const state = { view: "shops", zoom: "month", anchor: todayISO(), open: null, q: "", summary: null, items: null, locked: false, basket: null };
  let timer;

  const shell = (body) => html`
    <div class="stack stack--gap4">
      ${ledgerSwitch("receipts")}
      <nav class="view-switch" aria-label="Receipts views">
        ${[["shops", "Shops"], ["items", "Items"]].map(([v, t]) => html`<button type="button" class="view-switch-tab" data-view="${v}" ${state.view === v ? html`aria-current="page"` : ""}>${t}</button>`)}
      </nav>
      ${body}
    </div>`;

  const shopsBody = () => {
    const d = state.summary;
    const chains = (d?.chains || []).filter((c) => c.receipts > 0);
    return html`
      <div class="receipts-period">
        <div class="chips" role="group" aria-label="Period">
          ${ZOOMS.map(([z, t]) => html`<button type="button" class="chip-btn" data-zoom="${z}" aria-pressed="${state.zoom === z}">${t}</button>`)}
        </div>
        <div class="receipts-step">
          <button type="button" class="icon-btn" data-step="-1" aria-label="Earlier">${icon("chevron-left")}</button>
          <span>${periodLabel(state.anchor, state.zoom)}</span>
          <button type="button" class="icon-btn" data-step="1" aria-label="Later" ${state.anchor >= todayISO() ? "disabled" : ""}>${icon("chevron-right")}</button>
        </div>
      </div>
      <section class="card">
        <span class="eyebrow">Spent at shops, from receipts</span>
        <strong class="tax-total num">${formatKES(d?.total_minor || 0, { cents: false })}</strong>
        ${d ? html`<p class="row-meta">${[plural(d.receipts, "receipt"), d.previous_total_minor > 0 ? `${formatKES(d.previous_total_minor, { cents: false })} the ${state.zoom} before` : null].filter(Boolean).join(" · ")}</p>` : ""}
        <p class="field-hint">Receipts don't add to your spending: that comes from your M-Pesa and bank records. This shows where the receipts you scanned were from.</p>
      </section>
      ${d && !chains.length ? notice({ title: `No receipts this ${state.zoom}`, body: "Scan one in the phone app after you shop. It's saved here, and you choose whether to link it to a payment." }) : ""}
      ${chains.map((c) => chainCard(c, state.zoom, state.open === c.key))}
    `;
  };

  const itemsBody = () => {
    const b = state.basket;
    return html`
      <div class="search-pill">${icon("search")}<input id="receipt-q" type="search" placeholder="Search what you bought" aria-label="Search items" value="${state.q}" autocomplete="off"></div>
      ${b && b.monthly_minor > 0 ? html`<section class="card">
        <span class="eyebrow">Your usual month of these items</span>
        <strong class="tax-total num">${formatKES(b.monthly_minor, { cents: false })}</strong>
        <p class="field-hint">${b.items} items from ${plural(b.receipts, "receipt")}, at the prices you last paid.</p>
      </section>` : ""}
      ${state.locked ? html`<p class="field-hint">Free shows the last price. Pro adds price per kg or litre, changes and the cheapest shop.</p>` : ""}
      <div id="receipt-items">${itemsList()}</div>
    `;
  };

  const itemsList = () => {
    if (state.items == null) return html`<div class="skeleton skeleton--card"></div>`;
    if (!state.items.length) {
      return state.q.trim()
        ? notice({ title: "Nothing found", body: `Nothing called "${state.q.trim()}" on your receipts yet.` })
        : notice({ title: "No items yet", body: "Scan a receipt in the phone app and the items on it show here, with what you paid and where." });
    }
    return html`<section class="card"><ul class="rows">${state.items.map(itemRow)}</ul></section>`;
  };

  const draw = () => {
    setHTML(outlet, shell(state.view === "items" ? itemsBody() : shopsBody()));
    const q = outlet.querySelector("#receipt-q");
    if (q && document.activeElement !== q && state.q) { q.focus(); q.setSelectionRange(state.q.length, state.q.length); }
  };

  const loadSummary = async () => {
    try {
      state.summary = await api.get("/receipts/summary", { query: { granularity: state.zoom, anchor_date: state.anchor }, signal });
    } catch (e) { if (isAbort(e)) return; state.summary = null; }
    draw();
  };
  const loadItems = async () => {
    try {
      const r = await api.get("/receipts/items", { query: { q: state.q.trim() }, signal });
      state.items = r.items || [];
      state.locked = Boolean(r.locked);
    } catch (e) { if (isAbort(e)) return; state.items = []; }
    const box = outlet.querySelector("#receipt-items");
    if (box) setHTML(box, itemsList()); else draw();
  };

  outlet.addEventListener("click", (e) => {
    const v = e.target.closest("[data-view]");
    if (v) {
      state.view = v.dataset.view;
      draw();
      if (state.view === "items") {
        loadItems();
        api.get("/receipts/basket", { signal }).then((b) => { state.basket = b; if (state.view === "items") draw(); }).catch(() => {});
      }
      return;
    }
    const z = e.target.closest("[data-zoom]");
    if (z) { state.zoom = z.dataset.zoom; loadSummary(); return; }
    const st = e.target.closest("[data-step]");
    if (st) { state.anchor = shift(state.anchor, state.zoom, Number(st.dataset.step)); loadSummary(); return; }
    const ch = e.target.closest("[data-chain]");
    if (ch) { state.open = state.open === ch.dataset.chain ? null : ch.dataset.chain; draw(); }
  }, { signal });
  outlet.addEventListener("input", (e) => {
    if (e.target.id !== "receipt-q") return;
    state.q = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(loadItems, 250);
  }, { signal });

  setHTML(outlet, shell(html`<div class="skeleton skeleton--card"></div>`));
  await loadSummary();
}
