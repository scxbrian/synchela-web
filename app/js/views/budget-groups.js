// Several budgets (API 0041), as the app's BudgetsScreen: a main budget only the person sets,
// budgets under it with their own categories (a category is in one), two cards to a row, tap
// to change or delete. Past Free's budgets after the trial they stay, paused, never deleted.

import { api } from "../api/client.js";
import { $, html, setHTML } from "../lib/dom.js";
import { formatKES, toMinor } from "../lib/money.js";
import { icon } from "../components/icon.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { categoryTile } from "../lib/category-badge.js";

const kes = (m) => formatKES(m, { cents: false });

function openSheet(body) {
  const sheet = $("#sheet");
  if (!sheet) return null;
  setHTML(sheet, body);
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");
  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };
  sheet.querySelector("#sheet-close")?.addEventListener("click", close);
  return { sheet, close };
}

export function groupCards(data) {
  const usage = data.limits?.budgets;
  const locked = Boolean(usage && !usage.unlimited && usage.at_limit);
  const groups = data.groups || [];
  return html`
    <section class="stack" aria-label="Your budgets">
      <div class="cat-section-head">
        <h2 class="card-title">Your budgets</h2>
        ${usage && !usage.unlimited && usage.limit != null
          ? html`<span class="eyebrow">${usage.used > usage.limit
            ? `${usage.limit} of ${usage.limit} on Free · ${usage.used - usage.limit} paused`
            : `${usage.used} of ${usage.limit} on Free`}</span>`
          : ""}
      </div>
      <div class="budget-cards">
        ${groups.map((g) => {
          const pct = Math.max(0, Math.min(100, Number(g.pct_used || 0)));
          const tone = g.frozen ? "" : g.status === "exceeded" ? "neg" : g.status === "warning" ? "warn" : "";
          const foot = g.frozen
            ? "Kept from Pro · paused"
            : g.status === "exceeded"
              ? `Over by ${kes(-g.remaining_minor)}`
              : g.status === "warning"
                ? `${Math.round(g.pct_used)}% used`
                : `${kes(g.remaining_minor)} left`;
          return html`
            <button type="button" class="card budget-card" data-group-id="${g.id}" data-frozen="${g.frozen ? "1" : ""}">
              <span class="budget-card-head">
                <span class="budget-card-name">${g.name}</span>
                <span aria-hidden="true">${icon(g.frozen ? "lock" : "chevron-right")}</span>
              </span>
              <span class="budget-card-cats">${(g.categories || []).length === 1 && g.categories[0].name === g.name
                ? "1 category" : (g.categories || []).map((c) => c.name).join(", ")}</span>
              <span class="budget-card-meter"><span class="budget-card-bar" data-tone="${tone}" data-width-pct="${pct}"></span></span>
              <strong class="num">${kes(g.spent_minor)} of ${kes(g.limit_minor)}</strong>
              <span class="budget-card-foot" data-tone="${tone === "neg" ? "neg" : ""}">${foot}</span>
            </button>
          `;
        })}
        ${locked
          ? html`
              <button type="button" class="budget-card budget-card--new" data-open-plan="Pro has as many budgets as you like.">
                ${icon("lock")}<strong>More budgets with Pro</strong><span>Free has 3 besides your main one</span>
              </button>
            `
          : html`
              <button type="button" class="budget-card budget-card--new" id="budget-new-group">
                ${icon("plus")}<strong>New budget</strong><span>Pick its categories and amount</span>
              </button>
            `}
      </div>
      ${data.main ? flexibleLine(data.main) : ""}
    </section>
  `;
}

function flexibleLine(main) {
  if (main.over_allocated) {
    return notice({
      tone: "warn",
      title: "Your budgets add up to more than your main budget",
      body: `They come to ${kes(main.allocated_minor)}, ${kes(main.allocated_minor - main.limit_minor)} more than ${kes(main.limit_minor)}.`,
    });
  }
  return html`
    <p class="eyebrow">
      In budgets <strong class="num">${kes(main.allocated_minor)}</strong> · Flexible
      <strong class="num">${kes(main.flexible_minor)}</strong> (${kes(main.flexible_spent_minor)} spent)
    </p>
  `;
}

export function categoryList(data) {
  const home = new Map();
  (data.groups || []).forEach((g) => (g.categories || []).forEach((c) => home.set(String(c.id), g)));
  const items = [...(data.budgets || [])].sort((a, b) => Number(b.spent_minor || 0) - Number(a.spent_minor || 0));
  return html`
    <section class="card stack" aria-label="Spending by category">
      <div class="cat-section-head">
        <div class="cat-section-title-wrap">
          <h2 class="card-title">Spending by category</h2>
          <span class="eyebrow">A category can be in one budget</span>
        </div>
        <button type="button" id="budget-add-cat-btn" class="chip-btn cat-add-btn">+ Category</button>
      </div>
      ${items.length === 0
        ? notice({ title: "No spending categories yet", body: "Tap + Category to make one." })
        : html`
            <ul class="rows">
              ${items.map((item) => {
                const g = home.get(String(item.category_id));
                const quiet = !g && !Number(item.spent_minor);
                return html`
                  <li class="row row--tap" data-budget-cat-id="${item.category_id}" data-group-id="${g ? g.id : ""}" ${quiet ? "data-quiet" : ""}>
                    ${categoryTile(item.category_name, "expense")}
                    <div class="row-main">
                      <span class="row-title">${item.category_name}</span>
                      <span class="row-meta" data-tone="${g ? "" : "accent"}">${g ? `In ${g.name}` : "Not in a budget"}</span>
                    </div>
                    <span class="amount num">${kes(item.spent_minor)}</span>
                  </li>
                `;
              })}
            </ul>
          `}
    </section>
  `;
}

