import { api, isAbort } from "../api/client.js";
import { getState, subscribe } from "../state.js";
import { $, html, setHTML } from "../lib/dom.js";
import { formatKES, toMinor } from "../lib/money.js";
import { icon } from "../components/icon.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { categoryTile } from "../lib/category-badge.js";

function statusMeta(item) {
  if (item.status === "exceeded") {
    return {
      badge: "100%+ Exceeded",
      tone: "neg",
      barClass: "budget-bar--exceeded",
      widthPct: 100,
    };
  }
  if (item.status === "warning") {
    return {
      badge: `${item.pct_used}% · 80% Alert`,
      tone: "warn",
      barClass: "budget-bar--warning",
      widthPct: Math.min(100, Math.max(0, Number(item.pct_used || 0))),
    };
  }
  if (item.status === "ok") {
    return {
      badge: `${item.pct_used}% used`,
      tone: "pos",
      barClass: "budget-bar--ok",
      widthPct: Math.min(100, Math.max(0, Number(item.pct_used || 0))),
    };
  }
  return {
    badge: "No limit set",
    tone: "",
    barClass: "budget-bar--unset",
    widthPct: 0,
  };
}

function openBudgetSheet(item, monthLabel, { onSaved } = {}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  const existingMajor =
    item.limit_minor != null ? (Number(item.limit_minor) / 100).toFixed(0) : "";

  setHTML(
    sheet,
    html`
      <div class="sheet-body stack">
        <div class="sheet-head">
          <h2 class="sheet-title">${item.category_name} budget</h2>
          <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
        </div>
        <p class="eyebrow">
          Monthly spending cap for <strong>${monthLabel}</strong>. Warnings trigger at <strong>80%</strong> and <strong>100%</strong>.
        </p>
        <p class="eyebrow">
          Spent so far: <strong>${formatKES(item.spent_minor, { cents: false })}</strong>
        </p>

        <form id="budget-form" class="stack" novalidate>
          <label class="field">
            <span>Monthly limit (KES)</span>
            <input
              class="input"
              name="limit_kes"
              type="number"
              step="1"
              min="1"
              inputmode="numeric"
              placeholder="e.g. 15000"
              value="${existingMajor}"
              required
            >
          </label>
          <p id="budget-err" class="form-error" role="alert" hidden></p>
          <button type="submit" id="budget-save-btn" class="btn btn-primary btn-block">
            Save monthly budget
          </button>
          ${item.limit_minor != null
            ? html`
                <button type="button" id="budget-remove-btn" class="btn btn-soft btn-block">
                  Remove budget limit
                </button>
              `
            : ""}
        </form>
      </div>
    `,
  );

  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");

  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };
  sheet.querySelector("#sheet-close")?.addEventListener("click", close);

  const form = sheet.querySelector("#budget-form");
  const errEl = sheet.querySelector("#budget-err");
  const saveBtn = sheet.querySelector("#budget-save-btn");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const limitMinor = toMinor(form.elements.limit_kes.value);
    if (!limitMinor || limitMinor <= 0) {
      errEl.textContent = "Enter a monthly budget greater than KES 0.";
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";

    try {
      await api.put(`/budgets/${encodeURIComponent(item.category_id)}`, {
        limit_minor: limitMinor,
      });
      close();
      showToast(`Saved ${item.category_name} budget.`);
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      errEl.textContent = err?.message || "Could not save budget.";
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save monthly budget";
    }
  });

  sheet.querySelector("#budget-remove-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Removing…";
    try {
      await api.delete(`/budgets/${encodeURIComponent(item.category_id)}`);
      close();
      showToast(`Removed ${item.category_name} budget.`);
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      errEl.textContent = err?.message || "Could not remove budget.";
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Remove budget limit";
    }
  });
}

function alertsBanner(alerts) {
  if (!alerts || alerts.length === 0) return "";
  const exceeded = alerts.filter((a) => a.status === "exceeded");
  const warning = alerts.filter((a) => a.status === "warning");

  return html`
    <section class="notice" data-tone="${exceeded.length > 0 ? "danger" : "warn"}" aria-label="Budget threshold alerts">
      <div class="stack">
        <p class="notice-title">
          ${exceeded.length > 0
            ? `${exceeded.length} ${exceeded.length === 1 ? "category at 100%+" : "categories at 100%+"}`
            : `${warning.length} ${warning.length === 1 ? "category crossed 80%" : "categories crossed 80%"}`}
        </p>
        <ul class="rows">
          ${alerts.map(
            (a) => html`
              <li class="row">
                <div class="row-main">
                  <span class="row-title">${a.category_name} · ${a.pct_used}%</span>
                  <span class="row-meta">
                    Spent ${formatKES(a.spent_minor, { cents: false })} of ${formatKES(a.limit_minor, { cents: false })}
                  </span>
                </div>
                <span class="chip-btn">${a.status === "exceeded" ? "100%+" : "80%"}</span>
              </li>
            `,
          )}
        </ul>
      </div>
    </section>
  `;
}

