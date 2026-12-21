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
export const FEATURE_TABLE = [
  { label: "Manual entries, all wallets, Home & Ledger", free: "✓", pro: "✓" },
  { label: "SMS auto-capture (M-Pesa, banks, MMFs)", free: "✓", pro: "✓" },
  { label: "Statement imports", free: "3 / month", pro: "Unlimited" },
  { label: "Auto-categorisation rules", free: "10", pro: "Unlimited" },
  { label: "Budgets", free: "3 categories", pro: "Unlimited + alerts" },
  { label: "Budget builder", free: "Sees all, sets 3", pro: "Sets all" },
  { label: "Bills & reminders", free: "3 bills", pro: "Unlimited" },
  { label: "Fuliza & loan fees", free: "This month", pro: "Whole year" },
  { label: "Savings goals", free: "2 goals", pro: "Unlimited" },
  { label: "Savings challenges with friends", free: "—", pro: "✓" },
  { label: "Insights & health scores", free: "This month", pro: "Any period" },
  { label: "Salary & PAYE calculator", free: "—", pro: "✓" },
  { label: "Balance reconciliation", free: "—", pro: "✓" },
  { label: "Receipt scanning, items and shops", free: "✓", pro: "✓" },
  { label: "Item price history, per kg, cheapest shop", free: "Last price", pro: "✓" },
  { label: "Export & backup (your data)", free: "✓", pro: "✓" },
  { label: "Coming: safe-to-spend, fee-leak alerts, MMF yield, chama splits", free: "—", pro: "✓" },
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
