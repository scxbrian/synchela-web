import { api, isAbort } from "../api/client.js";
import { getState, subscribe } from "../state.js";
import { $, html, setHTML } from "../lib/dom.js";
import { formatKES, formatMoney, parseKES } from "../lib/money.js";
import { formatDay, formatRange, todayISO } from "../lib/dates.js";
import { rollTo } from "../lib/odometer.js";
import { openRecap, recapCard } from "../components/month-recap.js";
import { icon } from "../components/icon.js";
import { statCard } from "../components/stat-card.js";
import { transactionRow } from "../components/transaction-row.js";
import { notice } from "../components/notice.js";
import { openEntrySheet } from "../components/entry-sheet.js";
import { openTxDetailSheet } from "../components/tx-detail-sheet.js";
import { showToast } from "../components/toast.js";
import { mountMonthNav, mountPeriodStepper } from "../components/month-nav.js";
import { providerSlug } from "../lib/animate-number.js";
import { cachedBills, comingUpCard, dueText, loadBills, spottedCard, spottedClick } from "./bills.js";
import { loadGettingStarted, readLayout, sectionStyle, snoozeStart, startCard } from "../lib/home-layout.js";
import { cachedGoals, goalCard, loadGoals, topGoal } from "./goals.js";
import { cachedQuestions, loadQuestions, openQuestionsSheet, questionsCard } from "./questions.js";

const ACCOUNT_ICONS = { mpesa: "phone", bank: "bank", cash: "cash", savings: "wallet" };
const ACCOUNT_TYPE_LABELS = {
  mpesa: "Mobile money",
  bank: "Bank account",
  cash: "Cash wallet",
  savings: "Savings account",
};
let lastHeroMinor = null;

function savedCardLabel(granularity, anchorDate) {
  if (granularity === "day") {
    return anchorDate === todayISO() ? "Saved today" : "Saved this day";
  }
  if (granularity === "week") return "Saved this week";
  if (granularity === "year") return "Saved this year";
  if (granularity === "all") return "Saved all time";
  return "Saved this month";
}

function sortAccountsByRecent(accounts, transactions) {
  const rank = new Map();
  let step = 0;

  for (const tx of transactions || []) {
    const srcId = tx.account?.id != null ? String(tx.account.id) : null;
    const dstId = tx.to_account?.id != null ? String(tx.to_account.id) : null;
    if (srcId && !rank.has(srcId)) rank.set(srcId, step++);
    if (dstId && !rank.has(dstId)) rank.set(dstId, step++);
  }

  // Debts (Fuliza, a loan) go after wallets: they move often, and Coming up already shows them.
  const debt = (a) => (a.type === "liability" ? 1 : 0);
  return [...(accounts || [])].sort((a, b) => {
    if (debt(a) !== debt(b)) return debt(a) - debt(b);
    const ra = rank.has(String(a.id)) ? rank.get(String(a.id)) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(String(b.id)) ? rank.get(String(b.id)) : Number.MAX_SAFE_INTEGER;
    return ra - rb;
  });
}

function computeAccountDeltas(transactions) {
  const deltas = new Map();
  const add = (id, delta) => {
    if (id == null) return;
    const key = String(id);
    deltas.set(key, (deltas.get(key) || 0) + delta);
  };

  for (const tx of transactions || []) {
    const amt = Number(tx.amount_minor || 0);
    const fee = Number(tx.fee_minor || 0);
    const srcId = tx.account?.id;
    const dstId = tx.to_account?.id;

    if (tx.kind === "income") {
      add(srcId, amt - fee);
    } else if (tx.kind === "expense") {
      add(srcId, -(amt + fee));
    } else if (tx.kind === "transfer") {
      add(srcId, -(amt + fee));
      add(dstId, amt);
    }
  }

  return deltas;
}

