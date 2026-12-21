// Plan → Budgets → Build my budget (the phone's builder): a cap for each category from a usual
// month of the last 3, 6 or 12, rounded up; one-off big months don't set it. Nothing changes
// until "Set N budgets".
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { openPlanSheet } from "../components/plan-sheet.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1] || ym;
const plain = (minor) => formatKES(minor, { cents: false }).replace(/^KES\s*/, "");

const kes = (minor) => formatKES(minor, { cents: false });

/** The categories to review: "spend" is the usual month, "earn" the plan from what comes in. */
export function builderRows(d, source) {
  const plan = d.from_income;
  if (source === "earn" && plan) {
    const now = new Map(d.categories.map((c) => [c.category_id, c.current_limit_minor]));
    return plan.categories.map((c) => ({
      ...c,
      current_limit_minor: now.get(c.category_id) ?? null,
      note: {
        need: `A need, so it keeps its usual month (${kes(c.typical_minor)})`,
        cut: `Trimmed from a usual ${kes(c.typical_minor)} to fit what you earn`,
        start: "A common starting share of income",
      }[c.why] || `Your usual month (${kes(c.typical_minor)}) fits`,
    }));
  }
  return d.categories.map((c) => ({
    ...c,
    note: c.basis === "receipts"
      ? "From your receipts: a usual month of what you buy"
      : d.months.map((m) => `${monthName(m)} ${plain(c.months[m] || 0)}`).join(" · "),
  }));
}

/** How the plan from income was made, and what it leaves to save. */
export function incomePlanText(p) {
  const target = kes(p.save_target_minor);
  if (p.short_minor > 0) return `Your needs alone come to ${kes(p.short_minor)} more than you earn, even with the rest trimmed. Look at the biggest ones first.`;
  if (p.basis === "start") return `A common way to share out what you earn, with a fifth (${target}) kept to save. Change any amount to match your life.`;
  if (p.basis === "fits") return `Your usual month fits what you earn, with at least a fifth (${target}) left to save.`;
  if (p.save_minor >= p.save_target_minor) return `Needs keep their usual month and the rest is trimmed, so a fifth (${target}) is left to save.`;
  return `Needs keep their usual month and the rest is trimmed. That leaves ${kes(p.save_minor)} to save, less than a fifth (${target}).`;
}

