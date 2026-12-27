// Bills: recurring payments (rent, KPLC, DSTV, Netflix, a chama) and what's due next.
// The server spots payees paid at a steady interval and suggests them; nothing is tracked
// until the person taps Track. Free tracks 3, Pro any number (a 402 opens the plan sheet).
// Payments are recognised by payee name, so a new SMS for the payee counts automatically.
// Reminders (the day before) come from the Android app; the web shows what's coming.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { formatDay, todayISO } from "../lib/dates.js";
import { categoryTile } from "../lib/category-badge.js";
import { icon } from "../components/icon.js";
import { notice, errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { planSwitch } from "../components/view-switch.js";
import { chamasCard, wireChamasCard } from "./chama.js";

export const CADENCES = [
  ["weekly", "Weekly"],
  ["monthly", "Monthly"],
  ["quarterly", "Every 3 months"],
  ["yearly", "Yearly"],
];
const cadenceLabel = (c) => (CADENCES.find(([v]) => v === c) || [c, c])[1];

let cached = null; // the last GET /bills, so Home can draw its card at once

/** "Due tomorrow", "Overdue 2 days", "Due 5 Jan". */
export function dueText(bill) {
  const n = Number(bill.days_until);
  if (n < 0) return `Overdue ${-n} ${n === -1 ? "day" : "days"}`;
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  if (n <= 7) return `Due in ${n} days`;
  return `Due ${formatDay(bill.next_due)}`;
}

export async function loadBills({ signal } = {}) {
  cached = await api.get("/bills", { signal });
  return cached;
}

export function cachedBills() {
  return cached;
}

/** Home's "Bills we spotted" (23 Dec 2026): regular payments we weren't sure enough to track on
 * our own. Track or "Not a bill" in one click; nothing when there are none. */
export function spottedCard(data) {
  const spotted = (data?.suggestions || []).filter((s) => s.group !== "loan");
  if (!spotted.length) return "";
  return html`
    <section class="card stack" aria-labelledby="spotted-title">
      <div class="card-head">
        <h2 id="spotted-title" class="card-title">Bills we spotted</h2>
        ${spotted.length > 3 ? html`<a class="card-link" href="#bills">See all ${spotted.length}</a>` : ""}
      </div>
      <p class="row-meta">You pay these regularly. Track them to see what's due and what each costs over time.</p>
      <ul class="rows">${spotted.slice(0, 3).map((s) => html`
        <li class="row bill-suggestion">
          <div class="row-main">
            <span class="row-title">${s.name}</span>
            <span class="row-meta">${formatKES(s.amount_minor, { cents: false })} · ${cadenceLabel(s.cadence).toLowerCase()}</span>
            <span class="bill-suggestion-actions">
              <button type="button" class="btn btn-primary btn-sm" data-spot-track="${s.match_key}">Track</button>
              <button type="button" class="btn btn-soft btn-sm" data-spot-dismiss="${s.match_key}">Not a bill</button>
            </span>
          </div>
        </li>`)}</ul>
    </section>`;
}

/** Track or dismiss a spotted bill from Home; returns true when it handled the click. */
export async function spottedClick(event, onDone) {
  const track = event.target.closest("[data-spot-track]");
  const dismiss = event.target.closest("[data-spot-dismiss]");
  const btn = track || dismiss;
  if (!btn) return false;
  const key = track ? track.dataset.spotTrack : dismiss.dataset.spotDismiss;
  const s = (cached?.suggestions || []).find((x) => x.match_key === key);
  if (!s) return true;
  btn.disabled = true;
  try {
    if (track) {
      await api.post("/bills", { name: s.name, cadence: s.cadence, amount_minor: s.amount_minor, next_due: s.next_due, match_key: s.match_key });
      showToast(`Tracking ${s.name}.`);
    } else {
      await api.post("/bills/dismiss", { match_key: s.match_key, name: s.name });
      showToast(`${s.name} won't be suggested again.`);
    }
    await loadBills().catch(() => {});
    onDone?.();
  } catch (error) {
    btn.disabled = false;
    if (error?.status !== 402) showToast(error?.message || "Couldn't do that.");
  }
  return true;
}

function billRow(b, { interactive = true } = {}) {
  const paid = b.status === "paid";
  const tone = b.status === "overdue" ? "neg" : b.status === "due_soon" ? "warn" : paid ? "pos" : "";
  const when = paid ? `Paid ${formatDay(b.last_paid_on)} · next ${formatDay(b.next_due)}` : dueText(b);
  return html`
    <li class="row${interactive ? " row--interactive" : ""}" ${interactive ? html`data-bill-id="${b.id}" tabindex="0" role="button"` : ""}>
      ${categoryTile(b.name, "expense")}
      <div class="row-main">
        <span class="row-title">${b.name}</span>
        <span class="row-meta bill-due" data-tone="${tone}">${when} · ${cadenceLabel(b.cadence)}${b.via_label && b.paid_via !== "payee" ? ` · via ${b.via_label}` : ""}</span>
      </div>
      <span class="amount num">${formatKES(b.amount_minor, { cents: false })}</span>
    </li>
  `;
}

// ---------------------------------------------------------------- subscriptions and fuel (1.0.54, on the web 1.0.56)
function subsCard(s) {
  if (!s?.count) return "";
  const shared = s.yours_monthly_minor && s.yours_monthly_minor < s.monthly_minor;
  const notes = [
    s.trials ? `${s.trials} on a free trial` : "",
    s.price_changes ? `${s.price_changes} changed price lately` : "",
  ].filter(Boolean).join(" · ");
  return html`
    <section class="card bills-summary" aria-label="Subscriptions">
      <div>
        <span class="eyebrow">${s.count} ${s.count === 1 ? "subscription" : "subscriptions"} a month</span>
        <strong class="num">${formatKES(s.monthly_minor, { cents: false })}</strong>
        ${shared ? html`<span class="row-meta">Your part ${formatKES(s.yours_monthly_minor, { cents: false })}</span>` : ""}
      </div>
      <div>
        <span class="eyebrow">A year</span>
        <strong class="num">${formatKES(s.yearly_minor, { cents: false })}</strong>
        ${notes ? html`<span class="row-meta">${notes}</span>` : ""}
      </div>
    </section>`;
}

function fuelCard(f) {
  if (!f || (!f.fuel_minor && !f.toll_minor)) return "";
  return html`
    <a class="card row--link fuel-card" href="#fuel" aria-label="Fuel and tolls">
      <div class="card-head"><h2 class="card-title">Fuel and tolls</h2><span class="card-link">See all ›</span></div>
      <div class="bills-summary">
        <div><span class="eyebrow">Fuel this month</span><strong class="num">${formatKES(f.month_fuel_minor, { cents: false })}</strong></div>
        <div><span class="eyebrow">Tolls this month</span><strong class="num">${formatKES(f.month_toll_minor, { cents: false })}</strong></div>
      </div>
      ${f.ask ? html`<p class="row-meta">How many litres was your last fill-up? Add it to see your price per litre.</p>` : ""}
    </a>`;
}

// ---------------------------------------------------------------- loans
// Fuliza (from statements) and any loan wallet: what is owed, and what borrowing cost.
function loanOwedText(l) {
  if (l.due_on && l.due_on < todayISO()) return `Overdue since ${formatDay(l.due_on)}`;
  return l.due_on ? `You owe this · due ${formatDay(l.due_on)}` : "You owe this";
}

// What the lender's messages add: a stated yearly rate (and what another month costs at it),
// a payment plan or waiver offer, and Okoa's warning about airtime and Bonga Points.
export function loanFacts(l) {
  if (!(l.owed_minor > 0)) return [];
  const out = [];
  if (l.rate_pct != null) {
    out.push(`${l.rate_pct}% a year${l.month_cost_minor ? ` · another month costs ${formatKES(l.month_cost_minor)}` : ""}`);
  }
  if (l.note) out.push(l.note);
  if (l.warning) out.push(l.warning);
  return out;
}

export function loanRow(l, { interactive = true } = {}) {
  const owed = l.owed_minor > 0;
  const month = [];
  if (l.borrowed_month_minor) month.push(`Borrowed ${formatKES(l.borrowed_month_minor, { cents: false })}`);
  if (l.fees_month_minor) month.push(`fees ${formatKES(l.fees_month_minor)}`);
  return html`
    <li class="row${interactive ? " row--interactive" : ""}" ${interactive ? html`data-loan-id="${l.id}" tabindex="0" role="button"` : ""}>
      ${categoryTile(l.name, "expense")}
      <div class="row-main">
        <span class="row-title">${l.name}</span>
        <span class="row-meta bill-due" data-tone="${owed ? "neg" : "pos"}">${owed ? loanOwedText(l) : "Paid off"}</span>
        ${month.length ? html`<span class="row-meta">${month.join(" · ")} this month</span>` : ""}
      </div>
      <span class="amount num">${formatKES(l.owed_minor, { cents: false })}</span>
    </li>
  `;
}

// The server lists the latest borrowed or repaid first and paid-off loans last.
const LOANS_SHOWN = 3;
let allLoans = false; // "See more" stays open while the page reloads after a change

// The real cost of borrowing, last 12 months (Pro): "KES 10 for every KES 1,000 borrowed,
// like a loan at 365% a year", so Fuliza can be set beside a bank or SACCO loan.
export function loanCostText(l) {
  const c = l.cost;
  if (!c || !c.fees_minor) return "";
  const parts = [`${l.name} cost you ${formatKES(c.fees_minor)} in the last 12 months`];
  if (c.per_1000_minor != null) parts.push(`${formatKES(c.per_1000_minor)} for every KES 1,000 borrowed`);
  let text = parts.join(": ");
  if (c.yearly_rate_pct != null) text += `. That's like a loan at ${c.yearly_rate_pct.toLocaleString("en-KE")}% a year`;
  if (c.month_rate_pct != null) text += c.yearly_rate_pct != null ? `, or ${c.month_rate_pct}% a month` : `. That's ${c.month_rate_pct}% a month`;
  return `${text}.`;
}

function loansCard(loans) {
  if (!loans.length) return "";
  const year = loans.reduce((sum, l) => (l.fees_year_minor == null ? null : sum == null ? null : sum + l.fees_year_minor), 0);
  return html`
    <section class="card" aria-labelledby="loans-title">
      <div class="card-head"><h2 id="loans-title" class="card-title">Loans</h2></div>
      <ul class="rows">${(allLoans ? loans : loans.slice(0, LOANS_SHOWN)).map((l) => loanRow(l))}</ul>
      ${loans.length > LOANS_SHOWN
        ? html`<button type="button" id="loans-more" class="btn btn-soft btn-sm" aria-expanded="${allLoans ? "true" : "false"}">${allLoans ? "See fewer" : `See ${loans.length - LOANS_SHOWN} more`}</button>`
        : ""}
      <p class="field-hint loans-cost">
        ${year == null
          ? "See what borrowing cost you this year with Pro."
          : year > 0
            ? `Borrowing cost you ${formatKES(year)} in fees this year.`
            : "No borrowing fees this year."}
      </p>
    </section>
  `;
}

/** Home's "Coming up" card: unpaid bills due soon (a payment takes one off by itself),
 * or a nudge to review suggestions. Nothing at all when nothing is due. */
export function comingUpCard(data) {
  if (!data) return "";
  const tracked = data.bills || [];
  const bills = tracked.filter((b) => b.coming_up ?? true);
  const suggested = (data.suggestions || []).length;
  const owing = (data.loans || []).filter((l) => l.owed_minor > 0);
  if (!bills.length && !owing.length && (!suggested || tracked.length)) return "";
  if (!bills.length && !owing.length) {
    return html`
      <a class="card bills-nudge" href="#bills">
        <span class="tile tile--circle" data-cat-tone="amber">${icon("repeat")}</span>
        <span class="row-main">
          <span class="row-title">SyncHela spotted ${suggested} recurring ${suggested === 1 ? "payment" : "payments"}</span>
          <span class="row-meta">Track your bills and get a reminder before each one.</span>
        </span>
        ${icon("chevron-right")}
      </a>
    `;
  }
  return html`
    <section class="card coming-up" aria-labelledby="coming-up-title" data-go-bills>
      <div class="card-head">
        <h2 id="coming-up-title" class="card-title">Coming up</h2>
        <a class="card-link" href="#bills">Bills & loans${suggested ? html` <span class="count-dot">${suggested}</span>` : ""}</a>
      </div>
      <ul class="rows">
        ${owing.map((l) => html`
          <li class="row">
            ${categoryTile(l.name, "expense")}
            <div class="row-main">
              <span class="row-title">${l.name}</span>
              <span class="row-meta bill-due" data-tone="neg">${l.due_on ? loanOwedText(l) : "You owe this · clears when money comes in"}</span>
            </div>
            <span class="amount num">${formatKES(l.owed_minor, { cents: false })}</span>
          </li>
        `)}
        ${bills.slice(0, Math.max(0, 3 - owing.length)).map((b) => billRow(b, { interactive: false }))}
      </ul>
    </section>
  `;
}

// ---------------------------------------------------------------- sheets
function sheetEl() {
  return document.getElementById("sheet");
}

function billForm(b = {}, { subscription = false } = {}) {
  return html`
    <p id="bill-err" class="form-error" role="alert" hidden></p>
    <label class="field">
      <span>Name</span>
      <input class="input" name="name" type="text" maxlength="80" value="${b.name || ""}"
        placeholder="${subscription ? "e.g. Netflix, Spotify, weekly data bundle" : "e.g. Rent, KPLC, water"}" required>
    </label>
    <label class="field">
      <span>${subscription ? "What it costs each time (KES)" : "Usual amount (KES)"}</span>
      <input class="input num" name="amount" type="text" inputmode="decimal"
        value="${b.amount_minor != null ? String(Math.round(b.amount_minor / 100)) : ""}" placeholder="0" required>
    </label>
    <label class="field">
      <span>${subscription ? "Renews" : "How often"}</span>
      <select class="input" name="cadence">
        ${CADENCES.map(([v, label]) => html`<option value="${v}" ${v === (b.cadence || "monthly") ? "selected" : ""}>${label}</option>`)}
      </select>
    </label>
    <label class="field">
      <span>${subscription ? "Next renewal" : "Next due"}</span>
      <input class="input" name="next_due" type="date" value="${b.next_due || todayISO()}" required>
    </label>
    <label class="field">
      <span>Paid to</span>
      <select class="input" name="paid_via">
        ${PAID_VIA.map(([v, label]) => html`<option value="${v}" ${v === (b.paid_via || "payee") ? "selected" : ""}>${label}</option>`)}
      </select>
    </label>
    <input type="hidden" name="via_ref" value="${b.paid_via && b.paid_via !== "payee" ? b.via_ref || "" : ""}">
    <input type="hidden" name="via_label" value="${b.paid_via && b.paid_via !== "payee" ? b.via_label || "" : ""}">
    <div id="via-slot" class="stack"></div>
  `;
}

function readForm(form, err) {
  const name = form.name.value.trim();
  const amount = parseKES(form.amount.value);
  const fail = (msg) => {
    err.textContent = msg;
    err.hidden = false;
    return null;
  };
  if (!name) return fail("Give the bill a name.");
  if (amount == null || amount < 0) return fail("Enter the usual amount in KES.");
  if (!form.next_due.value) return fail("Pick the next due date.");
  const via = form.paid_via.value;
  const ref = form.via_ref.value || null;
  if (via === "person" && !ref) return fail("Choose the person you pay.");
  if (via === "category" && !ref) return fail("Choose the category.");
  return {
    name, amount_minor: amount, cadence: form.cadence.value, next_due: form.next_due.value,
    paid_via: via,
    via_ref: via === "payee" ? null : ref,
    via_label: via === "payee" ? null : form.via_label.value || null,
  };
}

// "Paid to": a bill cleared by a person (rent to a landlord's number) or by anything filed in a
// category, as on the phone. Payments to that person close to the amount count, even split.
const PAID_VIA = [["payee", "Its own name"], ["person", "A person"], ["category", "A category"]];

function wireVia(form) {
  const slot = form.querySelector("#via-slot");
  const pick = (ref, label) => { form.via_ref.value = ref || ""; form.via_label.value = label || ""; };
  const draw = async () => {
    const via = form.paid_via.value;
    if (via === "payee") { slot.replaceChildren(); return; }
    if (via === "person" && form.via_ref.value) {
      setHTML(slot, html`<div class="row"><div class="row-main"><span class="row-title">${form.via_label.value || form.via_ref.value}</span>
        <span class="row-meta">${form.via_ref.value}</span></div><button type="button" class="btn btn-soft btn-sm" data-via-change>Change</button></div>
        <p class="field-hint">Payments to them close to the amount count, even split over a few days (KES 100 + KES 17).</p>`);
      return;
    }
    setHTML(slot, html`<p class="row-meta">${via === "person" ? "Loading people you've paid…" : "Loading your categories…"}</p>`);
    try {
      if (via === "person") {
        const people = (await api.get("/bills/recipients")).people || [];
        setHTML(slot, people.length
          ? html`<ul class="rows">${people.map((p) => html`<li><button type="button" class="row row--interactive via-pick" data-ref="${p.ref}" data-label="${p.name}">
              <span class="row-main"><span class="row-title">${p.name}</span><span class="row-meta">${p.times} payments · last ${formatDay(p.last_on)}</span></span></button></li>`)}</ul>`
          : html`<p class="row-meta">No one paid by M-Pesa in the last 6 months.</p>`);
      } else {
        const cats = ((await api.get("/accounts")).accounts || []).filter((a) => a.kind === "expense" && !a.archived);
        setHTML(slot, html`<select class="input" data-via-cat aria-label="Category">
            <option value="">Choose a category</option>
            ${cats.map((c) => html`<option value="${c.id}" ${c.id === form.via_ref.value ? "selected" : ""}>${c.name}</option>`)}</select>
          <p class="field-hint">Everything you file in this category counts as paying the bill.</p>`);
      }
    } catch (e) {
      setHTML(slot, html`<p class="row-meta">${e?.message || "Couldn't load that. Check your connection."}</p>`);
    }
  };
  form.paid_via.addEventListener("change", () => { pick(null, null); draw(); });
  slot.addEventListener("click", (e) => {
    if (e.target.closest("[data-via-change]")) { pick(null, null); draw(); return; }
    const b = e.target.closest(".via-pick");
    if (b) { pick(b.dataset.ref, b.dataset.label); draw(); }
  });
  slot.addEventListener("change", (e) => {
    const sel = e.target.closest("[data-via-cat]");
    if (sel) pick(sel.value, sel.selectedOptions[0]?.textContent || "");
  });
  draw();
}

// Quick picks on "Add a subscription" (23 Dec 2026), as on the phone.
export const SUBSCRIPTIONS = ["Netflix", "Spotify", "Showmax", "DStv", "GOtv", "YouTube Premium", "Apple Music", "iCloud",
  "Google One", "ChatGPT", "Amazon Prime", "Boomplay", "Gym"];

function openAddSheet(onDone, group = "bill") {
  const sheet = sheetEl();
  if (!sheet) return;
  const sub = group === "subscription";
  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">${sub ? "Add a subscription" : "Add a bill"}</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        ${sub
          ? html`<div class="chip-row" role="group" aria-label="Popular">${SUBSCRIPTIONS.map((n) => html`<button type="button" class="btn btn-soft btn-sm" data-pick="${n}">${n}</button>`)}</div>`
          : ""}
        <form id="bill-add-form" class="stack form-stack--mt4" novalidate>
          ${billForm({}, { subscription: sub })}
          <p class="field-hint">Use the payee's name as it shows on your M-Pesa or bank messages, so payments are recognised.</p>
          <button type="submit" class="btn btn-primary btn-block">${sub ? "Add subscription" : "Add bill"}</button>
        </form>
      </div>
    `,
  );
  const form = sheet.querySelector("#bill-add-form");
  wireVia(form);
  const err = sheet.querySelector("#bill-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  sheet.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => { form.name.value = b.dataset.pick; form.amount.focus(); }));
  form.addEventListener("input", () => { err.hidden = true; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = readForm(form, err);
    if (!body) return;
    body.group = group;
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api.post("/bills", body);
      sheet.close();
      showToast(`${body.name} added.`);
      onDone?.();
    } catch (error) {
      if (error?.status === 402) sheet.close();
      err.textContent = error?.message || "Could not add the bill.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.showModal();
  form.name.focus();
}

export async function openBillSheet(id, onDone) {
  const sheet = sheetEl();
  if (!sheet) return;
  let bill;
  try {
    bill = (await api.get(`/bills/${encodeURIComponent(id)}`)).bill;
  } catch (error) {
    showToast(error?.message || "Couldn't open that bill.");
    return;
  }
  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">${bill.name}</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <p class="field-hint">
          ${dueText(bill)}${bill.last_paid_on ? ` · last paid ${formatDay(bill.last_paid_on)} (${formatKES(bill.last_amount_minor, { cents: false })})` : " · no payment seen yet"}
        </p>
        <form id="bill-edit-form" class="stack form-stack--mt4" novalidate>
          ${billForm(bill)}
          <label class="hub-row hub-row--pointer bill-remind">
            <span class="row-main">
              <span class="row-title">Remind me the day before</span>
              <span class="row-meta">On the Android app</span>
            </span>
            <input type="checkbox" class="hub-switch" name="remind" ${bill.remind ? "checked" : ""}>
          </label>
          ${bill.group === "subscription" ? html`
            <label class="field"><span class="field-label">Free trial ends</span>
              <input type="date" name="trial_ends_on" class="input" value="${bill.trial_ends_on || ""}">
              <span class="field-hint">SyncHela reminds you two days before, so you can cancel in time. Leave empty for none.</span></label>
            <label class="field"><span class="field-label">Shared by how many people</span>
              <input type="number" name="share_people" class="input" min="1" max="20" step="1" value="${bill.share?.people || 1}">
              <span class="field-hint">Counting you. Your part is what counts in your subscriptions total.</span></label>` : ""}
          <button type="submit" class="btn btn-primary btn-block">Save</button>
        </form>
        ${bill.payments?.length
          ? html`
              <h3 class="eyebrow bill-payments-title">Payments</h3>
              <ul class="rows">
                ${bill.payments.map((p) => html`
                  <li class="row">
                    <div class="row-main"><span class="row-title">${formatDay(p.on)}</span></div>
                    <span class="amount num">${formatKES(p.amount_minor, { cents: false })}</span>
                  </li>
                `)}
              </ul>
            `
          : ""}
        <button type="button" id="bill-stop-btn" class="btn btn-soft btn-block">Stop tracking ${bill.name}</button>
      </div>
    `,
  );
  const form = sheet.querySelector("#bill-edit-form");
  wireVia(form);
  const err = sheet.querySelector("#bill-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("input", () => { err.hidden = true; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = readForm(form, err);
    if (!body) return;
    body.remind = form.remind.checked;
    if (form.trial_ends_on) {
      if (form.trial_ends_on.value) body.trial_ends_on = form.trial_ends_on.value;
      else if (bill.trial_ends_on) body.no_trial = true;
      const people = Math.max(1, Math.min(20, Number(form.share_people.value) || 1));
      if (people !== (bill.share?.people || 1)) {
        body.share_people = people;
        body.share_refs = people > 1 ? (bill.share?.refs || []) : [];
      }
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await api.patch(`/bills/${encodeURIComponent(bill.id)}`, body);
      sheet.close();
      showToast("Saved.");
      onDone?.();
    } catch (error) {
      err.textContent = error?.message || "Could not save.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.querySelector("#bill-stop-btn")?.addEventListener("click", async () => {
    if (!confirm(`Stop tracking ${bill.name}? It won't be suggested again. Its payments stay in your ledger.`)) return;
    try {
      await api.del(`/bills/${encodeURIComponent(bill.id)}`);
      sheet.close();
      showToast(`${bill.name} is no longer tracked.`);
      onDone?.();
    } catch (error) {
      showToast(error?.message || "Couldn't stop tracking it.");
    }
  });
  sheet.showModal();
}

