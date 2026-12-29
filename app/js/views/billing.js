// Billing (#billing, 1.0.54): your plan, when it renews or ends, what Pro gives, changing plan,
// and every payment with a receipt. Paystack's card page sends people back here with
// ?payment=<id> (29 Dec 2026): the page asks the server to check it with Paystack first, so
// the plan shown is already up to date. Nothing here charges anyone.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { featureTable } from "../components/plan-sheet.js";
import { PLAN_LABELS, planSummaryLine, refreshPlan } from "../lib/plan.js";

const kes = (minor) => formatKES(minor, { cents: false });
const day = (iso) => new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
const STATUS = { paid: "Paid", pending: "Not completed", failed: "Failed", refunded: "Refunded" };

function headline(plan) {
  if (plan.status === "trialing") {
    return {
      title: "Pro trial",
      body: `${plan.trial_days_left ?? 0} days left, ending ${day(plan.trial_ends_at)}. Then you're on Free unless you choose a plan. Nothing is charged by itself.`,
    };
  }
  if (plan.status === "active") {
    if (plan.gift) return { title: "Pro, a gift", body: plan.expires_at ? `Until ${day(plan.expires_at)}. Nothing to pay.` : "Forever. Nothing to pay." };
    if (plan.interval === "lifetime") return { title: "Pro · Forever", body: "Paid once. Pro for life." };
    const name = PLAN_LABELS[plan.interval]?.name || "Pro";
    return {
      title: `Pro · ${name}`,
      body: plan.expires_at ? `Paid until ${day(plan.expires_at)}. It doesn't renew by itself: pay again before then to keep Pro.` : "Thank you for supporting SyncHela.",
    };
  }
  return { title: "Free plan", body: "Tracking, budgets, bills and receipts are free. Pro adds reminders, rent, chamas, sharing costs and full history." };
}

function receipt(p, who) {
  const w = window.open("", "_blank", "noopener=no,width=480,height=640");
  if (!w) return;
  const name = PLAN_LABELS[p.plan]?.name || p.plan;
  w.document.write(`<!doctype html><title>SyncHela receipt</title>
    <style>body{font:15px/1.5 system-ui,sans-serif;max-width:420px;margin:32px auto;color:#10261c}
    h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:20px 0}
    td{padding:6px 0;border-bottom:1px solid #e3ece7}td:last-child{text-align:right}.m{color:#5b6f65;font-size:13px}</style>
    <h1>SyncHela</h1><div class="m">SCX Labs · Made in Kenya</div>
    <table><tr><td>Receipt</td><td>${p.id.slice(0, 8).toUpperCase()}</td></tr>
    <tr><td>Date</td><td>${day(p.created_at)}</td></tr><tr><td>For</td><td>${who}</td></tr>
    <tr><td>Plan</td><td>SyncHela Pro · ${name}</td></tr><tr><td>Amount</td><td>${kes(p.amount_minor)}</td></tr>
    <tr><td>Status</td><td>${STATUS[p.status] || p.status}${p.provider === "stub" ? " (test, no money moved)" : ""}</td></tr></table>
    <div class="m">Print or save as PDF from your browser's menu.</div>`);
  w.document.close();
  w.focus();
}

// Back from Paystack's card page: settle the payment before drawing, then tidy the address.
async function checkReturn() {
  const url = new URL(window.location.href);
  const id = url.searchParams.get("payment");
  if (!id) return;
  url.searchParams.delete("payment");
  url.searchParams.delete("reference");
  url.searchParams.delete("trxref");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  try {
    const res = await api.post(`/billing/payments/${encodeURIComponent(id)}/check`, {});
    if (res.status === "paid") {
      await refreshPlan();
      showToast("Welcome to SyncHela Pro.");
    } else if (res.status === "failed") {
      showToast("The card payment didn't go through. You have not been charged.");
    } else {
      showToast("We're still waiting for the card payment. Pro turns on by itself when it's confirmed.");
    }
  } catch {
    // the page below still shows the plan as the server has it
  }
}

export async function render(outlet, { signal }) {
  let plan, payments, me;
  await checkReturn();
  try {
    [plan, { payments }, me] = await Promise.all([
      api.get("/billing/plan", { signal }),
      api.get("/billing/payments", { signal }),
      api.get("/auth/me", { signal }).catch(() => null),
    ]);
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  const h = headline(plan);
  const who = me?.user?.email || me?.email || "you";
  const done = payments.filter((p) => p.status === "paid");
  setHTML(outlet, html`
    <div class="stack stack--gap4">
      <section class="card stack" aria-labelledby="billing-title">
        <span class="eyebrow">Your plan</span>
        <h2 id="billing-title" class="card-title">${h.title}</h2>
        <p class="row-meta">${h.body}</p>
        <button type="button" class="btn btn-primary btn-block" data-open-plan>
          ${plan.status === "active" ? "Change or extend plan" : "See Pro plans"}
        </button>
        <p class="field-hint">Payments by M-Pesa and card are coming soon. Until then no money moves.</p>
      </section>
      <section class="card" aria-labelledby="billing-what">
        <div class="card-head"><h2 id="billing-what" class="card-title">Free and Pro</h2></div>
        ${featureTable()}
      </section>
      <section class="card" aria-labelledby="billing-payments">
        <div class="card-head"><h2 id="billing-payments" class="card-title">Payments</h2>
          ${done.length ? html`<span class="eyebrow">${kes(done.reduce((s, p) => s + p.amount_minor, 0))} in all</span>` : ""}</div>
        ${payments.length
          ? html`<ul class="rows">${payments.map((p) => html`
              <li class="member-row">
                <span class="row-main">
                  <span class="row-title">${PLAN_LABELS[p.plan]?.name || p.plan} · ${kes(p.amount_minor)}</span>
                  <span class="row-meta">${day(p.created_at)} · ${STATUS[p.status] || p.status}${p.provider === "stub" ? " · test" : ""}</span>
                </span>
                ${p.status === "paid" ? html`<button type="button" class="chip-btn" data-receipt="${p.id}">Receipt</button>` : ""}
              </li>`)}</ul>`
          : html`<p class="row-meta">No payments yet.</p>`}
      </section>
    </div>
  `);
  outlet.querySelectorAll("[data-receipt]").forEach((b) => b.addEventListener("click", () => {
    const p = payments.find((x) => x.id === b.dataset.receipt);
    if (p) receipt(p, who);
  }));
  refreshPlan?.();
}
