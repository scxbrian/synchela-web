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
      barColor: "var(--neg, #dc2626)",
      widthPct: 100,
    };
  }
  if (item.status === "warning") {
    return {
      badge: `${item.pct_used}% · 80% Alert`,
      barColor: "var(--warn, #d97706)",
      widthPct: Math.min(100, Math.max(0, Number(item.pct_used || 0))),
    };
  }
  if (item.status === "ok") {
    return {
      badge: `${item.pct_used}% used`,
      barColor: "var(--accent, #16a34a)",
      widthPct: Math.min(100, Math.max(0, Number(item.pct_used || 0))),
    };
  }
  return {
    badge: "No limit",
    barColor: "var(--accent, #16a34a)",
    widthPct: 0,
  };
}

function openPayrollSheet(payroll, { onSaved } = {}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  const toMajorStr = (minor) => (minor && Number(minor) > 0 ? (Number(minor) / 100).toFixed(0) : "");

  setHTML(
    sheet,
    html`
      <div class="sheet-body stack">
        <div class="sheet-head">
          <h2 class="sheet-title">Monthly Salary &amp; Deductions</h2>
          <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
        </div>
        <p class="eyebrow">
          Calculates Kenya 2026 statutory deductions (NSSF Phase 4, SHIF 2.75%, Housing Levy 1.5%, and PAYE after reliefs) plus optional check-offs.
        </p>

        <form id="payroll-form" class="stack" novalidate>
          <label class="field">
            <span>Gross monthly pay (KES)</span>
            <input
              class="input"
              name="gross_kes"
              type="number"
              step="1"
              min="0"
              inputmode="numeric"
              placeholder="e.g. 200000"
              value="${toMajorStr(payroll?.gross_minor)}"
              required
            >
          </label>

          <div class="payroll-form-grid">
            <label class="field">
              <span>SACCO contribution (KES)</span>
              <input
                class="input"
                name="sacco_kes"
                type="number"
                step="1"
                min="0"
                inputmode="numeric"
                placeholder="0"
                value="${toMajorStr(payroll?.sacco_minor)}"
              >
            </label>
            <label class="field">
              <span>Loan / HELB check-off (KES)</span>
              <input
                class="input"
                name="loan_kes"
                type="number"
                step="1"
                min="0"
                inputmode="numeric"
                placeholder="0"
                value="${toMajorStr(payroll?.loan_minor)}"
              >
            </label>
          </div>

          <div class="payroll-form-grid">
            <label class="field">
              <span>Other deductions (KES)</span>
              <input
                class="input"
                name="other_kes"
                type="number"
                step="1"
                min="0"
                inputmode="numeric"
                placeholder="0"
                value="${toMajorStr(payroll?.other_deductions_minor)}"
              >
            </label>
            <label class="field">
              <span>Working days / month</span>
              <input
                class="input"
                name="working_days"
                type="number"
                step="1"
                min="1"
                max="31"
                inputmode="numeric"
                value="${payroll?.working_days_per_month || 22}"
              >
            </label>
          </div>

          <p id="payroll-err" class="form-error" role="alert" hidden></p>

          <button type="submit" id="payroll-save-btn" class="btn btn-primary btn-block">
            Save payslip profile
          </button>

          ${payroll?.has_payroll
            ? html`
                <button type="button" id="payroll-clear-btn" class="btn btn-soft btn-block">
                  Clear salary profile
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

  const form = sheet.querySelector("#payroll-form");
  const errEl = sheet.querySelector("#payroll-err");
  const saveBtn = sheet.querySelector("#payroll-save-btn");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawGross = (form.elements.gross_kes.value || "").trim();
    const grossMinor = rawGross ? toMinor(rawGross) : 0;
    if (grossMinor === null || grossMinor < 0) {
      errEl.textContent = "Enter a valid gross salary in KES.";
      errEl.hidden = false;
      return;
    }

    const saccoMinor = Math.max(0, toMinor(form.elements.sacco_kes.value || "0") || 0);
    const loanMinor = Math.max(0, toMinor(form.elements.loan_kes.value || "0") || 0);
    const otherMinor = Math.max(0, toMinor(form.elements.other_kes.value || "0") || 0);
    const workingDays = Math.min(31, Math.max(1, parseInt(form.elements.working_days.value || "22", 10) || 22));

    errEl.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Calculating…";

    try {
      await api.put("/budgets/payroll", {
        gross_minor: grossMinor,
        sacco_minor: saccoMinor,
        loan_minor: loanMinor,
        other_deductions_minor: otherMinor,
        working_days_per_month: workingDays,
        hours_per_day: payroll?.hours_per_day || 8.0,
      });
      close();
      showToast("Payslip & deductions updated.");
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      errEl.textContent = err?.message || "Could not save payslip.";
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save payslip profile";
    }
  });

  sheet.querySelector("#payroll-clear-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = "Clearing…";
    try {
      await api.delete("/budgets/payroll");
      close();
      showToast("Salary profile cleared.");
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      errEl.textContent = err?.message || "Could not clear salary profile.";
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Clear salary profile";
    }
  });
}

