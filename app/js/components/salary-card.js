// Plan → Pay's Salary card: which account, how much and which day the person says, then each payday
// as it came: on time or late, a raise or a bonus. Free sees the last three; Pro all, and growth.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { showToast } from "./toast.js";
import { openPlanSheet } from "./plan-sheet.js";

const kes = (minor) => formatKES(minor, { cents: false });
const days = (n) => `${n} ${n === 1 ? "day" : "days"}`;

/** "1 day late", "On time", "2 days early". */
export const paydayTiming = (late) => (late > 0 ? `${days(late)} late` : late < 0 ? `${days(-late)} early` : "On time");

/** What changed that payday, in words; "" when it was the usual amount. */
export function paydayChange(p) {
  const by = p.pct == null ? "" : `${Math.abs(p.pct)}%`;
  const main = {
    raise: `Salary went up ${by}`,
    bonus: `Bonus: ${by} more than usual`,
    higher: `${by} higher. A raise if the next one matches, a bonus if not`,
    cut: `Salary went down ${by}`,
    short: `${by} less than usual`,
    lower: `${by} lower than usual`,
  }[p.change];
  const extra = p.extra_minor > 0 ? `Extra ${kes(p.extra_minor)}${p.extra_pct != null ? ` (${p.extra_pct}%)` : ""}` : "";
  return [main, extra].filter(Boolean).join(" · ");
}

export function nextPayText(s) {
  const on = s.next_due_on ? formatDay(s.next_due_on) : "";
  if (s.status === "late") return `Delayed by ${days(s.days_late)}. It was due ${on}.`;
  if (s.status === "lost") return `No salary seen since the one due ${on}. Changed jobs or accounts? Tap Edit.`;
  if (s.status === "today") return "Due today.";
  if (s.status === "none_yet") return `No payment near ${kes(s.tracking.amount_minor)} found yet. Next one due ${on}.`;
  return `Next one due ${on}.`;
}