export async function render(outlet, { signal }) {
  let lookback = 3;
  let source = "spend";
  let data = null;
  const kept = new Map();
  const amounts = new Map();

  const rows = () => (data ? builderRows(data, source) : []);
  const fill = () => {
    kept.clear(); amounts.clear();
    for (const c of rows()) { kept.set(c.category_id, true); amounts.set(c.category_id, plain(c.suggested_minor)); }
  };
  const chosen = () => rows()
    .filter((c) => kept.get(c.category_id))
    .map((c) => [c.category_id, parseKES(amounts.get(c.category_id) || "") || 0])
    .filter(([, v]) => v > 0);

  const summary = () => {
    const total = chosen().reduce((a, [, v]) => a + v, 0);
    const d = data;
    let incomeLine = "";
    if (d.income_minor > 0) {
      const left = d.income_minor - total - (d.uncategorised_minor || 0);
      incomeLine = html`<p class="row-meta" data-tone="${left < 0 ? "neg" : ""}">
        ${d.income_basis === "pay" ? "Net pay" : "Usual income"} ${formatKES(d.income_minor, { cents: false })} ·
        ${left >= 0 ? `${formatKES(left, { cents: false })} left to save or spare` : `${formatKES(-left, { cents: false })} more than comes in`}
      </p>${left < 0 ? html`<p class="field-hint">Trim the biggest ones below until it fits.</p>` : ""}`;
    }
    const span = d.months.length <= 3 ? d.months.map(monthName).join(", ") : `${monthName(d.months[0])} to ${monthName(d.months[d.months.length - 1])}`;
    return html`
      <span class="eyebrow">Your budget, a month</span>
      <strong class="tax-total num">${formatKES(total, { cents: false })}</strong>
      ${incomeLine}
      <p class="field-hint">${source === "earn" ? incomePlanText(d.from_income) : ""}</p>
      <p class="field-hint" ${source === "earn" ? "hidden" : ""}>Each is your typical month from ${span}, rounded up. A month with a one-off big spend doesn't set it.${
        d.bills_monthly_minor > 0 ? ` Your tracked bills (${formatKES(d.bills_monthly_minor, { cents: false })} a month) are already in their categories.` : ""}</p>
    `;
  };

  const drawTotals = () => {
    const box = outlet.querySelector("#bb-summary");
    if (box) setHTML(box, summary());
    const n = chosen().length;
    const btn = outlet.querySelector("#bb-set");
    if (btn) { btn.textContent = `Set ${n} budget${n === 1 ? "" : "s"}`; btn.disabled = n === 0; }
  };

  const row = (c) => {
    const on = kept.get(c.category_id);
    return html`
      <section class="card bb-row" data-cat="${c.category_id}">
        <div class="bb-row-top">
          <div class="row-main">
            <span class="row-title" ${on ? "" : html`data-tone="muted"`}>${c.category_name}</span>
            <span class="row-meta">${c.note}</span>
            ${c.current_limit_minor != null ? html`<span class="field-hint">Budget now: ${formatKES(c.current_limit_minor, { cents: false })}</span>` : ""}
          </div>
          <input type="checkbox" class="hub-switch" data-keep="${c.category_id}" ${on ? "checked" : ""} aria-label="Budget ${c.category_name}">
        </div>
        <label class="bb-amount" ${on ? "" : "hidden"}>
          <span>KES</span>
          <input class="input num" inputmode="numeric" data-amount="${c.category_id}" value="${amounts.get(c.category_id) || ""}" aria-label="${c.category_name} budget">
        </label>
      </section>
    `;
  };

  const draw = () => {
    const d = data;
    setHTML(outlet, html`
      <div class="stack stack--gap4">
        <a class="card-link" href="#budgets">‹ Budgets</a>
        <div>
          <span class="eyebrow">Look back over</span>
          <div class="chips" role="group" aria-label="Look back over">
            ${[3, 6, 12].map((m) => html`<button type="button" class="chip-btn" data-lookback="${m}" aria-pressed="${m === lookback}">${m} months</button>`)}
          </div>
        </div>
        ${d.from_income && d.categories.length
          ? html`<div>
              <span class="eyebrow">Plan it from</span>
              <div class="chips" role="group" aria-label="Plan it from">
                <button type="button" class="chip-btn" data-source="spend" aria-pressed="${source === "spend"}">What I spend</button>
                <button type="button" class="chip-btn" data-source="earn" aria-pressed="${source === "earn"}">What I earn</button>
              </div>
            </div>`
          : ""}
        ${!rows().length
          ? notice({ title: "Not enough to go on yet", body: "The builder needs a month or two of spending. Turn on M-Pesa messages in the phone app or import a statement, and come back. Or set your salary in Pay, and it can plan from what you earn." })
          : html`
            <section class="card" id="bb-summary"></section>
            ${d.uncategorised_minor > 0 ? notice({ title: "Some spending has no category", body: `About ${formatKES(d.uncategorised_minor, { cents: false })} a month isn't in a category yet, so no budget covers it (it's counted in what's left). Sort it in Ledger → Categories and build again for a fuller budget.` }) : ""}
            ${d.budget_limit != null ? html`<section class="notice" data-tone="info"><p class="notice-body">Free sets ${d.budget_limit} budgets (${d.budgets_used} used). The biggest ones you keep are set first. Pro sets them all.</p>
              <button type="button" class="btn btn-soft" data-see-plans>What's in Pro</button></section>` : ""}
            ${rows().map(row)}
            <label class="row"><input type="checkbox" id="bb-main">
              <span class="row-main"><span class="row-title">Make this my main budget</span>
              <span class="row-meta">Off: your main budget stays as it is.</span></span></label>
            <button type="button" id="bb-set" class="btn btn-primary btn-block"></button>
            <p class="field-hint">Nothing changes until you tap Set. You can change any budget later in Budgets.</p>
          `}
      </div>
    `);
    drawTotals();
  };

  const load = async () => {
    setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
    try {
      data = await api.get("/budgets/suggestions", { query: { months: lookback }, signal });
    } catch (error) {
      if (isAbort(error)) return;
      setHTML(outlet, errorNotice(error));
      return;
    }
    if (!data.from_income) source = "spend";
    else if (!data.categories.length) source = "earn";
    fill();
    draw();
  };

  outlet.addEventListener("click", async (e) => {
    const lb = e.target.closest("[data-lookback]");
    if (lb) { lookback = Number(lb.dataset.lookback); load(); return; }
    const src = e.target.closest("[data-source]");
    if (src) { source = src.dataset.source; fill(); draw(); return; }
    if (e.target.closest("[data-see-plans]")) { openPlanSheet({ reason: "Budgets" }); return; }
    const set = e.target.closest("#bb-set");
    if (set) {
      set.disabled = true; set.textContent = "Setting…";
      try {
        const total = chosen().reduce((a, [, v]) => a + v, 0);
        const setMain = outlet.querySelector("#bb-main")?.checked && total > 0;
        const res = await api.post("/budgets/apply", {
          budgets: chosen().map(([category_id, limit_minor]) => ({ category_id, limit_minor })),
          ...(setMain ? { set_main_minor: total } : {}),
        });
        const a = res.applied?.length || 0, p = res.needs_pro?.length || 0;
        showToast(`${a} budget${a === 1 ? "" : "s"} set.${p ? ` ${p} more need Pro.` : ""}`);
        location.hash = "#budgets";
      } catch (err) {
        showToast(err?.message || "Couldn't set them.");
        drawTotals();
      }
    }
  }, { signal });
  outlet.addEventListener("change", (e) => {
    const k = e.target.closest("[data-keep]");
    if (!k) return;
    kept.set(k.dataset.keep, k.checked);
    const card = k.closest(".bb-row");
    card.querySelector(".bb-amount").hidden = !k.checked;
    card.querySelector(".row-title").toggleAttribute("data-tone", !k.checked);
    drawTotals();
  }, { signal });
  outlet.addEventListener("input", (e) => {
    const a = e.target.closest("[data-amount]");
    if (!a) return;
    a.value = a.value.replace(/[^\d,]/g, "").slice(0, 10);
    amounts.set(a.dataset.amount, a.value);
    drawTotals();
  }, { signal });

  await load();
}
