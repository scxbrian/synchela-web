// One item from your receipts: every time you bought it, where and for how much (Pro).
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { errorNotice } from "../components/notice.js";
import { perUnitText } from "./receipts.js";

const qtyText = (p) => (p.qty_unit && p.qty_unit !== "pcs" ? `${p.qty} ${p.qty_unit}` : `${p.qty} ×`);

export async function render(outlet, { signal, params }) {
  const name = new URLSearchParams(location.hash.split("?")[1] || "").get("name") || params.id;
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let d;
  try {
    d = await api.get("/receipts/items/history", { query: { key: params.id }, signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, html`<div class="stack stack--gap4"><a class="card-link" href="#receipts">‹ Receipts</a>${errorNotice(error)}</div>`);
    return;
  }
  setHTML(outlet, html`
    <div class="stack stack--gap4">
      <a class="card-link" href="#receipts">‹ Receipts</a>
      <h2 class="card-title">${d.name || name}</h2>
      <section class="card">
        <div class="card-head"><h2 class="card-title">Every time you bought it</h2></div>
        <ul class="rows">
          ${(d.purchases || []).map((p) => html`<li><a class="row row--interactive" href="#receipt/${encodeURIComponent(p.receipt_id)}">
            <span class="row-main">
              <span class="row-title">${p.shop || "Shop"}</span>
              <span class="row-meta">${formatDay(p.occurred_on)} · ${qtyText(p)} ${formatKES(p.unit_price_minor)}</span>
            </span>
            <span class="receipt-item-price">
              <span class="amount num">${formatKES(p.total_minor)}</span>
              ${perUnitText(p.per_unit_minor, p.per_unit) ? html`<span class="field-hint">${perUnitText(p.per_unit_minor, p.per_unit)}</span>` : ""}
            </span></a></li>`)}
        </ul>
      </section>
      <p class="field-hint">Prices are what you paid, from your own receipts.</p>
    </div>
  `);
}
