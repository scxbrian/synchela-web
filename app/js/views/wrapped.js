// Hela Pulse (#pulse, a month) and Hela Rewind (#rewind, the year), as on the phone since
// 23 Dec 2026: money as full-screen slides, like stories. Click the right side (or →) for the
// next, the left side (or ←) to go back; Esc closes.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay, todayISO } from "../lib/dates.js";
import { getState } from "../state.js";

const kes = (minor) => formatKES(minor, { cents: false });
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m) => MONTH_NAMES[m - 1];

/** Hela Pulse's month: the one just ended, or this one from the 25th, when it's nearly done. */
export function pulseMonth(today = todayISO()) {
  const [y, m, d] = today.split("-").map(Number);
  if (d >= 25) return [y, m];
  return m === 1 ? [y - 1, 12] : [y, m - 1];
}

const small = (t) => html`<p class="wrapped-small">${t}</p>`;
const big = (t, xl = false) => html`<p class="wrapped-big${xl ? " wrapped-big--xl" : ""}">${t}</p>`;
const gap = html`<div class="wrapped-gap"></div>`;

/** Each slide: its two colours and what it says. The same order and words as the phone. */
export function slides(d, firstName) {
  const pulse = d.kind === "pulse" && d.month;
  const span = pulse ? "month" : "year";
  const out = [];
  const add = (from, to, body) => out.push({ from, to, body });
  add("#0E7F5B", "#052E22", html`${small(firstName ? `${firstName}, this was` : "This was")}
    ${big(pulse ? `Your ${monthName(d.month)} in money` : `Your ${d.year} in money`, true)}${gap}
    ${small(`${d.transactions} payments${d.since ? ` since ${formatDay(d.since)}` : ""}, all in one place.`)}`);
  add("#1D4ED8", "#0B1E5B", html`${small("Money came in")}${big(kes(d.income_minor))}${gap}${small("and went out")}${big(kes(d.spent_minor))}${gap}
    ${small(d.spent_minor <= d.income_minor ? "You kept more than you spent. 👏" : `Spending ran ahead this ${span}. Next ${span}'s the comeback.`)}`);
  const cats = d.top_categories || [];
  if (cats.length) {
    const max = Math.max(1, ...cats.map((c) => c.minor));
    add("#DB2777", "#581C3A", html`${small("Your money's favourite place")}${big(cats[0].name, true)}
      ${small(`${cats[0].share}% of everything you spent · ${kes(cats[0].minor)}`)}${gap}
      ${cats.map((c, i) => html`<div class="wrapped-rank"><b>${i + 1}</b><div>${c.name}<i data-css="width:${Math.round((c.minor / max) * 100)}%"></i></div></div>`)}`);
  }
  if (d.top_payee) {
    add("#EA580C", "#5A1E05", html`${small("The one you paid most often")}${big(d.top_payee.name)}${gap}
      ${small(`${d.top_payee.times} times this ${span}, ${kes(d.top_payee.minor)} in all.`)}${small("They probably know your order by now.")}`);
  }
  if (d.biggest) add("#7C3AED", "#2E1065", html`${small("Your biggest single spend")}${big(kes(d.biggest.minor))}${gap}${small(`${d.biggest.title}, ${formatDay(d.biggest.on)}.`)}`);
  if (d.busiest_month) {
    const months = d.months || [];
    const max = Math.max(1, ...months.map((m) => m.minor));
    add("#0891B2", "#083344", html`${small("Your busiest month")}${big(d.busiest_month, true)}${gap}
      <div class="wrapped-months">${months.map((m) => html`<div><i data-on="${m.month === d.busiest_month}" data-css="height:${Math.max(4, Math.round((m.minor / max) * 100))}%"></i>${m.month.slice(0, 1)}</div>`)}</div>
      ${d.favourite_day ? html`${gap}${small(`And you spent most often on a ${d.favourite_day}.`)}` : ""}`);
  }
  if (d.previous) {
    const diff = d.spent_minor - d.previous.spent_minor;
    add("#0891B2", "#083344", html`${small(`Against ${d.previous.month}`)}${big(diff <= 0 ? `${kes(-diff)} less` : `${kes(diff)} more`)}${gap}
      ${small(diff <= 0 ? `spent than in ${d.previous.month}. Nice and steady.` : `spent than in ${d.previous.month}.`)}
      ${d.favourite_day ? html`${gap}${small(`You spent most often on a ${d.favourite_day}.`)}` : ""}`);
  }
  if (d.fees_minor > 0) {
    const share = d.spent_minor > 0 ? Math.trunc((1000 * d.fees_minor) / d.spent_minor) / 10 : 0;
    add("#B91C1C", "#450A0A", html`${small("Fees took")}${big(kes(d.fees_minor))}${gap}
      ${small(`On top of ${share}% of your spending. Fewer, bigger sends and Pochi or Till payments keep more of it.`)}
      ${(d.fees_breakdown || []).length ? html`${gap}${d.fees_breakdown.slice(0, 4).map((f) => html`<div class="wrapped-line"><span>${f.label}</span><b>${kes(f.minor)}</b></div>`)}` : ""}`);
  }
  add("#15803D", "#052E16", html`${small("You put away")}${big(kes(Math.max(0, d.saved_minor)))}
    ${d.receipts > 0 ? html`${gap}${small(`and scanned ${d.receipts} receipts, ${d.receipt_items} items with their prices.`)}` : ""}`);
  add("#F59E0B", "#7C2D12", html`${small("Your money personality")}${big(d.personality?.title || "")}${gap}${small(d.personality?.line || "")}${gap}
    ${small(pulse ? "See you at the end of next month." : `Here's to ${d.year + 1}. 🎉`)}`);
  return out;
}

export async function render(page, { signal }) {
  // On the body, not in the page: the page area is transformed, which would trap a fixed layer.
  const outlet = document.createElement("div");
  outlet.className = "wrapped-root";
  (document.body || page).appendChild?.(outlet);
  signal?.addEventListener("abort", () => outlet.remove?.(), { once: true });
  const isPulse = location.hash.replace(/^#/, "").split("?")[0] === "pulse";
  const [year, month] = isPulse ? pulseMonth() : [Number(todayISO().slice(0, 4)), null];
  const close = () => { if (window.history.length > 1) window.history.back(); else location.hash = "#overview"; };
  const shell = (bg, inner) => html`<div class="wrapped" data-css="background:${bg}" data-wrapped>${inner}</div>`;
  setHTML(outlet, shell("#0B3D2E", html`<div class="wrapped-inner"><div class="wrapped-slide">
    ${small(isPulse ? `Checking the pulse of ${monthName(month)}…` : `Rewinding your ${year}…`)}</div></div>`));
  let d;
  try {
    d = await api.get("/wrapped", { query: { year, ...(month && { month }) }, signal });
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, shell("#0B3D2E", html`<div class="wrapped-inner"><div class="wrapped-slide">${small("Couldn't load it. Check your connection.")}</div></div>`));
    return;
  }
  const first = (getState().user?.display_name || "").trim().split(/\s+/)[0] || null;
  const list = slides(d, first);
  let i = 0;
  const paint = () => {
    const s = list[i];
    setHTML(outlet, shell(`linear-gradient(160deg, ${s.from}, ${s.to})`, html`<div class="wrapped-inner">
      <div class="wrapped-bars">${list.map((_, n) => html`<span data-on="${n <= i}"></span>`)}</div>
      <div class="wrapped-head"><span>${d.title}</span><button type="button" class="wrapped-close" data-close aria-label="Close">✕</button></div>
      <div class="wrapped-slide" aria-live="polite">${s.body}</div>
      <div class="wrapped-foot">${i < list.length - 1 ? "Click or press → to continue" : "Click to close"}</div>
    </div>`));
  };
  const step = (dir) => {
    if (dir < 0) { if (i > 0) { i--; paint(); } return; }
    if (i < list.length - 1) { i++; paint(); } else close();
  };
  outlet.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) { close(); return; }
    const box = e.target.closest("[data-wrapped]");
    if (!box) return;
    step(e.clientX < box.clientWidth / 3 ? -1 : 1);
  }, { signal });
  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); step(1); }
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "Escape") close();
  }, { signal });
  paint();
}
