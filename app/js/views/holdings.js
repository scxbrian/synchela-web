// Wealth › Shares, T-bills and bonds (#holdings, 27 Dec 2026): what you own, typed in. Shares at
// the price you type; bills and bonds at what you paid, with the gain, coupons and maturity.
// Each change sets the value of its account in Wealth. Free keeps 3; Pro any number.
import { api, isAbort } from "../api/client.js";
import { formatDay, todayISO } from "../lib/dates.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { errorNotice } from "../components/notice.js";
import { openPlanSheet } from "../components/plan-sheet.js";
import { showToast } from "../components/toast.js";

const kes = (m) => formatKES(m, { cents: false });
const day = (iso) => `${formatDay(iso)} ${iso.slice(0, 4)}`;
const KINDS = { stock: "Shares", tbill: "Treasury bills", bond: "Bonds" };
const count = (q) => (Number.isInteger(q) ? String(q) : String(q));

/** One line under a holding's name. */
export function holdingLine(s) {
  if (s.kind === "stock") return `${count(s.quantity)} shares at ${formatKES(s.price_minor)}${s.price_on ? ` (${formatDay(s.price_on)})` : ""}`;
  if (s.matured) return s.kind === "tbill" ? `Matured: it paid ${kes(s.face_minor)}` : "Matured";
  if (s.kind === "tbill") {
    return `Pays ${kes(s.face_minor)} on ${day(s.matures_on)} · gain ${kes(s.gain_after_tax_minor)} after ${s.tax_pct}% tax${s.yield_pct != null ? ` · ${s.yield_pct}% a year` : ""}`;
  }
  return `${s.rate_pct}% · ${kes(s.coupon_after_tax_minor)} every six months after ${s.tax_free ? "no" : `${s.tax_pct}%`} tax${s.next_coupon_on ? ` · next ${formatDay(s.next_coupon_on)}` : ""}`;
}

/** The form's values as the server wants them, or an Error saying what's missing. */
export function bodyFrom(v) {
  const name = (v.name || "").trim();
  if (!name) return new Error("Give it a name, like Safaricom or 364-day T-bill.");
  const body = { kind: v.kind, name: name.slice(0, 60) };
  if (v.kind === "stock") {
    const q = Number(String(v.quantity || "").replace(/,/g, ""));
    if (!(q > 0)) return new Error("Enter how many shares you hold.");
    const p = parseKES(v.price);
    if (p == null || p < 0) return new Error("Enter the share price in KES.");
    Object.assign(body, { quantity: q, price_minor: p });
    const c = parseKES(v.cost);
    if (c != null) body.cost_minor = c;
    return body;
  }
  const face = parseKES(v.face);
  if (!face || face <= 0) return new Error("Enter the face value: what it pays back when it matures.");
  if (!v.matures_on) return new Error("Enter the date it matures.");
  Object.assign(body, { face_minor: face, bought_on: v.bought_on || null, matures_on: v.matures_on });
  const c = parseKES(v.cost);
  if (c != null) body.cost_minor = c;
  if (v.kind === "bond") {
    const r = Number(String(v.rate || "").replace(",", "."));
    if (!v.rate || Number.isNaN(r)) return new Error("Enter the coupon rate, like 13.5.");
    Object.assign(body, { rate_pct: r, tax_free: !!v.tax_free });
  }
  return body;
}

const money = (m) => (m == null ? "" : String(m / 100));

