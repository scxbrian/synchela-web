// Home, in the first week of a month: last month in one tap (the phone's MonthRecapCard).
import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatMonth } from "../lib/dates.js";

export function lastMonth(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function recapCard(now = new Date()) {
  if (now.getDate() > 7) return "";
  const m = lastMonth(now);
  return html`<button type="button" class="card recap-card" data-recap="${m}">
    <span class="row-title">Your ${formatMonth(m)}</span>
    <span class="row-meta">Spent, saved, top categories and bills paid. Tap to see it.</span>
  </button>`;
}

const line = (label, value) => html`<div class="receipt-fact"><span>${label}</span><strong class="num">${value}</strong></div>`;

export async function openRecap(month) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const frame = (body) => html`<div class="sheet-body stack">
    <div class="sheet-head"><h2 class="sheet-title">${formatMonth(month)}</h2>
    <button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>${body}</div>`;
  const close = () => (sheet.open ? sheet.close() : sheet.removeAttribute("open"));
  setHTML(sheet, frame(html`<p class="row-meta">Loading…</p>`));
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal(); else sheet.setAttribute("open", "");
  sheet.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
  let r;
  try {
    r = await api.get("/recap", { query: { month } });
  } catch {
    setHTML(sheet, frame(html`<p class="row-meta">Couldn't load the recap. Check your connection.</p>`));
    return;
  }
  const k = (m) => formatKES(m, { cents: false });
  setHTML(sheet, frame(html`
    ${line("Spent", k(r.spent_minor))}
    ${line("Money in", k(r.income_minor))}
    ${line("Saved", k(r.saved_minor))}
    ${r.fees_minor > 0 ? line("Fees", k(r.fees_minor)) : ""}
    ${line("Payments recorded", String(r.transactions))}
    ${r.top_categories?.length ? html`<h3 class="card-title">Top spending</h3>${r.top_categories.map((c) => line(c.name, k(c.minor)))}` : ""}
    ${r.bills_tracked > 0 ? html`<h3 class="card-title">Bills paid: ${r.bills_paid.length} of ${r.bills_tracked}</h3>${r.bills_paid.map((b) => line(b.name, k(b.amount_minor)))}` : ""}
  `));
}
