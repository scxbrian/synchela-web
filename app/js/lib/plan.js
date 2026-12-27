// The signed-in person's plan, from GET /billing/plan, kept in the shared state as `plan`.
// Views read it with isPro()/planState(); the API is still what enforces every limit.
import { api } from "../api/client.js";
import { getState, setState } from "../state.js";
import { formatKES } from "./money.js";

export const PLAN_LABELS = {
  weekly: { name: "Weekly", per: "/ week", note: "Pay as you go" },
  monthly: { name: "Monthly", per: "/ month", note: "A little less than weekly" },
  yearly: { name: "Yearly", per: "/ year", note: "Best deal · about KES 317/mo" },
  lifetime: { name: "Forever", per: "once", note: "Pay once, Pro for life" },
};

// The Forever card's wording comes from the running offer (label, spots, end date). Forever
// is only in `plan.prices` while an offer is live and has spots left.
export function offerNote(offer) {
  if (!offer) return "";
  const parts = [`${offer.spots_left} of ${offer.spots_total} spots left`];
  if (offer.ends_at) {
    const end = new Date(offer.ends_at);
    end.setMinutes(end.getMinutes() - 1); // ends at 00:00 → show the last full day
    parts.push(`ends ${end.toLocaleDateString("en-KE", { day: "numeric", month: "short" })}`);
  }
  return parts.join(" · ");
}

export function pricesLine(plan) {
  const prices = plan?.prices || [];
  const name = (p) => (p.plan === "lifetime" ? plan?.offer?.label || "Forever" : PLAN_LABELS[p.plan]?.name || p.plan);
  return prices.map((p) => `${name(p)} ${priceLabel(p)}`).join(" · ");
}

// The Free / Pro split, shown on the plan sheet and in onboarding. Mirrors the API's gates
// (app/services/plans.py) and the table in docs/api-contract.md.
// 27 Dec 2026: the split as the server enforces it.
export const FEATURE_TABLE = [
  { label: "SMS capture (M-Pesa, banks, MMFs) and statements", free: "Unlimited", pro: "Unlimited" },
  { label: "Wallets, Home, Ledger, categories and rules", free: "✓", pro: "✓" },
  { label: "Bills and subscriptions", free: "Tracked", pro: "+ reminder the day before" },
  { label: "Salary", free: "Tracking, last 3 paydays", pro: "Every payday, older salaries, growth graph" },
  { label: "Net pay calculator (PAYE, SHIF, NSSF, Levy)", free: "✓", pro: "✓" },
  { label: "Budgets", free: "3 + over-budget alert", pro: "Unlimited + 80% warning" },
  { label: "Savings goals", free: "2", pro: "Unlimited" },
  { label: "Chama and rent tracking", free: "One", pro: "All of them" },
  { label: "Savings challenges", free: "Join one at a time", pro: "Start your own, join any" },
  { label: "Insights", free: "This month and last", pro: "Any period" },
  { label: "Net worth history", free: "3 months", pro: "Full history" },
  { label: "Monthly recap", free: "Last month", pro: "Every month" },
  { label: "Loans and Fuliza", free: "Tracked", pro: "Real yearly rate, fees this year" },
  { label: "Tax", free: "This year's total", pro: "Line by line, earlier years, export" },
  { label: "Receipts", free: "Scanning, last price", pro: "Price history, per kg, cheapest shop" },
  { label: "Balance reconciliation", free: "—", pro: "✓" },
  { label: "Export and backup of your data", free: "✓", pro: "✓" },
];

export function planState() {
  return getState().plan || null;
}

export function isPro() {
  return planState()?.plan === "pro";
}

export async function refreshPlan() {
  if (!getState().user) return null;
  try {
    const plan = await api.get("/billing/plan");
    setState({ plan });
    return plan;
  } catch {
    return planState();
  }
}

export function priceLabel(price) {
  return formatKES(price.amount_minor, { cents: false });
}

// One line for badges and the account screen.
export function planSummaryLine(plan) {
  if (!plan) return "";
  if (plan.status === "trialing") {
    const d = plan.trial_days_left ?? 0;
    return `Pro trial · ${d} day${d === 1 ? "" : "s"} left`;
  }
  if (plan.status === "active") {
    if (plan.interval === "lifetime") return "Pro · Forever";
    const until = plan.expires_at ? new Date(plan.expires_at).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }) : "";
    const name = plan.interval === "gift" ? "Gift" : PLAN_LABELS[plan.interval]?.name || "";
    return `Pro · ${name}${until ? ` · until ${until}` : ""}`;
  }
  return "Free plan";
}