function payrollSection(payroll, totalBudgetMinor) {
  const hasPayroll = Boolean(payroll?.has_payroll && Number(payroll.gross_minor) > 0);

  if (!hasPayroll) {
    return html`
      <section class="card stack" aria-label="Payslip and deductions">
        <div class="cat-section-head">
          <div class="cat-section-title-wrap">
            <h2 class="card-title">Net Pay &amp; Deductions</h2>
            <span class="eyebrow">Kenya 2026 PAYE · NSSF · SHIF · Housing Levy</span>
          </div>
          <button type="button" id="edit-payroll-btn" class="chip-btn cat-add-btn">
            + Set Salary
          </button>
        </div>
        <p class="eyebrow">
          Add your monthly gross salary to calculate statutory deductions, net take-home pay, effective daily/hourly net rates, and budget coverage.
        </p>
      </section>
    `;
  }

  const netMinor = Number(payroll.net_pay_minor || 0);
  const grossMinor = Number(payroll.gross_minor || 0);
  const totalDedMinor = Number(payroll.total_deductions_minor || 0);
  const statutoryMinor = Number(payroll.statutory_deductions_minor || 0);
  const voluntaryMinor = Number(payroll.voluntary_deductions_minor || 0);
  const unallocatedMinor = netMinor - Number(totalBudgetMinor || 0);
  const allocPct = netMinor > 0 ? Math.min(100, Math.round((Number(totalBudgetMinor || 0) / netMinor) * 100)) : 0;

  return html`
    <section class="card stack" aria-label="Payslip and deductions">
      <div class="cat-section-head">
        <div class="cat-section-title-wrap">
          <h2 class="card-title">Net Pay &amp; Deductions</h2>
          <span class="eyebrow">
            Gross ${formatKES(grossMinor, { cents: false })} · ${payroll.effective_tax_rate_pct}% deducted
          </span>
        </div>
        <button type="button" id="edit-payroll-btn" class="chip-btn">
          Edit
        </button>
      </div>

      <div class="payslip-summary-row">
        <div class="payslip-metric">
          <span class="payslip-metric-label">Net take-home</span>
          <strong class="payslip-metric-val num" data-tone="pos">${formatKES(netMinor, { cents: false })}</strong>
          <span class="eyebrow num">
            ${formatKES(payroll.daily_net_minor, { cents: false })}/day · ${formatKES(payroll.hourly_net_minor, { cents: false })}/hr
          </span>
        </div>
        <div class="payslip-metric">
          <span class="payslip-metric-label">Total deductions</span>
          <strong class="payslip-metric-val num" data-tone="neg">-${formatKES(totalDedMinor, { cents: false })}</strong>
          <span class="eyebrow num">
            Statutory ${formatKES(statutoryMinor, { cents: false })}${voluntaryMinor > 0 ? ` · Check-offs ${formatKES(voluntaryMinor, { cents: false })}` : ""}
          </span>
        </div>
      </div>

      <div class="payslip-breakdown">
        <div class="payslip-item">
          <span>PAYE (Net of KES 2,400 + SHIF relief)</span>
          <strong class="num">${formatKES(payroll.paye_minor)}</strong>
        </div>
        <div class="payslip-item">
          <span>SHIF (2.75%)</span>
          <strong class="num">${formatKES(payroll.shif_minor)}</strong>
        </div>
        <div class="payslip-item">
          <span>NSSF (Tier I &amp; II · 6%)</span>
          <strong class="num">${formatKES(payroll.nssf_minor)}</strong>
        </div>
        <div class="payslip-item">
          <span>Housing Levy (1.5%)</span>
          <strong class="num">${formatKES(payroll.housing_levy_minor)}</strong>
        </div>
        ${voluntaryMinor > 0
          ? html`
              <div class="payslip-item">
                <span>SACCO / Loans / Other check-offs</span>
                <strong class="num">${formatKES(voluntaryMinor)}</strong>
              </div>
            `
          : ""}
      </div>

      <div class="payslip-coverage">
        <div class="insight-bar-top">
          <span class="eyebrow">
            Allocated to budgets: <strong class="num">${formatKES(totalBudgetMinor, { cents: false })}</strong> (${allocPct}% of net)
          </span>
          <span class="eyebrow num" data-tone="${unallocatedMinor < 0 ? "neg" : "pos"}">
            ${unallocatedMinor >= 0
              ? `${formatKES(unallocatedMinor, { cents: false })} unallocated`
              : `${formatKES(Math.abs(unallocatedMinor), { cents: false })} over net pay`}
          </span>
        </div>
        <progress class="insight-progress" max="100" value="${allocPct}"></progress>
      </div>
    </section>
  `;
}