export function growthText(g) {
  const since = `since ${formatDay(g.since)} ${g.since.slice(0, 4)}`;
  const change = g.pct > 0 ? `Up ${g.pct}% ${since}` : g.pct < 0 ? `Down ${-g.pct}% ${since}` : `The same ${since}`;
  return [
    change,
    g.bonus_minor > 0 ? `${kes(g.bonus_minor)} in bonuses` : "",
    // Typed past salaries (26 Dec 2026) have no real dates, so they don't count here.
    !g.paydays ? "" : g.late_count ? `late ${g.late_count} of ${g.paydays} times` : "never late",
  ].filter(Boolean).join(" · ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function paydayRow(p) {
  const change = paydayChange(p);
  const down = ["cut", "short", "lower"].includes(p.change);
  if (p.typed) {
    // A past salary typed in the app (Pro): a month, no payment to open.
    return html`
      <li class="row">
        <div class="row-main">
          <span class="row-title">${MONTHS[Number(p.due_on.slice(5, 7)) - 1]} ${p.due_on.slice(0, 4)}</span>
          <span class="row-meta">${["Typed by you", p.employer].filter(Boolean).join(" · ")}</span>
          ${change ? html`<span class="row-meta bill-due detail-wrap" data-tone="${down ? "neg" : "pos"}">${change}</span>` : ""}
        </div>
        <span class="amount num">${kes(p.amount_minor)}</span>
      </li>
    `;
  }
  return html`
    <li class="row row--interactive" data-payday-tx="${p.transaction_id}" tabindex="0" role="button">
      <div class="row-main">
        <span class="row-title">${formatDay(p.paid_on)}</span>
        <span class="row-meta bill-due" data-tone="${p.days_late > 0 ? "neg" : ""}">${paydayTiming(p.days_late)}</span>
        ${change ? html`<span class="row-meta bill-due detail-wrap" data-tone="${down ? "neg" : "pos"}">${change}</span>` : ""}
      </div>
      <span class="amount num">${kes(p.amount_minor)}</span>
    </li>
  `;
}

export function salaryCard(s) {
  const t = s.tracking;
  const g = s.suggestion;
  const more = s.payday_count > (s.paydays || []).length;
  return html`
    <section class="card stack" aria-labelledby="salary-title">
      <div class="card-head">
        <div>
          <h2 id="salary-title" class="card-title">Salary</h2>
          <span class="eyebrow">${t ? `Into ${t.account_name} · around day ${t.pay_day}` : "When it came, and how it has grown"}</span>
        </div>
        <button type="button" class="chip-btn" data-salary-edit>${t ? "Edit" : "Set up"}</button>
      </div>
      ${!t
        ? html`
          <p class="row-meta detail-wrap">${g
            ? `About ${kes(g.amount_minor)} comes from ${g.payer || "one payer"} into ${g.account_name} around day ${g.pay_day} each month. Is that your salary?`
            : "Pick the account your salary comes into and the amount. SyncHela then logs each payday, tells you when it's late, and spots a raise or a bonus."}</p>
          ${g ? html`<button type="button" class="btn btn-primary btn-block" data-salary-yes>Yes, track it</button>` : ""}`
        : html`
          <div>
            <div class="stat-value num">${kes(s.usual_minor)}</div>
            <p class="row-meta bill-due detail-wrap" data-tone="${["late", "lost"].includes(s.status) ? "neg" : ""}">${nextPayText(s)}</p>
            ${s.growth ? html`<p class="row-meta bill-due detail-wrap" data-tone="${s.growth.pct > 0 ? "pos" : ""}">${growthText(s.growth)}</p>` : ""}
          </div>
          <ul class="rows">${s.paydays.map(paydayRow)}</ul>
          ${s.locked && s.payday_count > 0
            ? html`<button type="button" class="card-link" data-salary-plans>${more ? `See all ${s.payday_count} paydays and how your pay has grown with Pro` : "See how your pay has grown with Pro"}</button>`
            : ""}`}
    </section>
  `;
}

async function openSheet(s, onSaved) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  let accounts;
  try {
    accounts = ((await api.get("/accounts")).accounts || []).filter((a) => a.kind === "asset" && !a.archived);
  } catch (err) {
    showToast(err?.message || "Couldn't load your accounts.");
    return;
  }
  const now = s.tracking || s.suggestion;
  setHTML(sheet, html`
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Track your salary</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form id="salary-form" class="stack form-stack--mt4" novalidate>
        <p class="field-hint">Payments near this amount into this account are logged as paydays.</p>
        <label class="field"><span>Account it comes into</span>
          <select class="input" name="account">${accounts.map((a) => html`<option value="${a.id}" ${a.id === now?.account_id ? "selected" : ""}>${a.name}</option>`)}</select></label>
        <div class="grid-2">
          <label class="field"><span>Take-home amount (KES)</span>
            <input class="input num" name="amount" inputmode="decimal" value="${now ? Math.floor(now.amount_minor / 100) : ""}" placeholder="e.g. 65000"></label>
          <label class="field"><span>Pay day</span>
            <input class="input num" name="day" inputmode="numeric" maxlength="2" value="${now?.pay_day ?? ""}" placeholder="e.g. 28"></label>
        </div>
        <p class="field-hint">In a shorter month, the last day counts.</p>
        <p class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block">Save</button>
        ${s.tracking ? html`<button type="button" class="btn btn-soft btn-block" data-stop>Stop tracking</button>` : ""}
      </form>
    </div>
  `);
  const form = sheet.querySelector("#salary-form");
  const error = form.querySelector(".form-error");
  const fail = (text) => { error.textContent = text; error.hidden = false; };
  const run = async (btn, work, done) => {
    btn.disabled = true;
    try {
      await work();
      sheet.close();
      showToast(done);
      onSaved();
    } catch (err) {
      btn.disabled = false;
      fail(err?.message || "Couldn't save that.");
    }
  };
  sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
  form.querySelector("[data-stop]")?.addEventListener("click", (e) =>
    run(e.currentTarget, () => api.del("/budgets/salary"), "Salary tracking is off. Your payments stay."));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const amount_minor = parseKES(form.amount.value) || 0;
    const pay_day = Number(form.day.value);
    if (!form.account.value) return fail("Pick the account your salary comes into.");
    if (amount_minor <= 0) return fail("Enter what usually arrives, in KES.");
    if (!Number.isInteger(pay_day) || pay_day < 1 || pay_day > 31) return fail("Enter the day of the month, from 1 to 31.");
    return run(form.querySelector("[type=submit]"), () => api.put("/budgets/salary", { account_id: form.account.value, amount_minor, pay_day }), "Salary saved.");
  });
  if (!sheet.open) sheet.showModal();
}

/** Loads the card into `slot`. A failure leaves the rest of Pay alone. */
export async function mountSalaryCard(slot, { signal }) {
  if (!slot) return;
  let data;
  const load = async () => {
    try {
      data = await api.get("/budgets/salary", { signal });
      setHTML(slot, salaryCard(data));
    } catch (err) {
      if (!isAbort(err)) setHTML(slot, "");
    }
  };
  slot.addEventListener("click", async (e) => {
    const payday = e.target.closest("[data-payday-tx]");
    if (payday) location.hash = `#tx/${encodeURIComponent(payday.dataset.paydayTx)}`;
    else if (e.target.closest("[data-salary-edit]")) openSheet(data, load);
    else if (e.target.closest("[data-salary-plans]")) openPlanSheet({ reason: "Pay" });
    else {
      const yes = e.target.closest("[data-salary-yes]");
      if (!yes) return;
      yes.disabled = true;
      const { account_id, amount_minor, pay_day } = data.suggestion;
      try {
        await api.put("/budgets/salary", { account_id, amount_minor, pay_day });
        showToast("Tracking your salary.");
        load();
      } catch (err) {
        yes.disabled = false;
        showToast(err?.message || "Couldn't save that.");
      }
    }
  }, { signal });
  await load();
}
