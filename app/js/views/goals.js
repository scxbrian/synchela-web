// Savings goals: "Laptop, KES 80,000 by June", linked to the wallet the money sits in
// (M-Shwari, Ziidi, an MMF, a bank). Progress is that wallet's balance, never typed in, and
// when goals share a wallet the oldest fills first. Free keeps 2 goals, Pro any number
// (a 402 opens the plan sheet).
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { todayISO } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { notice, errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { planSwitch } from "../components/view-switch.js";

let cached = null; // the last GET /goals, so Home can draw its card at once

export async function loadGoals({ signal } = {}) {
  cached = await api.get("/goals", { signal });
  return cached;
}

export function cachedGoals() {
  return cached;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30 Jun 2027": goals run past the current year, so the year always shows. */
export function goalDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** The line under a goal: how it's going, in words. */
export function goalStatusText(g) {
  if (g.status === "reached") return "Reached. Well done.";
  if (g.status === "overdue") return `${formatKES(g.remaining_minor, { cents: false })} to go · the date has passed`;
  const pace = g.monthly_needed_minor
    ? `Save ${formatKES(g.monthly_needed_minor, { cents: false })} a month to reach it by ${goalDate(g.target_date)}`
    : `${formatKES(g.remaining_minor, { cents: false })} to go`;
  return g.status === "behind" ? `Behind · ${pace}` : pace;
}

const toneOf = (g) => (g.status === "reached" ? "pos" : g.status === "behind" || g.status === "overdue" ? "warn" : "");

function goalRow(g, { interactive = true } = {}) {
  return html`
    <li class="goal${interactive ? " row--interactive" : ""}" ${interactive ? html`data-goal-id="${g.id}" tabindex="0" role="button"` : ""}>
      <div class="goal-head">
        <span class="row-title">${g.name}</span>
        <span class="num goal-figures">
          <strong>${formatKES(g.saved_minor, { cents: false })}</strong>
          <span class="goal-of"> of ${formatKES(g.target_minor, { cents: false })}</span>
        </span>
      </div>
      <progress class="insight-progress goal-bar" data-tone="${toneOf(g)}" max="100" value="${g.pct}"
        aria-label="${g.name}: ${g.pct}% saved">${g.pct}%</progress>
      <span class="row-meta bill-due" data-tone="${toneOf(g)}">${goalStatusText(g)}</span>
      <span class="row-meta">${g.pct}% · in ${g.account ? g.account.name + (g.account.hidden ? " (hidden)" : "") : "a removed wallet"}</span>
    </li>
  `;
}

/** The goal Home shows: the nearest unfinished one with a date, else the oldest unfinished. */
export function topGoal(goals) {
  const open = goals.filter((g) => g.status !== "reached");
  const dated = open.filter((g) => g.target_date).sort((a, b) => a.target_date.localeCompare(b.target_date));
  return dated[0] || open[0] || goals[0] || null;
}

/** Home's goal card, under the hero's "Total saved". With no goals yet, a nudge to set one. */
export function goalCard(data) {
  if (!data) return "";
  const goals = data.goals || [];
  const top = topGoal(goals);
  if (!top) {
    return html`
      <a class="card bills-nudge" href="#goals">
        <span class="tile tile--circle" data-cat-tone="green">${icon("plus")}</span>
        <span class="row-main">
          <span class="row-title">Set a savings goal</span>
          <span class="row-meta">Name what you're saving for and watch the bar fill as money lands in your wallet.</span>
        </span>
        ${icon("chevron-right")}
      </a>
    `;
  }
  const more = goals.length - 1;
  return html`
    <section class="card goal-card" aria-labelledby="goal-card-title" data-go-goals>
      <div class="card-head">
        <h2 id="goal-card-title" class="card-title">Savings goal</h2>
        <a class="card-link" href="#goals">${more > 0 ? `All goals (${goals.length})` : "Goals"}</a>
      </div>
      <ul class="rows">${goalRow(top, { interactive: false })}</ul>
    </section>
  `;
}

// ---------------------------------------------------------------- sheets
function sheetEl() {
  return document.getElementById("sheet");
}

function goalForm(g, wallets) {
  const chosen = g?.account?.id || wallets[0]?.id;
  return html`
    <p id="goal-err" class="form-error" role="alert" hidden></p>
    <label class="field">
      <span>What are you saving for?</span>
      <input class="input" name="name" type="text" maxlength="60" value="${g?.name || ""}"
        placeholder="e.g. Laptop, rent buffer, school fees" required>
    </label>
    <label class="field">
      <span>Target (KES)</span>
      <input class="input num" name="target" type="text" inputmode="decimal"
        value="${g ? String(Math.round(g.target_minor / 100)) : ""}" placeholder="0" required>
    </label>
    <label class="field">
      <span>Saved in</span>
      <select class="input" name="account">
        ${g?.account?.hidden ? html`<option value="${g.account.id}" selected>${g.account.name} (hidden)</option>` : ""}
        ${wallets.map((w) => html`<option value="${w.id}" ${w.id === chosen ? "selected" : ""}>${w.name} · ${formatKES(w.balance_minor, { cents: false })}</option>`)}
      </select>
    </label>
    <label class="field">
      <span>By when (optional)</span>
      <input class="input" name="target_date" type="date" min="${todayISO()}" value="${g?.target_date || ""}">
    </label>
    <p class="field-hint">Progress is what's in this wallet. When two goals share a wallet, the older goal fills first.</p>
  `;
}

function readForm(form, err) {
  const name = form.name.value.trim();
  const target = parseKES(form.target.value);
  const fail = (msg) => {
    err.textContent = msg;
    err.hidden = false;
    return null;
  };
  if (!name) return fail("Give the goal a name.");
  if (target == null || target <= 0) return fail("Enter how much you want to save, in KES.");
  if (!form.account.value) return fail("Pick the wallet you're saving in.");
  if (form.target_date.value && form.target_date.value <= todayISO()) return fail("Pick a date after today, or leave it empty.");
  return { name, target_minor: target, account_id: form.account.value, target_date: form.target_date.value || null };
}

function openGoalSheet(data, goal, onDone) {
  const sheet = sheetEl();
  if (!sheet) return;
  const editing = Boolean(goal);
  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">${editing ? goal.name : "New savings goal"}</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        ${editing ? html`<p class="field-hint">${formatKES(goal.saved_minor, { cents: false })} of ${formatKES(goal.target_minor, { cents: false })} · ${goalStatusText(goal)}</p>` : ""}
        <form id="goal-form" class="stack form-stack--mt4" novalidate>
          ${goalForm(goal, data.wallets || [])}
          <button type="submit" class="btn btn-primary btn-block">${editing ? "Save" : "Add goal"}</button>
        </form>
        ${editing ? html`<button type="button" id="goal-delete-btn" class="btn btn-soft btn-block">Delete ${goal.name}</button>` : ""}
      </div>
    `,
  );
  const form = sheet.querySelector("#goal-form");
  const err = sheet.querySelector("#goal-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("input", () => { err.hidden = true; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = readForm(form, err);
    if (!body) return;
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      if (editing) await api.patch(`/goals/${encodeURIComponent(goal.id)}`, body);
      else await api.post("/goals", body);
      sheet.close();
      showToast(editing ? "Saved." : `${body.name} added.`);
      onDone?.();
    } catch (error) {
      if (error?.status === 402) sheet.close();
      err.textContent = error?.message || "Could not save the goal.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.querySelector("#goal-delete-btn")?.addEventListener("click", async () => {
    if (!confirm(`Delete ${goal.name}? The money stays in ${goal.account?.name || "its wallet"}.`)) return;
    try {
      await api.del(`/goals/${encodeURIComponent(goal.id)}`);
      sheet.close();
      showToast(`${goal.name} deleted.`);
      onDone?.();
    } catch (error) {
      showToast(error?.message || "Couldn't delete it.");
    }
  });
  sheet.showModal();
  if (!editing) form.name.focus();
}

// ---------------------------------------------------------------- the screen
export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  let data;
  try {
    data = await loadGoals({ signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, errorNotice(error));
    return;
  }
  const reload = () => render(outlet, { signal });
  const { goals = [], wallets = [], usage = {} } = data;
  const canAdd = wallets.length > 0;

  setHTML(
    outlet,
    html`
      <div class="stack stack--gap4">
        ${planSwitch("goals")}
        ${goals.length
          ? html`
              <section class="card bills-summary" aria-label="Goals total">
                <div>
                  <span class="eyebrow">Saved</span>
                  <strong class="num">${formatKES(data.total_saved_minor, { cents: false })}</strong>
                </div>
                <div>
                  <span class="eyebrow">Target</span>
                  <strong class="num">${formatKES(data.total_target_minor, { cents: false })}</strong>
                </div>
              </section>
              <section class="card" aria-labelledby="goals-title">
                <div class="card-head"><h2 id="goals-title" class="card-title">Your goals</h2></div>
                <ul class="rows goals">${goals.map((g) => goalRow(g))}</ul>
              </section>
            `
          : notice({
              title: "No savings goals yet",
              body: canAdd
                ? "Name what you're saving for and the wallet it's in. SyncHela fills the bar as money arrives there."
                : "Add a wallet first (M-Shwari, an MMF, a bank), then set a goal for it.",
            })}

        ${canAdd
          ? html`<button type="button" id="goal-add-btn" class="btn btn-primary btn-block">${icon("plus")} New goal</button>`
          : html`<a class="btn btn-primary btn-block" href="#wallets">Add a wallet</a>`}
        <a class="card bills-nudge" href="#challenges">
          <span class="tile tile--circle" data-cat-tone="green">${icon("trophy")}</span>
          <span class="row-main">
            <span class="row-title">Challenges</span>
            <span class="row-meta">Save with friends</span>
          </span>
          ${icon("chevron-right")}
        </a>
        <a class="card bills-nudge" href="#plans">
          <span class="tile tile--circle" data-cat-tone="green">${icon("user")}</span>
          <span class="row-main">
            <span class="row-title">Plan With Me</span>
            <span class="row-meta">A trip, a party: split the costs and save for your share</span>
          </span>
          ${icon("chevron-right")}
        </a>
        ${usage.unlimited ? "" : html`<p class="field-hint">${usage.used ?? goals.length} of ${usage.limit ?? 2} free goals. Pro keeps any number.</p>`}
      </div>
    `,
  );

  outlet.querySelector("#goal-add-btn")?.addEventListener("click", () => openGoalSheet(data, null, reload));
  outlet.querySelectorAll("[data-goal-id]").forEach((row) => {
    const open = () => openGoalSheet(data, goals.find((g) => g.id === row.dataset.goalId), reload);
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
}