/** The main budget: one monthly amount for all spending. Nothing else changes it. */
export function openMainSheet(main, { onSaved } = {}) {
  const current = main?.monthly_limit_minor ? String(Math.round(main.monthly_limit_minor / 100)) : "";
  const s = openSheet(html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">Your monthly budget</h2>
        <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
      </div>
      <p class="eyebrow">One amount for all your spending in a month. Your budgets share it; weeks and years scale it.</p>
      <form id="main-form" class="stack" novalidate>
        <label class="field"><span>Monthly budget (KES)</span>
          <input class="input" name="kes" type="number" min="1" step="1" inputmode="numeric" placeholder="e.g. 40000" value="${current}" required>
        </label>
        <p id="main-err" class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block">Save</button>
        ${main ? html`<button type="button" id="main-remove" class="btn btn-soft btn-block">Remove main budget</button>` : ""}
      </form>
    </div>
  `);
  if (!s) return;
  const { sheet, close } = s;
  const err = sheet.querySelector("#main-err");
  const fail = (e) => { err.textContent = e?.message || "Could not save."; err.hidden = false; };
  sheet.querySelector("#main-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const minor = toMinor(e.target.elements.kes.value);
    if (!minor || minor <= 0) return fail({ message: "Enter an amount greater than KES 0." });
    try {
      await api.put("/budgets/main", { limit_minor: minor });
      close(); showToast("Saved your budget."); onSaved?.();
    } catch (x) { fail(x); }
  });
  sheet.querySelector("#main-remove")?.addEventListener("click", async () => {
    try { await api.delete("/budgets/main"); close(); showToast("Removed your main budget."); onSaved?.(); } catch (x) { fail(x); }
  });
}

/** A budget: name, monthly amount and categories (those in another budget can't be picked). */
export function openGroupSheet(group, data, { onSaved } = {}) {
  const elsewhere = new Map();
  (data.groups || []).filter((g) => g.id !== group?.id)
    .forEach((g) => (g.categories || []).forEach((c) => elsewhere.set(String(c.id), g.name)));
  const picked = new Set((group?.categories || []).map((c) => String(c.id)));
  const cats = [...(data.budgets || [])].sort((a, b) => a.category_name.localeCompare(b.category_name));
  const s = openSheet(html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">${group ? group.name : "New budget"}</h2>
        <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
      </div>
      ${group?.frozen ? html`<p class="eyebrow">Kept from your Pro days and paused. Upgrade to Pro to change it, or delete it.</p>` : ""}
      <form id="group-form" class="stack" novalidate>
        <label class="field"><span>Name</span>
          <input class="input" name="name" maxlength="60" placeholder="e.g. Household, Going out" value="${group?.name || ""}" required>
        </label>
        <label class="field"><span>Monthly amount (KES)</span>
          <input class="input" name="kes" type="number" min="1" step="1" inputmode="numeric" placeholder="e.g. 15000"
            value="${group ? String(Math.round(group.monthly_limit_minor / 100)) : ""}" required>
        </label>
        <span class="eyebrow">Categories</span>
        <div class="chip-wrap">
          ${cats.map((c) => {
            const other = elsewhere.get(String(c.category_id));
            return html`
              <button type="button" class="pick-chip" data-cat="${c.category_id}" aria-pressed="${picked.has(String(c.category_id)) ? "true" : "false"}" ${other ? "disabled" : ""}>
                ${other ? `${c.category_name} · in ${other}` : c.category_name}
              </button>
            `;
          })}
        </div>
        <p id="group-err" class="form-error" role="alert" hidden></p>
        <button type="submit" class="btn btn-primary btn-block">${group ? "Save changes" : "Make budget"}</button>
        ${group ? html`<button type="button" id="group-delete" class="btn btn-soft btn-block">Delete budget</button>` : ""}
      </form>
    </div>
  `);
  if (!s) return;
  const { sheet, close } = s;
  const err = sheet.querySelector("#group-err");
  const fail = (e) => { err.textContent = e?.message || "Could not save."; err.hidden = false; };
  sheet.querySelectorAll(".pick-chip").forEach((chip) => chip.addEventListener("click", () => {
    const id = chip.dataset.cat;
    if (picked.has(id)) picked.delete(id); else picked.add(id);
    chip.setAttribute("aria-pressed", picked.has(id) ? "true" : "false");
  }));
  sheet.querySelector("#group-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    const minor = toMinor(e.target.elements.kes.value);
    if (!name) return fail({ message: "Give the budget a name." });
    if (!minor || minor <= 0) return fail({ message: "Enter an amount greater than KES 0." });
    if (picked.size === 0) return fail({ message: "Pick at least one category." });
    const body = { name, limit_minor: minor, category_ids: [...picked] };
    try {
      if (group) await api.patch(`/budgets/groups/${encodeURIComponent(group.id)}`, body);
      else await api.post("/budgets/groups", body);
      close(); showToast(`Saved ${name}.`); onSaved?.();
    } catch (x) { fail(x); }
  });
  let confirm = false;
  sheet.querySelector("#group-delete")?.addEventListener("click", async (e) => {
    if (!confirm) { confirm = true; e.target.textContent = `Tap again to delete ${group.name}`; return; }
    try {
      await api.delete(`/budgets/groups/${encodeURIComponent(group.id)}`);
      close(); showToast(`Deleted ${group.name}.`); onSaved?.();
    } catch (x) { fail(x); }
  });
}
