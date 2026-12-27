import { errorNotice } from "./components/notice.js";
import { mountMonthNav } from "./components/month-nav.js";
import { setHTML } from "./lib/dom.js";
import { getState, subscribe } from "./state.js";
import { skeletonScreen } from "./components/skeleton.js";
import { noteRoute } from "./lib/home-layout.js";

export const routes = {
  login:      { title: "Sign in",     public: true,  load: () => import("./views/login.js") },
  onboarding: { title: "Welcome",     bare: true,    load: () => import("./views/onboarding.js") },
  overview:   { title: "Home",        months: true,  load: () => import("./views/overview.js") },
  ledger:     { title: "Ledger",      months: true,  load: () => import("./views/ledger.js") },
  tx:         { title: "Transaction", bare: true,    load: () => import("./views/transaction-detail.js") },
  import:     { title: "Import",                     load: () => import("./views/import.js") },
  scan:       { title: "Import",                     load: () => import("./views/import.js") },
  insights:   { title: "Spending breakdown", months: true, load: () => import("./views/insights.js") },
  wealth:     { title: "Wealth",                     load: () => import("./views/wealth.js") },
  scores:     { title: "Insights",    months: true,  load: () => import("./views/insights.js") },
  categories: { title: "Categories",                 load: () => import("./views/categories.js") },
  category:   { title: "Category",    bare: true,    load: () => import("./views/category-detail.js") },
  account:    { title: "You",                        load: () => import("./views/account.js") },
  // Settings now lives in You; old links and bookmarks land there.
  settings:   { title: "You",                        load: () => import("./views/account.js") },
  wallets:    { title: "Accounts",                   load: () => import("./views/wallets.js") },
  // One account's own page (#account is You).
  wallet:     { title: "Account",     bare: true,    load: () => import("./views/account-page.js") },
  loan:       { title: "Loan",        bare: true,    load: () => import("./views/loan-page.js") },
  figure:     { title: "Figure",      bare: true,    load: () => import("./views/figure.js") },
  bill:       { title: "Bill",        bare: true,    load: () => import("./views/bill.js") },
  chama:      { title: "Chama",       bare: true,    load: () => import("./views/chama.js") },
  phones:     { title: "Phones and numbers",         load: () => import("./views/phones.js") },
  pulse:      { title: "Hela Pulse",  bare: true,    load: () => import("./views/wrapped.js") },
  rewind:     { title: "Hela Rewind", bare: true,    load: () => import("./views/wrapped.js") },
  bills:      { title: "Bills & subs",               load: () => import("./views/bills.js") },
  loans:      { title: "Loans",                      load: () => import("./views/bills.js") },
  fuel:       { title: "Fuel and tolls",             load: () => import("./views/fuel.js") },
  pay:        { title: "Pay",         months: true,  load: () => import("./views/budgets.js") },
  goals:      { title: "Savings goals",              load: () => import("./views/goals.js") },
  budgets:    { title: "Budgets",     months: true,  load: () => import("./views/budgets.js") },
  challenges: { title: "Challenges",                 load: () => import("./views/challenges.js") },
  challenge:  { title: "Challenge",                  load: () => import("./views/challenges.js") },
  plans:      { title: "Plan With Me",               load: () => import("./views/plans.js") },
  notifications: { title: "Notifications",           load: () => import("./views/notifications.js") },
  invite:     { title: "Invite friends",             load: () => import("./views/invite.js") },
  billing:    { title: "Plan & billing",             load: () => import("./views/billing.js") },
  tax:        { title: "Tax",                        load: () => import("./views/tax.js") },
  interest:   { title: "Interest",                   load: () => import("./views/interest.js") },
  funds:      { title: "Money market funds",         load: () => import("./views/funds.js") },
  holdings:   { title: "Shares, bills and bonds",    load: () => import("./views/holdings.js") },
  sources:    { title: "Account records",            load: () => import("./views/sources.js") },
  receipts:   { title: "Receipts",                   load: () => import("./views/receipts.js") },
  receipt:    { title: "Receipt",     bare: true,    load: () => import("./views/receipt-detail.js") },
  "receipt-item": { title: "Item",    bare: true,    load: () => import("./views/receipt-item.js") },
  "budget-builder": { title: "Build my budget",      load: () => import("./views/budget-builder.js") },
};
const DEFAULT_ROUTE = "overview";
const DETAIL_ROUTES = ["tx", "category", "receipt", "receipt-item", "wallet", "loan", "challenge", "figure", "bill", "chama"];