export async function render(outlet, { signal }) {
  setHTML(outlet, skeleton());

  let data = null;
  let selectedAccountId = null;
  let showAllAccounts = false;
  let activeFetch = null;

  let sortedAccounts = [];
  let accountDeltas = new Map();
  let acctMap = new Map();
  let txMap = new Map();

  let unmountGranularity = () => {};
  let unmountStepper = () => {};

  const draw = ({ animate = false } = {}) => {
    if (!data) return;
    unmountGranularity();
    unmountStepper();

    const selectedAccount = selectedAccountId ? acctMap.get(String(selectedAccountId)) || null : null;
    const nextHeroMinor = Number(selectedAccount ? selectedAccount.balance_minor : data.total_balance_minor) || 0;
    const prevHeroMinor = lastHeroMinor;

    setHTML(
      outlet,
      page(data, {
        sortedAccounts,
        accountDeltas,
        selectedAccount,
        showAllAccounts,
      }),
    );

    if (animate && prevHeroMinor != null && prevHeroMinor !== nextHeroMinor) {
      // Rolls like an odometer, as on the phone.
      rollTo(
        outlet.querySelector(".hero-value"),
        formatKES(prevHeroMinor, { cents: false }),
        formatKES(nextHeroMinor, { cents: false }),
      );
    }
    lastHeroMinor = nextHeroMinor;

    unmountGranularity = mountMonthNav(outlet.querySelector("#overview-period-granularity"));
    unmountStepper = mountPeriodStepper(outlet.querySelector("#overview-period-stepper"));
  };

  const loadData = async ({ animate = false } = {}) => {
    if (activeFetch) activeFetch.abort();
    const ctrl = new AbortController();
    activeFetch = ctrl;
    const onOuterAbort = () => ctrl.abort();
    signal.addEventListener("abort", onOuterAbort, { once: true });

    const st = getState();
    const granularity = st.granularity || "month";
    const dateParam =
      granularity === "month" && st.month && (!st.anchorDate || !st.anchorDate.startsWith(st.month))
        ? `${st.month}-01`
        : st.anchorDate || todayISO();

    outlet.querySelector(".summary-grid")?.classList.add("is-loading");

    try {
      const nextData = await api.get("/overview", {
        query: { granularity, date: dateParam },
        signal: ctrl.signal,
      });
      if (signal.aborted || ctrl.signal.aborted) return;

      data = nextData;
      sortedAccounts = sortAccountsByRecent(data.accounts, data.recent_transactions);
      accountDeltas = computeAccountDeltas(data.recent_transactions);
      acctMap = new Map(sortedAccounts.map((a) => [String(a.id), a]));
      txMap = new Map((data.recent_transactions || []).map((tx) => [String(tx.id), tx]));

      draw({ animate });
      window.dispatchEvent(new Event("reconcile:updated"));
      // Bills load after Home has drawn, so a slow bills read never holds Home up.
      loadBills({ signal: ctrl.signal })
        .then(() => {
          const slot = outlet.querySelector("#duo-slot");
          if (slot && !signal.aborted) setHTML(slot, homeDuo(cachedGoals(), cachedBills()));
          const spot = outlet.querySelector("#spotted-slot");
          if (spot && !signal.aborted) setHTML(spot, html`${spottedCard(cachedBills())}`);
        })
        .catch(() => {});
      loadGettingStarted({ signal: ctrl.signal })
        .then(() => {
          const slot = outlet.querySelector("#start-slot");
          if (slot && !signal.aborted) setHTML(slot, html`${startCard(getState().user?.id, { all: startAll })}`);
        })
        .catch(() => {});
      loadQuestions({ signal: ctrl.signal })
        .then((questions) => {
          const slot = outlet.querySelector("#questions-slot");
          if (slot && !signal.aborted) setHTML(slot, questionsCard(questions));
        })
        .catch(() => {});
      loadGoals({ signal: ctrl.signal })
        .then(() => {
          const slot = outlet.querySelector("#duo-slot");
          if (slot && !signal.aborted) setHTML(slot, homeDuo(cachedGoals(), cachedBills()));
        })
        .catch(() => {});
    } catch (err) {
      if (isAbort(err) || signal.aborted) return;
      throw err;
    } finally {
      signal.removeEventListener("abort", onOuterAbort);
      if (activeFetch === ctrl) activeFetch = null;
      outlet.querySelector(".summary-grid")?.classList.remove("is-loading");
    }
  };

  await loadData({ animate: lastHeroMinor !== null });
  if (signal.aborted) return;

  const unsubscribe = subscribe((_state, changed) => {
    if (changed.includes("granularity") || changed.includes("anchorDate") || changed.includes("month")) {
      loadData({ animate: false });
    }
  });

  const reload = () => loadData({ animate: true });

  const onClick = (event) => {
    const startSlot = outlet.querySelector("#start-slot");
    if (event.target.closest("[data-start-snooze]")) {
      snoozeStart(getState().user?.id);
      if (startSlot) setHTML(startSlot, html``);
      return;
    }
    if (event.target.closest("[data-start-all]")) {
      startAll = !startAll;
      if (startSlot) setHTML(startSlot, html`${startCard(getState().user?.id, { all: startAll })}`);
      return;
    }
    if (event.target.closest("[data-spot-track], [data-spot-dismiss]")) {
      spottedClick(event, () => {
        const spot = outlet.querySelector("#spotted-slot");
        if (spot) setHTML(spot, html`${spottedCard(cachedBills())}`);
        const slot = outlet.querySelector("#duo-slot");
        if (slot) setHTML(slot, homeDuo(cachedGoals(), cachedBills()));
      });
      return;
    }
    const yes = event.target.closest("[data-salary-yes]");
    if (yes) {
      const sal = yes.dataset;
      yes.disabled = true;
      api.put("/budgets/salary", { account_id: sal.account, amount_minor: Number(sal.amount), pay_day: Number(sal.day) })
        .then(() => { showToast("Salary tracked. SyncHela logs each payday and tells you when it's late."); reload(); })
        .catch((err) => { yes.disabled = false; showToast(err?.message || "Couldn't save that."); });
      return;
    }
    if (event.target.closest('[data-qa="add"]')) {
      openEntrySheet({ defaultKind: "expense", onSaved: reload });
      return;
    }
    if (event.target.closest('[data-qa="transfer"]')) {
      openEntrySheet({ defaultKind: "transfer", onSaved: reload });
      return;
    }

    if (event.target.closest(".account-tile-view")) return; // a link to the account's own page

    const editBtn = event.target.closest("[data-edit-account-id]");
    if (editBtn) {
      event.stopPropagation();
      const acct = acctMap.get(editBtn.dataset.editAccountId);
      if (acct) openAnchorSheet(acct, { onSaved: reload });
      return;
    }

    const recap = event.target.closest("[data-recap]");
    if (recap) {
      openRecap(recap.dataset.recap);
      return;
    }

    if (event.target.closest("[data-safe-why]")) {
      const why = safeToSpendWhy(data?.safe_to_spend);
      if (why) showToast(why);
      return;
    }

    if (event.target.closest("[data-reset-hero]")) {
      selectedAccountId = null;
      draw({ animate: true });
      return;
    }

    if (event.target.closest("[data-toggle-accounts]")) {
      showAllAccounts = !showAllAccounts;
      draw();
      return;
    }

    if (event.target.closest("[data-go-bills]") && !event.target.closest("a")) {
      location.hash = "#bills";
      return;
    }

    if (event.target.closest("[data-open-questions]")) {
      openQuestionsSheet(cachedQuestions(), reload);
      return;
    }

    if (event.target.closest("[data-go-goals]") && !event.target.closest("a")) {
      location.hash = "#goals";
      return;
    }

    const acctTile = event.target.closest("[data-account-id]");
    if (acctTile) {
      const clickedId = String(acctTile.dataset.accountId);
      selectedAccountId = selectedAccountId === clickedId ? null : clickedId;
      draw({ animate: true });
      return;
    }

    const row = event.target.closest("[data-tx-id]");
    if (!row) return;
    const tx = txMap.get(row.dataset.txId);
    if (tx) openTxDetailSheet(tx, { onUpdated: reload });
  };

  outlet.addEventListener("click", onClick);

  signal.addEventListener(
    "abort",
    () => {
      if (activeFetch) activeFetch.abort();
      unsubscribe();
      outlet.removeEventListener("click", onClick);
      unmountGranularity();
      unmountStepper();
    },
    { once: true },
  );
}

