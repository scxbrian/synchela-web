// The plan sheet: Free vs Pro, the three prices, and a stubbed M-Pesa checkout.
//
// Payments are web-only (no app-store billing) and not live yet: POST /billing/checkout
// records a pending payment. While the server runs the billing stub, a "Confirm test
// payment" step activates Pro with no money moving. When a real provider is wired, this is
// the only file whose checkout step changes.
import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { FEATURE_TABLE, PLAN_LABELS, offerNote, planState, planSummaryLine, priceLabel, refreshPlan } from "../lib/plan.js";
import { showToast } from "./toast.js";

const FALLBACK_PRICES = [
  { plan: "weekly", amount_minor: 8000 },
  { plan: "monthly", amount_minor: 34000 },
  { plan: "yearly", amount_minor: 380000 },
];

export function featureTable() {
  return html`
    <table class="plan-table">
      <thead>
        <tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro</th></tr>
      </thead>
      <tbody>
        ${FEATURE_TABLE.map(
          (row) => html`<tr><th scope="row">${row.label}</th><td>${row.free}</td><td class="plan-table-pro">${row.pro}</td></tr>`,
        )}
      </tbody>
    </table>
  `;
}

export function priceCards(prices, selected, offer = null) {
  return html`
    <div class="plan-prices" data-count="${prices.length}" role="radiogroup" aria-label="Choose a plan">
      ${prices.map((p) => {
        const base = PLAN_LABELS[p.plan] || { name: p.plan, per: "", note: "" };
        const meta = p.plan === "lifetime" && offer ? { ...base, name: offer.label, note: offerNote(offer) } : base;
        return html`
          <button type="button" class="plan-price" role="radio" data-plan="${p.plan}"
            aria-checked="${p.plan === selected ? "true" : "false"}">
            ${p.plan === "yearly" ? html`<span class="plan-price-flag">Best value</span>` : ""}
            ${p.plan === "lifetime" ? html`<span class="plan-price-flag plan-price-flag--offer">Limited</span>` : ""}
            <span class="plan-price-name">${meta.name}</span>
            <strong class="plan-price-amount num">${priceLabel(p)}</strong>
            <span class="plan-price-per">${meta.per}</span>
            <span class="plan-price-note">${meta.note}</span>
          </button>
        `;
      })}
    </div>
  `;
}

export function openPlanSheet({ reason = "" } = {}) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const plan = planState();
  const prices = plan?.prices?.length ? plan.prices : FALLBACK_PRICES;
  let selected = "yearly";
  let stage = "choose"; // choose → pay → done
  let payment = null;
  let stubActive = false;

  function draw() {
    if (stage === "done") {
      setHTML(sheet, html`
        <div class="sheet-body plan-sheet">
          <div class="plan-done">
            <span class="done-check" aria-hidden="true">✓</span>
            <h2 class="sheet-title">You're on SyncHela Pro</h2>
            <p class="row-meta">${planSummaryLine(planState())}</p>
            <button type="button" class="btn btn-primary btn-block" data-close>Continue</button>
          </div>
        </div>
      `);
      sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
      return;
    }

    if (!prices.some((p) => p.plan === selected)) selected = "yearly";
    const meta = selected === "lifetime" && plan?.offer ? { ...PLAN_LABELS.lifetime, name: plan.offer.label } : PLAN_LABELS[selected];
    const price = prices.find((p) => p.plan === selected);
    setHTML(sheet, html`
      <div class="sheet-body plan-sheet">
        <div class="sheet-head">
          <div>
            <span class="pro-badge">PRO</span>
            <h2 class="sheet-title">Unlock everything SyncHela does</h2>
          </div>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        ${reason ? html`<p class="plan-reason">${reason}</p>` : ""}
        ${plan ? html`<p class="row-meta">You're on: <strong>${planSummaryLine(plan)}</strong></p>` : ""}

        ${stage === "choose"
          ? html`
              ${priceCards(prices, selected, plan?.offer)}
              <details class="plan-compare">
                <summary>Compare Free and Pro</summary>
                ${featureTable()}
              </details>
              <form id="plan-pay-form" class="stack">
                <label class="field">
                  <span>M-Pesa number</span>
                  <input class="input" name="phone" type="tel" inputmode="tel" autocomplete="tel"
                    placeholder="07XX XXX XXX" pattern="^(\\+?254|0)\\d{9}$" />
                  <span class="field-hint">You'll get a prompt on this phone. No card needed.</span>
                </label>
                <p id="plan-err" class="form-error" role="alert" hidden></p>
                <button type="submit" class="btn btn-primary btn-block">
                  Get ${meta.name} · ${price ? priceLabel(price) : ""}
                </button>
              </form>
              <p class="plan-fine">Pay on the web with M-Pesa. Cancel anytime: Weekly and Yearly simply stop when they run out. Your data stays yours on every plan.</p>
            `
          : html`
              <div class="plan-pending stack">
                <p><strong>${meta.name} · ${price ? priceLabel(price) : ""}</strong></p>
                ${stubActive
                  ? html`
                      <p class="notice-body">Test mode: payments aren't connected yet, so no money moves. Confirm to activate Pro on this test account.</p>
                      <button type="button" id="plan-confirm-btn" class="btn btn-primary btn-block">Confirm test payment</button>
                    `
                  : html`
                      <p class="notice-body">M-Pesa payments are being connected. You have not been charged. We'll let you know as soon as you can upgrade.</p>
                    `}
                <p id="plan-err" class="form-error" role="alert" hidden></p>
                <button type="button" id="plan-back-btn" class="btn btn-soft btn-block">Back</button>
              </div>
            `}
      </div>
    `);

    sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
    sheet.querySelectorAll(".plan-price").forEach((btn) =>
      btn.addEventListener("click", () => {
        selected = btn.dataset.plan;
        draw();
      }),
    );
    const err = sheet.querySelector("#plan-err");
    const fail = (e) => {
      if (!err) return;
      err.textContent = e?.message || "Something went wrong. Please try again.";
      err.hidden = false;
    };

    sheet.querySelector("#plan-pay-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type='submit']");
      const raw = e.target.phone.value.replace(/\s+/g, "");
      btn.disabled = true;
      try {
        const res = await api.post("/billing/checkout", { plan: selected, ...(raw ? { phone: raw } : {}) });
        payment = res.payment;
        stubActive = Boolean(res.stub);
        stage = "pay";
        draw();
      } catch (ex) {
        fail(ex);
        btn.disabled = false;
      }
    });

    sheet.querySelector("#plan-confirm-btn")?.addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        await api.post(`/billing/payments/${encodeURIComponent(payment.id)}/confirm`, {});
        await refreshPlan();
        stage = "done";
        showToast("Welcome to SyncHela Pro.");
        window.dispatchEvent(new HashChangeEvent("hashchange")); // redraw the current screen unlocked
        draw();
      } catch (ex) {
        fail(ex);
        e.target.disabled = false;
      }
    });

    sheet.querySelector("#plan-back-btn")?.addEventListener("click", () => {
      stage = "choose";
      draw();
    });
  }

  draw();
  if (!sheet.open) sheet.showModal();
}