// Pending when the server says onboarding is not finished (this covers Google sign-ups,
// which never pass through the register form), unless this browser already finished it
// before the server tracked it. Older API versions send no `onboarding`: then only the
// local flag that sign-up sets counts.
export function isOnboardingPending(user) {
  if (!user?.id) return false;
  if (user.onboarding?.completed) return false;
  try {
    if (localStorage.getItem(`onboarding_pending:${user.id}`) === "1") return true;
    if (!user.onboarding) return false;
    return localStorage.getItem(`onboarding_done:${user.id}`) !== "1";
  } catch {
    return false;
  }
}

export function resolveRoute(hash, user, table = routes) {
  // "#login?invite=…" is the login page with parameters for it to read: the part after "?"
  // must not change which page shows, and must survive (a redirect would erase it).
  const raw = hash.replace(/^#/, "").split("?")[0];
  const [base, subId] = raw.split("/");
  // Pages for one thing: "#tx/<id>", "#category/<id>", "#receipt/<id>", "#receipt-item/<key>".
  const isDetail = DETAIL_ROUTES.includes(base) && Boolean(subId) && Boolean(table[base]);
  const name = isDetail ? base : table[base] ? base : DEFAULT_ROUTE;
  const params = isDetail ? { id: decodeURIComponent(subId) } : {};

  if (!table[name].public && !user) return { name: "login", params: {}, redirected: true };
  if (user && table.onboarding && isOnboardingPending(user) && name !== "onboarding") {
    return { name: "onboarding", params: {}, redirected: true };
  }
  if (name === "onboarding" && user && !isOnboardingPending(user)) {
    return { name: DEFAULT_ROUTE, params: {}, redirected: true };
  }
  if (name === "login" && user) return { name: DEFAULT_ROUTE, params: {}, redirected: true };
  return { name, params, redirected: !isDetail && name !== raw };
}

function markActive(name) {
  // Categories is a view inside Ledger now, so it (and a category's page) lights Ledger.
  const navName = ["tx", "categories", "category", "receipts", "receipt", "receipt-item", "tax"].includes(name)
    ? "ledger"
    : ["budgets", "bills", "bill", "chama", "loans", "fuel", "goals", "pay", "budget-builder", "wallet", "loan", "challenges", "challenge", "plans"].includes(name)
      ? "plan" // Plan's views
      : ["insights", "interest", "funds", "holdings"].includes(name)
        ? "wealth" // the old Insights is Wealth's spending breakdown now
      : name === "settings" || name === "sources" || name === "invite" || name === "phones" || name === "billing"
        ? "account" // the gear opens You at its settings
        : name;
  document.querySelectorAll("[data-route]").forEach((link) => {
    if (link.dataset.route === navName) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

export function startRouter({ outlet, titleEl, announcer, controlsEl, table = routes }) {
  let controller = null;
  let teardown = null;
  let teardownMonths = null;
  let firstRender = true;
  let active = null;

  async function show() {
    const { name, params, redirected } = resolveRoute(location.hash, getState().user, table);
    const route = table[name];
    if (redirected) history.replaceState(null, "", `#${name}`);

    controller?.abort();
    teardown?.();
    teardown = null;
    teardownMonths?.();
    teardownMonths = null;
    active = route;

    controller = new AbortController();
    const { signal } = controller;

    if (document.body) document.body.dataset.view = name;

    markActive(name);
    noteRoute(getState().user?.id, name, params); // opening a feature's page ticks its Get to know step
    const appName = window.FINANCE_CONFIG?.appName || "SyncHela";
    titleEl.textContent = route.title;
    document.title = `${route.title} · ${appName}`;
    if (route.months) teardownMonths = mountMonthNav(controlsEl);
    outlet.setAttribute("aria-busy", "true");

    const root = document.createElement("div");
    root.className = "view-root";
    if (!route.public && !route.bare) {
      setHTML(root, skeletonScreen());
    }
    outlet.replaceChildren(root);

    try {
      const view = await route.load();
      if (signal.aborted) return;

      const renderFn = view.render || view.default;
      const result = await renderFn(root, { signal, params });
      if (signal.aborted) {
        if (typeof result === "function") result();
        return;
      }
      teardown = typeof result === "function" ? result : null;
    } catch (err) {
      if (signal.aborted) return;
      setHTML(root, errorNotice(err));
    }

    outlet.removeAttribute("aria-busy");
    if (!firstRender) {
      window.scrollTo(0, 0);
      outlet.focus({ preventScroll: true });
      announcer.textContent = route.title;
    }
    firstRender = false;
  }

  window.addEventListener("hashchange", show);
  const unsubscribe = subscribe((_state, changed) => {
    if (changed.includes("user") || (changed.includes("month") && active?.months)) show();
  });
  show();

  return function stop() {
    window.removeEventListener("hashchange", show);
    unsubscribe();
    controller?.abort();
    teardown?.();
    teardownMonths?.();
  };
}