function openAnchorSheet(acct, { onSaved } = {}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  const currentMajor = (Number(acct.balance_minor || 0) / 100).toFixed(2);
  setHTML(
    sheet,
    html`
      <div class="sheet-body stack">
        <div class="sheet-head">
          <h2 class="sheet-title">Set ${acct.name} balance</h2>
          <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
        </div>
        <p class="eyebrow">
          ${acct.balance_known === false ? "No message has told us this balance yet." : `Shown now: ${formatKES(acct.balance_minor)}. The next message with a balance replaces what you enter.`} Enter what the account really has.
        </p>
        <form id="anchor-form" class="stack" novalidate>
          <label class="field">
            <span>Actual balance (KES)</span>
            <input class="input" name="balance" inputmode="decimal" value="${currentMajor}" required>
          </label>
          <p id="anchor-error" class="form-error" role="alert" hidden></p>
          <button type="submit" id="anchor-submit" class="btn btn-primary btn-block">Update balance</button>
        </form>
        <button type="button" id="wallet-hide-btn" class="btn btn-ghost btn-block">Stop tracking ${acct.name}</button>
        <p class="field-hint">Hides it and its transactions from Home, insights and lists. Nothing is deleted; bring it back from Settings → Accounts.</p>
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

  sheet.querySelector("#wallet-hide-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { setWalletShown } = await import("./wallets.js");
      await setWalletShown(acct, false);
      close();
      showToast(`${acct.name} hidden. Bring it back from Settings → Accounts.`);
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      btn.disabled = false;
      showToast(err?.message || "Couldn't hide it. Try again.");
    }
  });

  const form = sheet.querySelector("#anchor-form");
  const errEl = sheet.querySelector("#anchor-error");
  const submitBtn = sheet.querySelector("#anchor-submit");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = form.elements.balance.value.trim();
    const minor = raw === "0" || raw === "0.00" ? 0 : parseKES(raw);
    if (minor === null || Number.isNaN(minor)) {
      errEl.textContent = "Enter a valid balance in KES.";
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Updating…";

    try {
      await api.post(`/accounts/${acct.id}/balance`, { balance_minor: minor });
      close();
      showToast(`${acct.name} balance anchored.`);
      if (typeof onSaved === "function") onSaved();
    } catch (err) {
      errEl.textContent = err?.message || "Could not update balance.";
      errEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Update balance";
    }
  });
}

function skeleton() {
  return html`
    <div class="stack">
      <div class="skeleton skeleton--hero"></div>
      <div class="skeleton skeleton--strip"></div>
      <div class="skeleton skeleton--card"></div>
    </div>
  `;
}

let startAll = false; // "See all" on Get to know SyncHela

/** Home's Pay pill (1.0.54 on the phone): the last payday and the next, or a spotted salary to
 * track in one click ("Is this your salary?", 1.0.56). */
function salaryPill(sal) {
  if (!sal) return "";
  const kes = (m) => formatKES(m, { cents: false });
  if (sal.status === "suggested") {
    const one = sal.account_id && sal.pay_day;
    return html`
      <section class="card stack" aria-label="Salary">
        <div class="card-head"><h2 class="card-title">Is this your salary?</h2></div>
        <p class="row-meta">About ${kes(sal.usual_minor)} comes${sal.from ? ` from ${sal.from}` : ""}${sal.account_name ? ` into ${sal.account_name}` : ""}${sal.pay_day ? ` around day ${sal.pay_day} each month` : ""}.</p>
        <div class="bill-suggestion-actions">
          ${one ? html`<button type="button" class="btn btn-primary btn-sm" data-salary-yes data-account="${sal.account_id}" data-amount="${sal.usual_minor}" data-day="${sal.pay_day}">Yes, track it</button>` : ""}
          <a class="btn btn-soft btn-sm" href="#pay">Change the details</a>
        </div>
      </section>`;
  }
  const late = sal.status === "late" && sal.days_late;
  const parts = [
    sal.last_on ? `Last ${kes(sal.last_minor)} on ${formatDay(sal.last_on)}` : "",
    late ? `${sal.days_late} ${sal.days_late === 1 ? "day" : "days"} late` : sal.next_due_on ? `next about ${formatDay(sal.next_due_on)}` : "",
  ].filter(Boolean).join(" · ");
  return html`
    <a class="card row--link" href="#pay" aria-label="Salary">
      <div class="card-head"><h2 class="card-title">Salary</h2><span class="amount num">${kes(sal.usual_minor)}</span></div>
      ${parts ? html`<p class="row-meta" data-tone="${late ? "warn" : ""}">${parts}</p>` : ""}
    </a>`;
}

function page(d, { sortedAccounts, accountDeltas, selectedAccount, showAllAccounts }) {
  const st = getState();
  // Arrange Home (23 Dec 2026): each section in the person's order, the hidden ones left out.
  const uid = st.user?.id;
  const layout = readLayout(uid);
  const sec = (id, body) => {
    const { order, hidden } = sectionStyle(layout, id);
    return hidden ? "" : html`<div class="stack home-section" data-css="order:${order}">${body}</div>`;
  };
  const granularity = d.granularity || st.granularity || "month";
  const anchorDate = d.anchor_date || st.anchorDate || todayISO();
  const basis = d.previous_period
    ? `vs ${formatRange(d.previous_period.from, d.previous_period.to)}`
    : "All time recorded";

  const { summary } = d;
  const previous = summary.previous;
  const liquidAccounts = (d.accounts || []).filter((a) => a.type !== "savings");
  const savingsAccounts = (d.accounts || []).filter((a) => a.type === "savings");

  const heroTitle = selectedAccount ? `${selectedAccount.name} balance` : "Available balance";
  const heroMinor = selectedAccount ? selectedAccount.balance_minor : d.total_balance_minor;

  return html`
    <div class="stack">
      <section class="hero-card" aria-label="Total balance">
        <div class="hero-top hero-top--stacked">
          <div class="hero-line">
            <span class="hero-label">${heroTitle}</span>
            ${selectedAccount
              ? html`<button type="button" class="hero-pill hero-pill--btn" data-reset-hero>All wallets ✕</button>`
              : html`<span class="hero-pill">${liquidAccounts.length} liquid ${liquidAccounts.length === 1 ? "wallet" : "wallets"}</span>`}
          </div>
          <div>
            ${selectedAccount
              ? html`<div class="hero-value num">${formatKES(heroMinor, { cents: false })}</div>`
              : html`<a class="hero-value num hero-value-link" href="#figure/balance" title="How your balance moved">${formatKES(heroMinor, { cents: false })}</a>`}
            ${!selectedAccount && d.safe_to_spend
              ? html`<button type="button" class="hero-safe" data-safe-why>
                  Safe to spend <span class="num">${formatKES(Math.max(0, d.safe_to_spend.amount_minor), { cents: false })}</span>
                  until ${formatDay(d.safe_to_spend.until)}
                </button>`
              : ""}
          </div>
        </div>

        <div class="hero-actions" role="group" aria-label="Quick actions">
          <button type="button" class="hero-action" data-qa="add">
            <span class="hero-tile">${icon("plus")}</span>
            <span>Add</span>
          </button>
          <button type="button" class="hero-action" data-qa="transfer">
            <span class="hero-tile">${icon("transfer")}</span>
            <span>Transfer</span>
          </button>
          <a class="hero-action" href="#scan">
            <span class="hero-tile">${icon("camera")}</span>
            <span>Scan</span>
          </a>
          <a class="hero-action" href="#insights">
            <span class="hero-tile">${icon("chart")}</span>
            <span>Insights</span>
          </a>
        </div>

        <div class="hero-foot">
          ${selectedAccount
            ? html`
                <span>${ACCOUNT_TYPE_LABELS[selectedAccount.type] ?? "Account"}</span>
                <strong class="num">${selectedAccount.balance_known === false ? "Not known yet" : formatKES(selectedAccount.balance_minor)}</strong>
              `
            : html`
                <a class="hero-foot-link" href="#figure/savings" title="How your savings moved">
                  <span>Total saved (${savingsAccounts.length} ${savingsAccounts.length === 1 ? "account" : "accounts"})</span>
                  <strong class="num">${formatKES(d.total_saved_minor ?? 0, { cents: false })}</strong>
                </a>
              `}
        </div>
      </section>

      ${sec("accounts", accountsSection(sortedAccounts, { accountDeltas, selectedAccount, showAllAccounts }))}

      ${sec("start", html`<div id="start-slot">${startCard(uid, { all: startAll })}</div>`)}

      ${sec("prompts", html`${recapCard()}<div id="questions-slot">${questionsCard(cachedQuestions())}</div>`)}

      ${sec("plans", html`${salaryPill(d.salary)}<div id="duo-slot">${homeDuo(cachedGoals(), cachedBills())}</div>
      <div id="spotted-slot">${spottedCard(cachedBills())}</div>`)}

      <div class="stack home-section" data-css="order:${sectionStyle(layout, "totals").order}" ${sectionStyle(layout, "totals").hidden ? "hidden" : ""}>
      <div class="overview-period-row">
        <div id="overview-period-granularity"></div>
        <div id="overview-period-stepper"></div>
      </div>

      <section class="summary-grid" aria-label="This period">
        ${statCard({
          iconName: "income", label: "Income", basis,
          minor: summary.income_minor, previous: previous?.income_minor, goodWhen: "up", href: "#figure/income",
        })}
        ${statCard({
          iconName: "expense", label: "Expenses", basis,
          minor: summary.expenses_minor, previous: previous?.expenses_minor, goodWhen: "down", href: "#figure/expenses",
        })}
        ${statCard({
          iconName: "wallet", label: savedCardLabel(granularity, anchorDate), basis,
          minor: summary.saved_minor, previous: previous?.saved_minor, goodWhen: "up", href: "#figure/saved",
        })}
        ${statCard({
          iconName: "tag",
          label: "Fees",
          basis,
          minor:
            summary.fees_minor ??
            (d.recent_transactions || []).reduce((acc, tx) => acc + Number(tx.fee_minor || 0), 0),
          previous: previous?.fees_minor,
          goodWhen: "down",
          href: "#figure/fees",
        })}
      </section>
      </div>

      ${sec("recent", html`<div class="grid-cards">${recentCard(d.recent_transactions)}</div>`)}
    </div>
  `;
}

// Savings goal and Coming up side by side as two small cards, as on the phone. When only one
// has something to show (or one is a nudge), the full-width card is used instead.
function homeDuo(goalsData, billsData) {
  const goal = topGoal(goalsData?.goals || []);
  const bills = (billsData?.bills || []).filter((b) => b.coming_up ?? true);
  const owing = (billsData?.loans || []).filter((l) => l.owed_minor > 0);
  if (!goal || (!bills.length && !owing.length)) {
    return html`${goalCard(goalsData)}${comingUpCard(billsData)}`;
  }
  const goals = goalsData.goals.length;
  const pct = Math.max(0, Math.min(100, Math.round(Number(goal.pct ?? (goal.saved_minor / Math.max(1, goal.target_minor)) * 100))));
  const first = owing[0] ? null : bills[0];
  const more = owing.length + bills.length - 1;
  return html`
    <div class="home-duo">
      <a class="card mini-card" href="#goals">
        <span class="mini-head"><span>Savings goal</span><span class="mini-more">${goals > 1 ? `${goals} ` : ""}›</span></span>
        <span class="mini-title">${goal.name}</span>
        <span class="mini-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span data-css="width:${pct}%"></span></span>
        <span class="mini-amount num">${formatKES(goal.saved_minor, { cents: false })}</span>
        <span class="mini-meta">of ${formatKES(goal.target_minor, { cents: false })}</span>
      </a>
      <a class="card mini-card" href="#bills">
        <span class="mini-head"><span>Coming up</span><span class="mini-more">›</span></span>
        ${first
          ? html`<span class="mini-title">${first.name}</span>
              <span class="mini-meta">${dueText(first)}</span>
              <span class="mini-amount num">${formatKES(first.amount_minor, { cents: false })}</span>`
          : html`<span class="mini-title">${owing[0].name}</span>
              <span class="mini-meta" data-tone="neg">You owe this</span>
              <span class="mini-amount num">${formatKES(owing[0].owed_minor, { cents: false })}</span>`}
        ${more > 0 ? html`<span class="mini-meta mini-accent">+${more} more</span>` : ""}
      </a>
    </div>
  `;
}

// What the safe-to-spend figure is made of, in a sentence (tapping it on the phone says the same).
function safeToSpendWhy(safe) {
  if (!safe) return "";
  const until = formatDay(safe.until);
  let why = safe.income_name
    ? `Your next pay from ${safe.income_name} should come about ${until}. `
    : "No regular pay found, so this runs to the end of the month. ";
  why += safe.bills_count > 0
    ? `${safe.bills_count} ${safe.bills_count === 1 ? "bill" : "bills"} due before then (${formatKES(safe.bills_minor, { cents: false })}) are set aside.`
    : "No tracked bills are due before then.";
  if (safe.amount_minor < 0) why += ` Bills are more than you have by ${formatKES(-safe.amount_minor, { cents: false })}.`;
  return why;
}

function accountsSection(accounts, { accountDeltas, selectedAccount, showAllAccounts }) {
  if (!accounts || accounts.length === 0) {
    return notice({ title: "No accounts yet", body: "Accounts appear here as your transactions come in." });
  }

  const hasMore = accounts.length > 2;
  const visible = showAllAccounts ? accounts : accounts.slice(0, 2);
  const selectedId = selectedAccount ? String(selectedAccount.id) : null;

  return html`
    <section class="accounts-section" aria-labelledby="acc-title">
      <div class="accounts-head">
        <h2 id="acc-title" class="card-title">Accounts</h2>
        <a href="#wallets" class="accounts-see-all accounts-manage">Manage</a>
        ${hasMore
          ? html`
              <button type="button" class="accounts-see-all" data-toggle-accounts aria-expanded="${showAllAccounts}">
                ${showAllAccounts ? "Show less" : `See all ${accounts.length}`}
              </button>
            `
          : ""}
      </div>

      <div class="accounts-grid">
        ${visible.map((a) => {
          const isSelected = selectedId === String(a.id);
          const delta = accountDeltas.get(String(a.id)) || 0;
          const trendDir = delta > 0 ? "up" : delta < 0 ? "down" : "flat";
          const provider = providerSlug(a.name || a.subtype || a.type);

          return html`
            <div
              class="account-tile${isSelected ? " is-selected" : ""}"
              data-account-id="${a.id}"
              role="button"
              tabindex="0"
              aria-pressed="${isSelected}"
            >
              <div class="account-tile-top">
                <span class="account-tile-icon tile" data-type="${a.type || "wallet"}" data-provider="${provider}">
                  ${icon(ACCOUNT_ICONS[a.type] ?? "wallet")}
                </span>
                <span class="account-tile-name">${a.name}</span>
                ${isSelected
                  ? html`<span class="account-tile-check" aria-hidden="true">✓</span>`
                  : html`
                      <button
                        type="button"
                        class="account-tile-edit"
                        data-edit-account-id="${a.id}"
                        aria-label="Set ${a.name} balance"
                        title="Set balance"
                      >✎</button>
                    `}
              </div>

              <div class="account-tile-bottom">
                <span class="account-tile-amount num" data-tone="${a.balance_minor < 0 ? "neg" : ""}">
                  ${a.balance_known === false ? "—" : a.currency && a.currency !== "KES" && a.native_balance_minor != null
                    ? formatMoney(a.native_balance_minor, a.currency, { cents: false })
                    : formatKES(a.balance_minor, { cents: false })}
                </span>
                ${trendDir === "up"
                  ? html`<span class="account-tile-trend is-up" aria-label="Increased">↑</span>`
                  : trendDir === "down"
                    ? html`<span class="account-tile-trend is-down" aria-label="Decreased">↓</span>`
                    : ""}
                <a class="account-tile-view" href="#${a.type === "liability" && a.name === "Fuliza" ? "loan" : "wallet"}/${encodeURIComponent(a.id)}"
                  aria-label="View ${a.name}" title="View">${icon("eye")}</a>
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
}

function recentCard(transactions) {
  return html`
    <section class="card" aria-labelledby="recent-title">
      <div class="card-head">
        <h2 id="recent-title" class="card-title">Recent activity</h2>
        <a class="card-link" href="#ledger">View all</a>
      </div>
      ${transactions.length
        ? html`<ul class="rows">${transactions.map(transactionRow)}</ul>`
        : html`<p class="eyebrow">Nothing recorded in this period yet.</p>`}
    </section>
  `;
}