function openCreateExpenseCategorySheet({ onCreated } = {}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="sheet-body stack">
        <div class="sheet-head">
          <h2 class="sheet-title">New expense category</h2>
          <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
        </div>
        <form id="create-exp-cat-form" class="stack" novalidate>
          <label class="field">
            <span>Category name</span>
            <input
              class="input"
              name="name"
              type="text"
              maxlength="40"
              placeholder="e.g. Groceries, Matatu & Fuel, Utilities"
              required
            >
          </label>
          <label class="field">
            <span>Monthly budget (KES, optional)</span>
            <input
              class="input"
              name="limit_kes"
              type="number"
              step="1"
              min="1"
              inputmode="numeric"
              placeholder="e.g. 10000"
            >
          </label>
          <p id="create-exp-cat-err" class="form-error" role="alert" hidden></p>
          <button type="submit" id="create-exp-cat-submit" class="btn btn-primary btn-block">
            Create category
          </button>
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

  const form = sheet.querySelector("#create-exp-cat-form");
  const errEl = sheet.querySelector("#create-exp-cat-err");
  const submitBtn = sheet.querySelector("#create-exp-cat-submit");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = (form.elements.name.value || "").trim();
    const rawLimit = (form.elements.limit_kes.value || "").trim();
    const limitMinor = rawLimit ? toMinor(rawLimit) : 0;

    if (!name) {
      errEl.textContent = "Enter a category name.";
      errEl.hidden = false;
      return;
    }
    if (rawLimit && (!limitMinor || limitMinor <= 0)) {
      errEl.textContent = "Enter a valid monthly budget greater than KES 0.";
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Creating…";

    try {
      const created = await api.post("/accounts", { name, kind: "expense" });
      const newId = created?.id || created?.account?.id;
      if (newId && limitMinor > 0) {
        await api.put(`/budgets/${encodeURIComponent(newId)}`, { limit_minor: limitMinor });
      }
      close();
      showToast(`Created "${name}".`);
      if (typeof onCreated === "function") onCreated();
    } catch (err) {
      errEl.textContent = err?.message || "Could not create expense category.";
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Create category";
    }
  });

  sheet.querySelector("input[name='name']")?.focus();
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

    const items = (data.budgets || []).slice(0, 6); // 2 columns x 3 rows max (6 tiles)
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

          ${payrollSection(data.payroll, data.total_budget_minor)}

          ${alertsBanner(data.alerts)}

          <section class="card stack" aria-label="Category limits">
            <div class="cat-section-head">
              <div class="cat-section-title-wrap">
                <h2 class="card-title">Expense categories</h2>
                <span class="eyebrow">80% &amp; 100% alerts</span>
              </div>
              <button
                type="button"
                id="budget-add-cat-btn"
                class="chip-btn cat-add-btn"
                aria-label="Add expense category"
              >
                + Add
              </button>
            </div>

            ${items.length === 0
              ? notice({
                  title: "No expense categories yet",
                  body: "Tap + Add to create an expense category and set its monthly limit.",
                })
              : html`
                  <div class="cat-grid-2x3">
                    ${items.map((item) => {
                      const meta = statusMeta(item);
                      return html`
                        <button
                          type="button"
                          class="cat-tile cat-tile--budget"
                          data-budget-cat-id="${item.category_id}"
                          title="${item.category_name}"
                        >
                          <div class="cat-tile-top">
                            ${categoryTile(item.category_name, "expense")}
                            <span class="cat-tile-body">
                              <span class="cat-tile-name">${item.category_name}</span>
                              <span class="cat-tile-meta num">
                                ${formatKES(item.spent_minor, { cents: false })}${item.limit_minor != null ? ` / ${formatKES(item.limit_minor, { cents: false })}` : ""}
                              </span>
                            </span>
                            <span class="cat-tile-chevron" aria-hidden="true">${icon("chevron-right")}</span>
                          </div>
                          ${item.limit_minor != null
                            ? html`
                                <div class="budget-tile-meter">
                                  <div
                                    class="budget-tile-bar"
                                    data-width-pct="${meta.widthPct}"
                                    data-bar-color="${meta.barColor}"
                                  ></div>
                                </div>
                                <span class="budget-tile-status">${meta.badge}</span>
                              `
                            : html`<span class="budget-tile-status">No limit</span>`}
                        </button>
                      `;
                    })}
                  </div>
                `}
          </section>
        </div>
      `,
    );

    outlet.querySelectorAll(".budget-tile-bar[data-width-pct]").forEach((bar) => {
      bar.style.width = `${bar.dataset.widthPct}%`;
      if (bar.dataset.barColor) bar.style.background = bar.dataset.barColor;
    });

    outlet.querySelector("#edit-payroll-btn")?.addEventListener("click", () => {
      openPayrollSheet(data.payroll, { onSaved: load });
    });

    outlet.querySelector("#budget-add-cat-btn")?.addEventListener("click", () => {
      openCreateExpenseCategorySheet({ onCreated: load });
    });

    outlet.querySelectorAll("[data-budget-cat-id]").forEach((tile) => {
      tile.addEventListener("click", () => {
        const item = byId.get(String(tile.dataset.budgetCatId));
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
