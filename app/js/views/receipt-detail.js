// One scanned receipt: the shop, total, VAT, KRA numbers, the items read off it, and the
// payment it's linked to (or the one it looks like). Scanning happens in the phone app.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, formatDayLong } from "../lib/dates.js";
import { errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

const fact = (label, value) => html`<div class="receipt-fact"><span>${label}</span><strong>${value}</strong></div>`;

export async function render(outlet, { signal, params }) {
  const id = params.id;
  const back = html`<a class="card-link" href="#receipts">‹ Receipts</a>`;
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let r;
  try {
    r = (await api.get(`/receipts/${encodeURIComponent(id)}`, { signal })).receipt;
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, html`<div class="stack stack--gap4">${back}${errorNotice(error)}</div>`);
    return;
  }

  const draw = () => {
    const day = r.occurred_on || r.day;
    const lines = r.lines || [];
    setHTML(outlet, html`
      <div class="stack stack--gap4">
        ${back}
        <section class="card">
          <span class="eyebrow">${r.merchant || "Shop not found on the receipt"}</span>
          <strong class="tax-total num">${r.total_minor != null ? formatKES(r.total_minor) : "Total not found"}</strong>
          ${day ? fact("Date", `${formatDayLong(day)}${r.occurred_on ? "" : " (scanned)"}`) : ""}
          ${fact("VAT", r.vat_minor != null ? formatKES(r.vat_minor) : "Not read")}
          ${r.invoice_number ? fact("Receipt no.", r.invoice_number) : ""}
          ${r.seller_pin ? fact("KRA PIN", r.seller_pin) : ""}
          ${r.cu_serial ? fact("CU serial", r.cu_serial) : ""}
          ${r.cu_invoice_number ? fact("CU invoice number", r.cu_invoice_number) : ""}
          ${r.qr_url && /^https:\/\//.test(r.qr_url) ? html`<a class="card-link" href="${r.qr_url}" target="_blank" rel="noopener noreferrer">Check it on KRA's site</a>` : ""}
        </section>

        ${lines.length ? html`<section class="card">
          <div class="card-head"><h2 class="card-title">${lines.length} items</h2>
            ${r.lines_match ? "" : html`<span class="row-meta" data-tone="neg">Add up to ${formatKES(r.lines_total_minor)}, not the total</span>`}</div>
          <ul class="rows">${lines.map((l) => html`<li class="row"><span class="row-main">
            <span class="row-title">${l.name}</span>
            <span class="row-meta">${l.qty_unit && l.qty_unit !== "pcs" ? `${l.qty} ${l.qty_unit}` : `${l.qty} ×`} ${formatKES(l.unit_price_minor)}</span></span>
            <span class="amount num">${formatKES(l.total_minor)}</span></li>`)}</ul>
        </section>` : ""}

        <section class="card">
          <div class="card-head"><h2 class="card-title">Payment</h2></div>
          ${r.transaction_id
            ? html`<a class="row row--interactive" href="#tx/${encodeURIComponent(r.transaction_id)}"><span class="row-main"><span class="row-title">${r.transaction_title || "Payment"}</span><span class="row-meta">Linked</span></span><span class="card-link">Open</span></a>
                <button type="button" class="btn btn-ghost" data-unlink>Unlink</button>`
            : r.suggested_match
              ? html`<p class="row-meta">Looks like ${r.suggested_match.title || "a payment"} of ${formatKES(r.suggested_match.amount_minor)} on ${formatDay(r.suggested_match.occurred_on)}.</p>
                  <div class="receipt-actions"><button type="button" class="btn btn-primary" data-link="${r.suggested_match.transaction_id}">Link it</button>
                  <button type="button" class="btn btn-soft" data-skip>Not this one</button></div>`
              : html`<p class="row-meta">Not linked to a payment. Receipts don't add to your spending.</p>`}
        </section>

        <button type="button" class="btn btn-ghost btn-block" data-delete>Delete receipt</button>
      </div>
    `);
  };
  draw();

  outlet.addEventListener("click", async (e) => {
    const link = e.target.closest("[data-link]");
    const unlink = e.target.closest("[data-unlink]");
    if (link || unlink) {
      try {
        r = (await api.post(`/receipts/${encodeURIComponent(id)}/link`, { transaction_id: link ? link.dataset.link : null })).receipt;
        showToast(link ? "Linked to the payment." : "Unlinked.");
        draw();
      } catch (err) { showToast(err?.message || "Couldn't change the link."); }
      return;
    }
    if (e.target.closest("[data-skip]")) { r = { ...r, suggested_match: null }; draw(); return; }
    if (e.target.closest("[data-delete]")) {
      if (!confirm("Delete this receipt? Its items go too. Your payments aren't touched.")) return;
      try {
        await api.delete(`/receipts/${encodeURIComponent(id)}`);
        showToast("Receipt deleted.");
        location.hash = "#receipts";
      } catch (err) { showToast(err?.message || "Couldn't delete it."); }
    }
  }, { signal });
}