// ---------------------------------------------------------------- the screen
export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let data;
  try {
    data = await loadBills({ signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, errorNotice(error));
    return;
  }
  const reload = () => render(outlet, { signal });
  const { bills: everyBill = [], suggestions: allSuggestions = [], usage = {}, loans = [] } = data;
  // Plan's Loans view (23 Dec 2026, as on the phone): what's owed and loan repayments. Bills &
  // subs has the rest, with what we spotted and adding one.
  const loansView = location.hash.replace(/^#/, "").split("?")[0] === "loans";
  const groups = loansView ? [["loan", "Loan repayments"]] : [["bill", "Bills"], ["subscription", "Subscriptions"]];
  const bills = everyBill.filter((b) => (b.group === "loan") === loansView);
  const suggestions = loansView ? [] : allSuggestions.filter((s) => s.group !== "loan");

  setHTML(
    outlet,
    html`
      <div class="stack stack--gap4">
        ${planSwitch(loansView ? "loans" : "bills")}
        ${loansView ? loansCard(loans) : ""}
        ${loansView && !loans.length && !bills.length
          ? notice({ title: "No loans", body: "Fuliza, M-Shwari, Hustler Fund, Okoa and other loans show here once their messages come in, with what you owe and what borrowing cost." })
          : ""}
        ${loansView ? "" : bills.length
          ? html`
              <section class="card bills-summary" aria-label="Bills total">
                <div>
                  <span class="eyebrow">About a month</span>
                  <strong class="num">${formatKES(data.monthly_total_minor, { cents: false })}</strong>
                </div>
                <div>
                  <span class="eyebrow">Next 30 days</span>
                  <strong class="num">${formatKES(data.next_30_days_minor, { cents: false })}</strong>
                </div>
              </section>
              ${subsCard(data.subscriptions)}
              ${groups.map(([group, title]) => {
                // 1.0.45: bills (what the home runs on), subscriptions (cancel any time), loans.
                const inGroup = bills.filter((b) => (b.group || "bill") === group);
                return inGroup.length
                  ? html`
                      <section class="card" aria-labelledby="bills-${group}">
                        <div class="card-head"><h2 id="bills-${group}" class="card-title">${title}</h2></div>
                        <ul class="rows">${inGroup.map((b) => billRow(b))}</ul>
                      </section>
                    `
                  : "";
              })}
            `
          : notice({
              title: "No bills tracked yet",
              body: suggestions.length
                ? "SyncHela found payments that repeat. Track the ones that are bills and you'll see what's due next."
                : "Add rent, KPLC, DSTV, a chama or any payment that repeats, and see what's due next.",
            })}

        ${suggestions.length
          ? html`
              <section class="card" aria-labelledby="suggested-title">
                <div class="card-head">
                  <h2 id="suggested-title" class="card-title">Spotted in your payments</h2>
                </div>
                <ul class="rows">
                  ${suggestions.map((s) => html`
                    <li class="row bill-suggestion" data-key="${s.match_key}">
                      ${categoryTile(s.name, "expense")}
                      <div class="row-main">
                        <span class="row-title">${s.name}</span>
                        <span class="row-meta">${cadenceLabel(s.cadence)} · ${formatKES(s.amount_minor, { cents: false })} · paid ${s.payments} times</span>
                        <span class="bill-suggestion-actions">
                          <button type="button" class="btn btn-primary btn-sm" data-track="${s.match_key}">Track</button>
                          <button type="button" class="btn btn-soft btn-sm" data-dismiss="${s.match_key}">Not a bill</button>
                        </span>
                      </div>
                    </li>
                  `)}
                </ul>
              </section>
            `
          : ""}

        ${loansView && bills.length
          ? html`<section class="card" aria-labelledby="bills-loan">
              <div class="card-head"><h2 id="bills-loan" class="card-title">Loan repayments</h2></div>
              <ul class="rows">${bills.map((b) => billRow(b))}</ul>
            </section>`
          : ""}
        ${loansView ? "" : fuelCard(data.fuel)}
        ${loansView ? "" : html`<div id="rent-slot"></div><div id="chamas-slot"></div>`}
        ${loansView ? "" : html`<div class="bill-actions">
          <button type="button" id="bill-add-btn" class="btn btn-primary">${icon("plus")} Add a bill</button>
          <button type="button" id="sub-add-btn" class="btn btn-soft">${icon("plus")} Add a subscription</button>
        </div>`}
        <p class="field-hint" ${loansView ? "hidden" : ""}>
          ${usage.unlimited
            ? "Reminders arrive on the Android app the day before each bill."
            : `${usage.used ?? bills.length} of ${usage.limit ?? 3} free bills tracked. Pro tracks any number. Reminders arrive on the Android app the day before each bill.`}
        </p>
      </div>
    `,
  );

  outlet.querySelector("#bill-add-btn")?.addEventListener("click", () => openAddSheet(reload));
  // Chamas (Pro, 24 Dec 2026): loaded after the bills so a slow answer never holds the page.
  const rentSlot = outlet.querySelector("#rent-slot");
  if (rentSlot) {
    api.get("/chamas?kind=rent", { signal }).then((list) => {
      setHTML(rentSlot, chamasCard(list, "rent"));
      wireChamasCard(rentSlot, (c) => { location.hash = `#chama/${encodeURIComponent(c.id)}`; });
    }).catch(() => {});
  }
  const chamaSlot = outlet.querySelector("#chamas-slot");
  if (chamaSlot) {
    api.get("/chamas?kind=chama", { signal }).then((list) => {
      setHTML(chamaSlot, chamasCard(list));
      wireChamasCard(chamaSlot, (c) => { location.hash = `#chama/${encodeURIComponent(c.id)}`; });
    }).catch(() => {});
  }
  outlet.querySelector("#sub-add-btn")?.addEventListener("click", () => openAddSheet(reload, "subscription"));
  const wireLoans = () => {
    outlet.querySelectorAll("[data-loan-id]").forEach((row) => {
      const open = () => { location.hash = `#loan/${encodeURIComponent(row.dataset.loanId)}`; };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
    outlet.querySelector("#loans-more")?.addEventListener("click", () => {
      allLoans = !allLoans;
      const holder = document.createElement("div");
      setHTML(holder, loansCard(loans));
      outlet.querySelector("#loans-title").closest("section").replaceWith(holder.firstElementChild);
      wireLoans();
      outlet.querySelector("#loans-more")?.focus();
    });
  };
  wireLoans();
  outlet.querySelectorAll("[data-bill-id]").forEach((row) => {
    // Each bill has its own page now (23 Dec 2026), with Edit bill on it.
    const open = () => { location.hash = `#bill/${encodeURIComponent(row.dataset.billId)}`; };
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
  outlet.querySelectorAll("[data-track]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = suggestions.find((x) => x.match_key === btn.dataset.track);
      btn.disabled = true;
      try {
        await api.post("/bills", {
          name: s.name, cadence: s.cadence, amount_minor: s.amount_minor, next_due: s.next_due, match_key: s.match_key,
        });
        showToast(`Tracking ${s.name}. Next due ${formatDay(s.next_due)}.`);
        reload();
      } catch (error) {
        btn.disabled = false;
        if (error?.status !== 402) showToast(error?.message || "Couldn't track it.");
      }
    });
  });
  outlet.querySelectorAll("[data-dismiss]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const s = suggestions.find((x) => x.match_key === btn.dataset.dismiss);
      btn.disabled = true;
      try {
        await api.post("/bills/dismiss", { match_key: s.match_key, name: s.name });
        showToast(`${s.name} won't be suggested again.`);
        reload();
      } catch (error) {
        btn.disabled = false;
        showToast(error?.message || "Couldn't do that.");
      }
    });
  });
}