export async function render(outlet, { signal }) {
  setHTML(
    outlet,
    html`
      <div class="stack" aria-hidden="true">
        <div class="skeleton skeleton--hero"></div>
        <div class="skeleton skeleton--card"></div>
      </div>
    `,
  );

  let data = null;

  const load = async () => {
    const month = getState().month;
    try {
      data = await api.get("/budgets", {
        query: month ? { month } : undefined,
        signal,
      });
    } catch (err) {
      if (isAbort(err)) return;
      throw err;
    }
    if (signal.aborted) return;

    const items = data.budgets || [];
    const byId = new Map(items.map((b) => [String(b.category_id), b]));
    const budgetedCount = items.filter((b) => b.limit_minor != null).length;

    setHTML(
      outlet,
      html`
        <div class="stack">
          <section class="hero-card" aria-label="Monthly budget summary">
            <div class="hero-top">
              <div>
                <span class="hero-label">Monthly budget (${data.month})</span>
                <div class="hero-value num">${formatKES(data.total_budget_minor, { cents: false })}</div>
              </div>
              <span class="hero-pill">
                ${budgetedCount} budgeted ${budgetedCount === 1 ? "category" : "categories"}
              </span>
            </div>

            <div class="hero-foot">
              <span>Spent: <strong class="num">${formatKES(data.total_spent_minor, { cents: false })}</strong></span>
              <span>
                Remaining:
                <strong class="num" data-tone="${data.total_remaining_minor < 0 ? "neg" : ""}">
                  ${formatKES(data.total_remaining_minor, { cents: false })}
                </strong>
              </span>
            </div>
          </section>

          ${alertsBanner(data.alerts)}

          <section class="card stack" aria-label="Category limits">
            <div class="card-head">
              <h2 class="card-title">Expense categories</h2>
              <span class="eyebrow">80% &amp; 100% alerts</span>
            </div>

            ${items.length === 0
              ? notice({
                  title: "No expense categories yet",
                  body: "Create an expense category under Categories first, then set its monthly limit here.",
                })
              : html`
                  <ul class="rows">
                    ${items.map((item) => {
                      const meta = statusMeta(item);
                      return html`
                        <li class="row" data-budget-cat-id="${item.category_id}" style="cursor:pointer;">
                          ${categoryTile(item.category_name, "expense")}
                          <div class="row-main" style="flex:1;min-width:0;">
                            <div style="display:flex;justify-content:space-between;gap:var(--s-2);align-items:baseline;">
                              <span class="row-title">${item.category_name}</span>
                              <span class="row-meta num">${meta.badge}</span>
                            </div>
                            <span class="row-meta num">
                              ${formatKES(item.spent_minor, { cents: false })}
                              ${item.limit_minor != null
                                ? ` / ${formatKES(item.limit_minor, { cents: false })}`
                                : " spent"}
                            </span>
                            ${item.limit_minor != null
                              ? html`
                                  <div
                                    class="budget-track"
                                    role="progressbar"
                                    aria-valuenow="${meta.widthPct}"
                                    aria-valuemin="0"
                                    aria-valuemax="100"
                                    style="height:6px;border-radius:999px;background:var(--line);overflow:hidden;margin-top:var(--s-1);"
                                  >
                                    <div
                                      class="${meta.barClass}"
                                      style="width:${meta.widthPct}%;height:100%;background:${item.status === "exceeded"
                                        ? "var(--neg, #dc2626)"
                                        : item.status === "warning"
                                          ? "var(--warn, #d97706)"
                                          : "var(--accent, #16a34a)"};"
                                    ></div>
                                  </div>
                                `
                              : ""}
                          </div>
                          <span class="row-action" aria-hidden="true">${icon("chevron-right")}</span>
                        </li>
                      `;
                    })}
                  </ul>
                `}
          </section>
        </div>
      `,
    );

    outlet.querySelectorAll("[data-budget-cat-id]").forEach((row) => {
      row.addEventListener("click", () => {
        const item = byId.get(String(row.dataset.budgetCatId));
        if (!item) return;
        openBudgetSheet(item, data.month, { onSaved: load });
      });
    });
  };

  await load();
  if (signal.aborted) return;

  const unsubscribe = subscribe((_state, changed) => {
    if (changed.includes("month")) load();
  });

  signal.addEventListener("abort", () => unsubscribe(), { once: true });
}