function openSheet(item, kind, onSaved) {
  const sheet = document.getElementById("sheet");
  const k = item?.kind || kind;
  const field = (label, name, value, extra = "") => html`<label class="field"><span>${label}</span><input class="input" name="${name}" value="${value ?? ""}" ${extra}></label>`;
  setHTML(sheet, html`<div class="sheet-body">
    <div class="sheet-head"><h2 class="sheet-title">${item ? item.name : `Add ${k === "stock" ? "shares" : k === "tbill" ? "a T-bill" : "a bond"}`}</h2><button type="button" class="sheet-close" data-close>Close</button></div>
    <form class="stack form-stack--mt4" novalidate>
      <p class="form-error" role="alert" hidden></p>
      ${field("Name", "name", item?.name, `maxlength="60" placeholder="${k === "stock" ? "e.g. Safaricom" : k === "tbill" ? "e.g. 364-day T-bill" : "e.g. IFB1/2023/17"}"`)}
      ${k === "stock" ? html`
        ${field("How many shares", "quantity", item?.quantity, 'inputmode="decimal"')}
        ${field("Price per share today (KES)", "price", money(item?.price_minor), 'inputmode="decimal"')}
        ${field("What you paid in all (optional)", "cost", money(item?.cost_minor), 'inputmode="decimal"')}` : html`
        ${field("Face value (KES)", "face", money(item?.face_minor), 'inputmode="decimal"')}
        ${field(k === "tbill" ? "What you paid (KES)" : "What you paid (optional)", "cost", money(item?.cost_minor), 'inputmode="decimal"')}
        ${k === "bond" ? field("Coupon rate (% a year)", "rate", item?.rate_pct, 'inputmode="decimal"') : ""}
        ${field("Bought on", "bought_on", item?.bought_on || todayISO(), 'type="date"')}
        ${field("Matures on", "matures_on", item?.matures_on, 'type="date"')}
        ${k === "bond" ? html`<label class="field field--check"><input type="checkbox" name="tax_free" ${item?.tax_free ? "checked" : ""}> Infrastructure bond (its interest is tax free)</label>` : ""}`}
      <button type="submit" class="btn btn-primary btn-block">Save</button>
      ${item ? html`<button type="button" class="btn btn-soft btn-block" data-remove>Remove</button>` : ""}
    </form></div>`);
  const form = sheet.querySelector("form");
  const err = sheet.querySelector(".form-error");
  const fail = (e) => { err.textContent = e?.message || "That didn't work. Try again."; err.hidden = false; };
  sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    const body = bodyFrom({ ...v, kind: k, tax_free: form.tax_free?.checked });
    if (body instanceof Error) return fail(body);
    try {
      const out = item ? await api.put(`/wealth/securities/${encodeURIComponent(item.id)}`, body) : await api.post("/wealth/securities", body);
      sheet.close();
      showToast(item ? "Saved." : "Added.");
      onSaved(out);
    } catch (error) {
      if (error?.status === 402) sheet.close();
      else fail(error);
    }
  });
  sheet.querySelector("[data-remove]")?.addEventListener("click", async () => {
    if (!confirm(`Remove ${item.name}? Its value leaves your net worth.`)) return;
    try {
      await api.delete(`/wealth/securities/${encodeURIComponent(item.id)}`);
      sheet.close();
      showToast("Removed.");
      onSaved(await api.get("/wealth/securities"));
    } catch (error) {
      fail(error);
    }
  });
  if (!sheet.open) sheet.showModal();
}

export function page(d) {
  const groups = Object.keys(KINDS).map((k) => [k, d.holdings.filter((h) => h.kind === k)]).filter(([, g]) => g.length);
  return html`<div class="stack stack--gap4">
    <a class="card-link" href="#wealth">Wealth</a>
    <section class="card">
      <p class="row-meta">What you hold</p>
      <p class="num"><strong>${kes(d.total_minor)}</strong></p>
      ${d.next_coupon ? html`<p class="row-meta" data-tone="pos">Next coupon: ${kes(d.next_coupon.coupon_after_tax_minor)} after tax from ${d.next_coupon.name}, ${day(d.next_coupon.next_coupon_on)}</p>` : ""}
      <p class="field-hint">Counted in your net worth under Investments.</p>
    </section>
    ${groups.length ? "" : html`<p class="row-meta">Add the NSE shares, Treasury bills and bonds you own. Bills show what they pay at maturity; bonds show each coupon after tax.</p>`}
    ${groups.map(([k, g]) => html`<section class="card"><div class="card-head"><h2 class="card-title">${KINDS[k]}</h2></div><ul class="rows">
      ${g.map((s) => html`<li><button type="button" class="row row--interactive" data-edit="${s.id}">
        <span class="row-main"><span class="row-title">${s.name}</span><span class="row-meta">${holdingLine(s)}</span>
          ${s.kind === "stock" && s.price_stale ? html`<span class="row-meta" data-tone="neg">Price is over a week old. Click to update it.</span>` : ""}</span>
        <strong class="num">${kes(s.value_minor)}</strong></button></li>`)}
    </ul></section>`)}
    <div class="chips" role="group" aria-label="Add">
      <button type="button" class="btn btn-primary" data-add="stock">Add shares</button>
      <button type="button" class="btn btn-soft" data-add="tbill">Add a T-bill</button>
      <button type="button" class="btn btn-soft" data-add="bond">Add a bond</button>
    </div>
    ${d.pro ? "" : html`<p class="field-hint">Free keeps ${d.free_limit}. Pro keeps any number.</p>`}
    <p class="field-hint">${d.prices_note}</p>
  </div>`;
}

export async function render(outlet, { signal }) {
  let d;
  try {
    d = await api.get("/wealth/securities", { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  const draw = (fresh) => { d = fresh; setHTML(outlet, page(d)); };
  draw(d);
  outlet.addEventListener("click", (event) => {
    const add = event.target.closest?.("[data-add]");
    const edit = event.target.closest?.("[data-edit]");
    if (add) {
      if (!d.can_add) openPlanSheet({ reason: `Tracking more than ${d.free_limit} shares, bills or bonds is part of SyncHela Pro.` });
      else openSheet(null, add.dataset.add, draw);
    }
    if (edit) openSheet(d.holdings.find((h) => h.id === edit.dataset.edit), null, draw);
  });
}
