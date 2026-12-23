// First-run onboarding: nine short steps that end with the person seeing something true about
// their own money, then their Pro trial. Every step after the goal can be skipped; nothing
// here blocks the app. The trial itself started at sign-up (server side, no card).
//
// Two parts. "Get started" on the welcome screen opens the INTRO, before any account exists:
//   welcome · goal (+ how you heard) · wallets · salary · privacy · 30-day trial → create account
// Its answers are kept in localStorage (they survive a Google sign-in redirect) and applied the
// moment the account exists. Then the SETUP, which needs an account:
//   statement or SMS key · what we found · first budget · all set → Home
// Someone who signs up without the intro (Log in → Create account) gets the full flow after
// sign-up instead, as before.
//
// It uses the sign-in tour's frame (mint screen, brand header, round back + Skip, tour dots,
// big kicker titles, pill button and a small illustration per step), so sign-up and
// onboarding read as one flow.
import { html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { formatKES, toMinor } from "../lib/money.js";
import { featureTable, openPlanSheet, priceCards } from "../components/plan-sheet.js";
import { planState, refreshPlan } from "../lib/plan.js";
import { icon } from "../components/icon.js";

const INTRO_STEPS = ["welcome", "goal", "sources", "salary", "counting", "features", "privacy", "trial"];
const SHORT_SETUP = ["history", "insight", "budget", "done"];
const FULL_SETUP = ["welcome", "goal", "sources", "history", "insight", "salary", "budget", "counting", "features", "privacy", "done", "plan"];

// Intro answers, kept until the new account applies them. A day old and they're dropped, so
// a half-finished intro on a shared browser can't leak into someone else's account later.
const INTRO_KEY = "synchela_intro_answers";
const INTRO_TTL_MS = 24 * 60 * 60 * 1000;

function readIntro() {
  try {
    const a = JSON.parse(localStorage.getItem(INTRO_KEY) || "null");
    if (!a || Date.now() - (a.savedAt || 0) > INTRO_TTL_MS) return null;
    return a;
  } catch {
    return null;
  }
}

function writeIntro(answers) {
  try {
    localStorage.setItem(INTRO_KEY, JSON.stringify({ ...answers, savedAt: Date.now() }));
  } catch {
    /* storage blocked: the full flow after sign-up still asks */
  }
}

function clearIntro() {
  try {
    localStorage.removeItem(INTRO_KEY);
  } catch {
    /* ignore */
  }
}
const PRIVACY_KEY = "synchela_hide_balances";

const GOALS = [
  { id: "fees", icon: "card", title: "Stop fee leaks", desc: "See every M-Pesa and bank charge, and what they add up to." },
  { id: "budget", icon: "gauge", title: "Stick to a budget", desc: "Set limits per category and watch them fill up." },
  { id: "salary", icon: "briefcase", title: "Track my salary", desc: "Net pay after PAYE, SHIF, NSSF and the Housing Levy." },
  { id: "overview", icon: "wallet", title: "See everything in one place", desc: "Every wallet, bank and MMF in one ledger." },
];

// "How did you hear about SyncHela?" Ids match the API (users.heard_from). Asked once, optional.
const HEARD_FROM = [
  { id: "friend", label: "Friend or family", ask: "Who? (optional)" },
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "x", label: "X (Twitter)" },
  { id: "facebook", label: "Facebook" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "youtube", label: "YouTube" },
  { id: "google", label: "Google search" },
  { id: "app_store", label: "Play Store / App Store" },
  { id: "ai", label: "AI assistant", ask: "Which one? ChatGPT, Gemini, Claude… (optional)" },
  { id: "other", label: "Other", ask: "Where? (optional)" },
];

// Names match the API's chart (app/services/chart.py PROVIDER_ACCOUNTS), so SMS and
// statement intake post into these same wallets instead of creating duplicates.
const SOURCES = [
  { name: "M-Pesa", subtype: "mpesa", group: "Mobile money" },
  { name: "Co-op Bank", subtype: "bank", group: "Banks" },
  { name: "Equity Bank", subtype: "bank", group: "Banks" },
  { name: "KCB Bank", subtype: "bank", group: "Banks" },
  { name: "M-Shwari", subtype: "savings", group: "Savings & MMFs" },
  { name: "Ziidi", subtype: "mmf", group: "Savings & MMFs" },
  { name: "Etica", subtype: "mmf", group: "Savings & MMFs" },
  { name: "Cytonn MMF", subtype: "mmf", group: "Savings & MMFs" },
  { name: "Cash", subtype: "cash", group: "Cash" },
];

function finishOnboarding(user) {
  if (user?.id) {
    try {
      localStorage.removeItem(`onboarding_pending:${user.id}`);
      localStorage.setItem(`onboarding_done:${user.id}`, "1");
    } catch {
      /* ignore */
    }
  }
  api.patch("/auth/me", { onboarding_completed: true }).catch(() => {});
  const updated = { ...user, onboarding: { ...(user?.onboarding || {}), completed: true } };
  setState({ user: updated });
  location.hash = "#overview";
}

/** The setup after sign-up (the #onboarding route). */
export function render(outlet, { signal } = {}) {
  return flow(outlet, { mode: "setup", signal });
}

/** The intro before sign-up, shown by the welcome screen's "Get started". */
export function renderIntro(outlet, { onFinish, onExit } = {}) {
  return flow(outlet, { mode: "intro", onFinish, onExit });
}

function flow(outlet, { mode, signal, onFinish, onExit }) {
  const intro = mode === "intro";
  const user = getState().user;
  const firstName = (user?.display_name || "").split(/\s+/)[0];
  const brand = window.FINANCE_CONFIG?.appName || "SyncHela";

  // Setup with finished intro answers: apply them, then only the account steps are left.
  const finished = !intro ? readIntro() : null;
  const applyAnswers = Boolean(finished?.finished);
  const prior = intro ? readIntro() : null; // resume a half-done intro (e.g. back from sign-up)
  const STEPS = intro ? INTRO_STEPS : applyAnswers ? SHORT_SETUP : FULL_SETUP;

  const s = {
    step: intro && prior ? Math.min(prior.step || 0, STEPS.length - 1) : 0,
    goal: prior?.goal || user?.onboarding?.goal || null,
    picked: new Set(prior?.picked?.length ? prior.picked : ["M-Pesa"]),
    sourcesChosen: Boolean(prior?.picked?.length),
    grossMinor: prior?.grossMinor || null,
    sourcesSaved: false,
    job: null, // statement import job
    importSummary: "",
    token: "",
    insight: null, // { fees, spent, topName, topMinor, topId, count }
    payroll: null,
    budgetSaved: false,
    hideBalances: localStorage.getItem(PRIVACY_KEY) === "1",
    selectedPlan: "yearly",
    heardFrom: prior?.heardFrom || user?.onboarding?.heard_from || null,
    heardDetail: prior?.heardDetail || "",
    heardSaved: Boolean(user?.onboarding?.heard_from),
  };

  const saveIntro = (extra = {}) =>
    writeIntro({
      step: s.step,
      goal: s.goal,
      heardFrom: s.heardFrom,
      heardDetail: s.heardDetail,
      picked: s.sourcesChosen ? [...s.picked] : [],
      grossMinor: s.grossMinor,
      ...extra,
    });
  let pollTimer = null;
  signal?.addEventListener("abort", () => clearInterval(pollTimer));

  const go = (delta) => {
    if (intro && s.step === 0 && delta < 0) {
      onExit?.();
      return;
    }
    s.step = Math.max(0, Math.min(STEPS.length - 1, s.step + delta));
    if (intro) saveIntro();
    draw();
    outlet.scrollIntoView?.({ block: "start" });
  };

  function frame(body, { next = "Continue", skip = false, back = true, visual = "" } = {}) {
    return html`
      <div class="welcome-screen onboard-screen">
        <div class="welcome-card onboard-flow">
          <div class="welcome-top">
            ${back && (s.step > 0 || intro)
              ? html`<button type="button" class="icon-back-btn" data-nav="back" aria-label="Back">←</button>`
              : html`<span class="onboard-top-gap"></span>`}
            <div class="welcome-brand">
              <img src="assets/sentisvg.svg" alt="" width="20" height="20" />
              <span>${brand}</span>
            </div>
            ${skip
              ? html`<button type="button" class="tour-skip-btn" data-nav="skip">Skip</button>`
              : html`<span class="onboard-top-gap"></span>`}
          </div>
          ${visual ? html`<div class="tour-stage" aria-hidden="true">${visual}</div>` : ""}
          <div class="onboard-body">${body}</div>
          <div class="tour-dots" role="progressbar" aria-valuemin="1" aria-valuemax="${STEPS.length}"
            aria-valuenow="${s.step + 1}" aria-label="Step ${s.step + 1} of ${STEPS.length}">
            ${STEPS.map((_, i) => html`<span class="tour-dot ${i === s.step ? "is-active" : ""}"></span>`)}
          </div>
          <button type="button" class="btn btn-primary btn-block entry-pill-btn onboard-next" data-nav="next">${next}</button>
        </div>
      </div>
    `;
  }

  // ---- illustrations (tour collage pieces, filled with this person's own data) -----------
  const pill = (text, tone = "") => html`<span class="clarity-pill ${tone ? `clarity-pill--${tone}` : ""}">${text}</span>`;
  const clarityRow = (title, sub, right) => html`
    <div class="clarity-item">
      <div><strong>${title}</strong><small>${sub}</small></div>
      ${right}
    </div>
  `;
  const DOTS = ["dot--green", "dot--blue", "dot--amber"];

  function walletsVisual() {
    const names = [...s.picked];
    if (!names.length) return "";
    const shown = names.slice(0, 3);
    return html`
      <div class="slide-collage">
        <div class="collage-float">
          <span>Your wallets</span>
          <strong>${names.length} selected</strong>
        </div>
        <div class="collage-main-card">
          ${shown.map((name, i) => {
            const src = SOURCES.find((x) => x.name === name);
            return html`
              <div class="collage-row">
                <span class="dot ${DOTS[i % DOTS.length]}"></span>
                <div class="collage-row-meta"><strong>${name}</strong><small>${src?.group || ""}</small></div>
              </div>
            `;
          })}
          ${names.length > shown.length
            ? html`<div class="collage-row"><div class="collage-row-meta"><small>+ ${names.length - shown.length} more</small></div></div>`
            : ""}
        </div>
      </div>
    `;
  }

  function insightVisual() {
    const i = s.insight;
    if (!i || i.count === 0) {
      return html`
        <div class="slide-collage">
          <div class="capture-pills">
            <span class="capture-chip">M-Pesa SMS</span>
            <span class="capture-chip">Bank PDF</span>
            <span class="capture-chip">Sync key</span>
          </div>
          <div class="capture-result-card">
            <span class="capture-status-pill">${i ? "Waiting for data" : "Reading your ledger…"}</span>
            <p class="capture-result-title">Fees, spending and top categories</p>
            <p class="capture-result-sub">They appear here as soon as transactions arrive.</p>
          </div>
        </div>
      `;
    }
    const kes = (m) => formatKES(m, { cents: false });
    return html`
      <div class="slide-collage">
        <div class="clarity-stack">
          ${i.fees > 0 ? clarityRow("Transaction & loan fees", "M-Pesa, bank & lending charges", pill(kes(i.fees), "warn")) : ""}
          ${clarityRow("Total spent", `${i.count} transactions`, pill(kes(i.spent)))}
          ${i.topName ? clarityRow(i.topName, "Your biggest category", pill(kes(i.topMinor), "ok")) : ""}
        </div>
      </div>
    `;
  }

  function salaryVisual() {
    if (s.payroll) return "";
    return html`
      <div class="slide-collage">
        <div class="capture-pills">
          <span class="capture-chip">PAYE</span>
          <span class="capture-chip">SHIF</span>
          <span class="capture-chip">NSSF</span>
          <span class="capture-chip">Housing Levy</span>
        </div>
        <div class="capture-result-card">
          <span class="capture-status-pill">2026 rates</span>
          <p class="capture-result-title">Gross in, real take-home out</p>
          <p class="capture-result-sub">Every statutory deduction, worked out for you.</p>
        </div>
      </div>
    `;
  }

  function budgetVisual() {
    const top = s.insight?.topName;
    if (!top || !s.insight?.topMinor) return "";
    return html`
      <div class="slide-collage">
        <div class="clarity-stack">
          ${clarityRow(top, "What you spent so far", pill(formatKES(s.insight.topMinor, { cents: false })))}
          ${clarityRow("Your limit", "You'll see it fill up on Budgets", pill(s.budgetSaved ? "Set ✓" : "Not set", s.budgetSaved ? "ok" : ""))}
        </div>
      </div>
    `;
  }

  const privacyVisual = () => html`
    <div class="slide-collage">
      <div class="capture-result-card">
        <span class="capture-status-pill">The text is not kept once read</span>
        <p class="capture-result-title">We keep the transaction, not the message</p>
        <p class="capture-result-sub">No ads · No data brokers · Auto sign-out when idle</p>
      </div>
    </div>
  `;

  const welcomeVisual = () => html`
    <div class="slide-collage">
      <div class="clarity-stack">
        ${clarityRow("Your goal", "What SyncHela puts first", pill("1 tap"))}
        ${clarityRow("Your wallets", "M-Pesa, banks, MMFs, cash", pill("Pick"))}
        ${clarityRow("Your history", "Statement PDF or SMS", pill("Optional"))}
        ${clarityRow("Salary & budget", "Take-home pay, first limit", pill("Optional"))}
      </div>
    </div>
  `;

  // What was set up, for the recap step. Unfinished items say where to do them later.
  function recapItems() {
    const goal = GOALS.find((g) => g.id === s.goal);
    const items = [
      [Boolean(goal), goal ? `Goal: ${goal.title}` : "Goal: choose it anytime in Account"],
      [s.sourcesSaved, s.sourcesSaved ? `${s.picked.size} wallet${s.picked.size === 1 ? "" : "s"} created` : "Wallets: add them from Accounts"],
      [Boolean(s.job), s.job ? (s.job.status === "processing" ? "Statement importing in the background" : "Statement imported") : "Statement: import one from Import"],
      [Boolean(s.token), s.token ? "SMS sync key created" : "SMS sync: create a key in Account"],
      [Boolean(s.payroll), s.payroll ? `Net pay ${formatKES(s.payroll.net_pay_minor, { cents: false })} a month` : "Salary: add it on Budgets"],
      [s.budgetSaved, s.budgetSaved ? "First budget set" : "Budget: set one on Budgets"],
    ];
    return items;
  }

  // ---- steps -----------------------------------------------------------------------------
  const views = {
    welcome: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Karibu${firstName ? `, ${firstName}` : ""}</span>
            <h1 class="welcome-title tour-title onboard-title">Let's make SyncHela yours.</h1>
            <p class="welcome-subtitle">A few quick choices, about two minutes. You can skip anything and change it later.</p>
          </header>
        `,
        { next: "Let's set up", back: intro, visual: welcomeVisual() },
      ),

    goal: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Your goal</span>
            <h1 class="welcome-title tour-title onboard-title">What do you want SyncHela to do for you?</h1>
            <p class="welcome-subtitle">We'll put that first. You get everything either way.</p>
          </header>
          <div class="onboard-choices" role="radiogroup" aria-label="Your goal">
            ${GOALS.map(
              (g) => html`
                <button type="button" class="onboard-choice onboard-choice--icon" role="radio" data-goal="${g.id}"
                  aria-checked="${s.goal === g.id ? "true" : "false"}">
                  <span class="onboard-icon">${icon(g.icon)}</span>
                  <span class="onboard-choice-text">
                    <strong>${g.title}</strong>
                    <span>${g.desc}</span>
                  </span>
                </button>
              `,
            )}
          </div>
          ${s.heardSaved
            ? ""
            : html`
                <div class="onboard-group">
                  <span class="eyebrow">How did you hear about SyncHela? · optional</span>
                  <div class="onboard-chips" role="radiogroup" aria-label="How did you hear about SyncHela?">
                    ${HEARD_FROM.map(
                      (h) => html`
                        <button type="button" class="chip-btn" role="radio" data-heard="${h.id}"
                          aria-pressed="${s.heardFrom === h.id ? "true" : "false"}"
                          aria-checked="${s.heardFrom === h.id ? "true" : "false"}">${h.label}</button>
                      `,
                    )}
                  </div>
                  ${HEARD_FROM.find((h) => h.id === s.heardFrom)?.ask
                    ? html`<input class="input" id="ob-heard-detail" maxlength="120" autocomplete="off"
                        placeholder="${HEARD_FROM.find((h) => h.id === s.heardFrom).ask}" value="${s.heardDetail}" />`
                    : ""}
                </div>
              `}
        `,
        { next: s.goal ? "Continue" : "Choose one", skip: true },
      ),

    sources: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Your money</span>
            <h1 class="welcome-title tour-title onboard-title">Where does your money live?</h1>
            <p class="welcome-subtitle">Tap every one you use. We'll create a wallet for each.</p>
          </header>
          ${["Mobile money", "Banks", "Savings & MMFs", "Cash"].map(
            (group) => html`
              <div class="onboard-group">
                <span class="eyebrow">${group}</span>
                <div class="onboard-chips">
                  ${SOURCES.filter((x) => x.group === group).map(
                    (x) => html`
                      <button type="button" class="chip-btn" data-source="${x.name}"
                        aria-pressed="${s.picked.has(x.name) ? "true" : "false"}">${x.name}</button>
                    `,
                  )}
                </div>
              </div>
            `,
          )}
        `,
        {
          next: s.picked.size ? `Create ${s.picked.size} wallet${s.picked.size === 1 ? "" : "s"}` : "Continue",
          skip: true,
          visual: walletsVisual(),
        },
      ),

    history: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Your history</span>
            <h1 class="welcome-title tour-title onboard-title">Bring in what already happened.</h1>
            <p class="welcome-subtitle">Do one now or both later from Import and Settings.</p>
          </header>
          <section class="onboard-option">
            <div class="onboard-option-head">
              <span class="onboard-icon">${icon("bank")}</span>
              <div>
                <h2 class="onboard-option-title">Upload a statement PDF</h2>
                <p class="onboard-option-desc">M-Pesa, Equity, Co-op, KCB or Etica. Password-protected PDFs work: enter your ID number or PIN.</p>
              </div>
            </div>
            ${s.job
              ? html`
                  <div class="onboard-job" data-status="${s.job.status}">
                    <progress max="100" value="${s.job.progress ?? 5}"></progress>
                    <span>${s.importSummary || s.job.stage || "Working…"}</span>
                  </div>
                `
              : html`
                  <form id="ob-pdf-form" class="stack">
                    <label class="file-drop" for="ob-statement">
                      <input id="ob-statement" name="statement" type="file" accept="application/pdf,.pdf" class="visually-hidden" />
                      <span id="ob-statement-label">Choose PDF statement…</span>
                    </label>
                    <label class="field" id="ob-pdf-extra" hidden>
                      <span>PDF password (if any)</span>
                      <input class="input" type="password" name="pdf_password" placeholder="Optional" />
                    </label>
                    <button type="submit" class="btn btn-soft btn-block" id="ob-pdf-btn" hidden>Import statement</button>
                  </form>
                `}
          </section>
          <section class="onboard-option">
            <div class="onboard-option-head">
              <span class="onboard-icon">${icon("message")}</span>
              <div>
                <h2 class="onboard-option-title">Forward new SMS automatically</h2>
                <p class="onboard-option-desc">
                  Create a sync key and paste it into an SMS forwarder on your Android phone. New M-Pesa and bank
                  messages then land in your ledger by themselves. Message bodies are parsed and discarded.
                </p>
              </div>
            </div>
            ${s.token
              ? html`
                  <div class="token-row">
                    <code class="token-code" id="ob-token">${s.token}</code>
                    <button type="button" class="btn btn-soft" id="ob-copy">Copy</button>
                  </div>
                  <p class="field-hint">Shown only once. Copy it now.</p>
                `
              : html`<button type="button" class="btn btn-soft btn-block" id="ob-token-btn">Create sync key</button>`}
          </section>
        `,
        { next: s.job?.status === "processing" ? "Continue while it imports" : "Continue", skip: !s.job && !s.token },
      ),

    insight: () => {
      const i = s.insight;
      const sub = !i
        ? "Loading what we found…"
        : i.count === 0
          ? "Nothing yet, and that's fine. Home fills in as soon as a statement or your first SMS arrives."
          : i.fees > 0
            ? `You've paid ${formatKES(i.fees, { cents: false })} in fees. Most people never see that number.`
            : "This is what Home will keep up to date for you.";
      return frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">What we found</span>
            <h1 class="welcome-title tour-title onboard-title">${i?.count ? "Here's your money, at a glance." : "You're ready for your first data."}</h1>
            <p class="welcome-subtitle">${sub}</p>
          </header>
        `,
        { visual: insightVisual() },
      );
    },

    salary: () =>
      intro
        ? frame(
            html`
              <header class="onboard-head">
                <span class="tour-kicker">Salary · optional</span>
                <h1 class="welcome-title tour-title onboard-title">Know your real take-home pay.</h1>
                <p class="welcome-subtitle">
                  Enter your monthly gross. As soon as your account is ready we'll work out PAYE, SHIF, NSSF
                  and the Housing Levy for 2026.
                </p>
              </header>
              <input class="input" id="ob-gross" type="number" min="1" step="1" inputmode="numeric"
                placeholder="Monthly gross, e.g. 120000" value="${s.grossMinor ? String(Math.round(s.grossMinor / 100)) : ""}" />
            `,
            { skip: !s.grossMinor, visual: salaryVisual() },
          )
        : frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Salary · optional</span>
            <h1 class="welcome-title tour-title onboard-title">Know your real take-home pay.</h1>
            <p class="welcome-subtitle">Enter your monthly gross. We'll work out PAYE, SHIF, NSSF and the Housing Levy for 2026.</p>
          </header>
          <form id="ob-pay-form" class="token-row">
            <input class="input" name="gross_kes" type="number" min="1" step="1" inputmode="numeric" placeholder="Monthly gross, e.g. 120000" />
            <button type="submit" class="btn btn-soft">Calculate</button>
          </form>
          ${s.payroll
            ? html`
                <dl class="onboard-payslip">
                  <div><dt>Gross</dt><dd class="num">${formatKES(s.payroll.gross_minor, { cents: false })}</dd></div>
                  <div><dt>Deductions</dt><dd class="num">−${formatKES(s.payroll.total_deductions_minor, { cents: false })}</dd></div>
                  <div class="onboard-payslip-net"><dt>Net pay</dt><dd class="num">${formatKES(s.payroll.net_pay_minor, { cents: false })}</dd></div>
                </dl>
              `
            : ""}
        `,
        { skip: !s.payroll, visual: salaryVisual() },
      ),

    budget: () => {
      const top = s.insight?.topName;
      return frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">First budget · optional</span>
            <h1 class="welcome-title tour-title onboard-title">${top ? `Set a monthly limit for ${top}.` : "Set your first monthly limit."}</h1>
            <p class="welcome-subtitle">One budget is enough to start. You'll see it fill up on Budgets.</p>
          </header>
          ${s.budgetSaved
            ? html`<p class="onboard-status-ok">Budget saved ✓</p>`
            : html`
                <form id="ob-budget-form" class="stack">
                  <label class="field">
                    <span>Category</span>
                    <select class="input" name="category_id" id="ob-budget-cat"></select>
                  </label>
                  <label class="field">
                    <span>Monthly limit (KES)</span>
                    <input class="input" name="limit_kes" type="number" min="1" step="1" inputmode="numeric"
                      placeholder="${s.insight?.topMinor ? String(Math.round(s.insight.topMinor / 100)) : "e.g. 15000"}" />
                  </label>
                  <button type="submit" class="btn btn-soft btn-block">Save budget</button>
                </form>
              `}
        `,
        { skip: !s.budgetSaved, visual: budgetVisual() },
      );
    },

    // As on the phone (23 Dec 2026): what counts as spending, and what's worth knowing on day one.
    counting: () =>
      frame(html`
        <header class="onboard-head">
          <span class="tour-kicker">How we count</span>
          <h1 class="welcome-title tour-title onboard-title">Moving your own money isn't spending.</h1>
        </header>
        <p class="welcome-subtitle">
          Sending money between your own accounts, or depositing and withdrawing cash, doesn't count as income or spending.
          SyncHela logs only the fee. If a deposit was really income, like being paid in cash, open it in Ledger and say so;
          if cash you withdrew was spent, say that too.
        </p>
      `),

    features: () =>
      frame(html`
        <header class="onboard-head">
          <span class="tour-kicker">What it does for you</span>
          <h1 class="welcome-title tour-title onboard-title">Click anything to see what's behind it.</h1>
        </header>
        <p class="welcome-subtitle">A few things worth knowing on day one. Get to know SyncHela on Home walks you through each.</p>
        <ul class="rows onboard-features">
          ${[
            ["chart", "Every figure opens up", "Click Income, Expenses, Fees or your balance on Home: totals against last time, the trend, what it's made of and every entry, for any week, month or year."],
            ["repeat", "Bills track themselves", "Rent, Wi-Fi, Netflix: pay one regularly and SyncHela follows it, with a page for each bill. Not a bill? One click stops it."],
            ["bolt", "Kenya Power, worked out", "Buy tokens by M-Pesa and see the units, the real price per unit and what went to charges."],
            ["gift", "Hela Pulse each month", "Your month in money as slides: where it went, what changed and your best day."],
            ["home", "Home your way", "You › Arrange Home: put what matters first and hide the rest."],
          ].map(([glyph, title, body]) => html`<li class="row"><span class="tile">${icon(glyph)}</span>
            <span class="row-main"><span class="row-title">${title}</span><span class="row-meta onboard-feature-text">${body}</span></span></li>`)}
        </ul>
      `),

    privacy: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="tour-kicker">Privacy</span>
            <h1 class="welcome-title tour-title onboard-title">Your money stays yours.</h1>
          </header>
          <p class="welcome-subtitle">
            We keep the transaction, not the message. The rare one we can't read yet is kept for up to 30 days, then
            deleted. Nothing is sold or shared, and you're signed out after 15 minutes idle.
          </p>
          <label class="hub-row hub-row--pointer onboard-toggle">
            <span class="row-main">
              <span class="row-title">Hide balances on Home</span>
              <span class="row-meta">Mask totals when people are around. Change it anytime in Account.</span>
            </span>
            <input id="ob-hide" type="checkbox" class="hub-switch" ${s.hideBalances ? "checked" : ""}>
          </label>
        `,
        { visual: privacyVisual() },
      ),

    done: () =>
      frame(
        html`
          <div class="done-badge-wrap">
            <span class="done-check" aria-hidden="true">✓</span>
            <span class="tour-kicker">All set</span>
          </div>
          <h1 class="done-headline">You're ready${firstName ? `, ${firstName}` : ""}.</h1>
          <p class="welcome-subtitle">Here's what's set up. Anything left you can do later.</p>
          <ul class="done-checklist">
            ${recapItems().map(
              ([ok, text]) => html`<li class="${ok ? "is-done" : "is-later"}"><span aria-hidden="true">${ok ? "✓" : "·"}</span> ${text}</li>`,
            )}
          </ul>
        `,
      ),

    trial: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="pro-badge">30 DAYS OF PRO</span>
            <h1 class="welcome-title tour-title onboard-title">Everything unlocked for 30 days.</h1>
            <p class="welcome-subtitle">
              No card, nothing to cancel. When the trial ends you move to Free and keep all your data.
              Pro after that is KES 80 a week, KES 340 a month or KES 3,800 a year.
            </p>
          </header>
          <details class="plan-compare" open>
            <summary>What's in Free and Pro</summary>
            ${featureTable()}
          </details>
        `,
        { next: "Create my account" },
      ),

    plan: () => {
      const plan = planState();
      const days = plan?.trial_days_left ?? 30;
      return frame(
        html`
          <header class="onboard-head">
            <span class="pro-badge">PRO TRIAL</span>
            <h1 class="welcome-title tour-title onboard-title">Your ${days} days of Pro have started.</h1>
            <p class="welcome-subtitle">No card, nothing to cancel. When the trial ends you move to Free and keep all your data.</p>
          </header>
          ${priceCards(plan?.prices || [], s.selectedPlan, plan?.offer)}
          <details class="plan-compare" open>
            <summary>What's in Free and Pro</summary>
            ${featureTable()}
          </details>
          <button type="button" class="btn btn-soft btn-block" id="ob-see-plans">Upgrade now</button>
        `,
        { next: "Start using SyncHela" },
      );
    },
  };

  // ---- behaviour ---------------------------------------------------------------------------
  async function onNext() {
    const name = STEPS[s.step];
    const nextBtn = outlet.querySelector(".onboard-next");
    if (nextBtn) nextBtn.disabled = true;
    try {
      if (name === "goal") {
        if (!s.goal) {
          showToast("Choose the one that matters most, or Skip.");
          return;
        }
        if (!intro) {
          api.patch("/auth/me", { onboarding_goal: s.goal }).catch(() => {});
          saveHeardFrom();
        }
      }
      if (name === "sources" && intro) s.sourcesChosen = s.picked.size > 0;
      if (name === "sources" && !intro && s.picked.size && !s.sourcesSaved) await createWallets();
      if (name === "history") loadInsight();
      if (name === "privacy") {
        localStorage.setItem(PRIVACY_KEY, s.hideBalances ? "1" : "0");
        if (!intro) await refreshPlan();
      }
      if (s.step === STEPS.length - 1) {
        if (intro) {
          saveIntro({ finished: true });
          onFinish?.();
        } else {
          finishOnboarding(getState().user);
        }
        return;
      }
      go(1);
    } catch (err) {
      showToast(err?.message || "Something didn't go through. You can continue and fix it later.");
      if (nextBtn) nextBtn.disabled = false;
    }
  }

  // Sent once; the API keeps the first answer anyway.
  function saveHeardFrom() {
    if (intro || !s.heardFrom || s.heardSaved) return;
    s.heardSaved = true;
    const detail = s.heardDetail.trim();
    api
      .patch("/auth/me", { heard_from: s.heardFrom, ...(detail ? { heard_from_detail: detail.slice(0, 120) } : {}) })
      .catch(() => {
        s.heardSaved = false;
      });
  }

  async function applyIntroAnswers(a) {
    s.goal = a.goal || s.goal;
    s.heardFrom = a.heardFrom || s.heardFrom;
    s.heardDetail = a.heardDetail || "";
    if (a.picked?.length) s.picked = new Set(a.picked);
    const profile = {};
    if (a.goal) profile.onboarding_goal = a.goal;
    if (a.heardFrom) {
      profile.heard_from = a.heardFrom;
      if (a.heardDetail?.trim()) profile.heard_from_detail = a.heardDetail.trim().slice(0, 120);
    }
    // Each part on its own: one failing must not lose the others.
    if (Object.keys(profile).length) {
      await api.patch("/auth/me", profile).then(() => (s.heardSaved = true)).catch(() => {});
    }
    if (a.picked?.length) await createWallets().catch(() => {});
    if (a.grossMinor > 0) {
      s.payroll = await api.put("/budgets/payroll", { gross_minor: a.grossMinor }).catch(() => null);
    }
    clearIntro();
    refreshPlan().catch(() => {});
  }

  async function createWallets() {
    const existing = await api.get("/accounts");
    const have = new Set((existing.accounts || []).map((a) => a.name.toLowerCase()));
    for (const name of s.picked) {
      if (have.has(name.toLowerCase())) continue;
      const src = SOURCES.find((x) => x.name === name);
      await api.post("/accounts", { name, kind: "asset", subtype: src.subtype });
    }
    s.sourcesSaved = true;
    showToast(`${s.picked.size} wallet${s.picked.size === 1 ? "" : "s"} ready.`);
  }

  async function loadInsight() {
    s.insight = null;
    try {
      // New accounts are on the Pro trial, so all-time insights are available here. If not
      // (trial over), fall back to this month, which Free always has.
      let data;
      try {
        data = await api.get("/insights", { query: { granularity: "all" }, quietPlan: true, signal });
      } catch (err) {
        if (err?.status !== 402) throw err;
        data = await api.get("/insights", { signal });
      }
      const summary = data?.overview?.summary || {};
      const cats = (data?.categories || []).filter((c) => !/uncategori[sz]ed/i.test(c.name));
      const count = (data?.categories || []).reduce((n, c) => n + (c.count || 0), 0);
      s.insight = {
        fees: Number(summary.fees_minor || 0),
        spent: Number(summary.expenses_minor || 0),
        topName: cats[0]?.name || null,
        topMinor: Number(cats[0]?.minor || 0),
        count,
      };
    } catch (err) {
      if (isAbort(err)) return;
      s.insight = { fees: 0, spent: 0, topName: null, topMinor: 0, count: 0 };
    }
    if (STEPS[s.step] === "insight" || STEPS[s.step] === "budget") draw();
  }

  function pollJob() {
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      try {
        const latest = await api.get(`/import/jobs/${encodeURIComponent(s.job.job_id)}`, { signal });
        s.job = latest;
        if (latest.status === "done") {
          clearInterval(pollTimer);
          const r = latest.result || {};
          s.importSummary = `Imported ${r.imported ?? 0} entries into ${r.account_name || "your wallet"}.`;
          showToast(s.importSummary);
          loadInsight();
        } else if (latest.status === "failed") {
          clearInterval(pollTimer);
          s.importSummary = latest.error || "That statement could not be read.";
        }
        if (STEPS[s.step] === "history") draw();
      } catch (err) {
        if (isAbort(err)) clearInterval(pollTimer);
      }
    }, 2000);
  }

  function bind() {
    outlet.querySelectorAll("[data-nav]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const nav = btn.dataset.nav;
        if (nav === "back") go(-1);
        else if (nav === "skip") {
          if (STEPS[s.step] === "history") loadInsight();
          if (STEPS[s.step] === "goal") saveHeardFrom();
          go(1);
        } else onNext();
      }),
    );

    outlet.querySelectorAll("[data-heard]").forEach((btn) =>
      btn.addEventListener("click", () => {
        s.heardFrom = s.heardFrom === btn.dataset.heard ? null : btn.dataset.heard;
        s.heardDetail = "";
        draw();
        outlet.querySelector("#ob-heard-detail")?.focus();
      }),
    );
    // Typing must not redraw (it would drop focus), so only the state is updated.
    outlet.querySelector("#ob-heard-detail")?.addEventListener("input", (e) => {
      s.heardDetail = e.target.value;
    });

    outlet.querySelectorAll("[data-goal]").forEach((btn) =>
      btn.addEventListener("click", () => {
        s.goal = btn.dataset.goal;
        draw();
      }),
    );

    outlet.querySelectorAll("[data-source]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const name = btn.dataset.source;
        if (s.picked.has(name)) s.picked.delete(name);
        else s.picked.add(name);
        s.sourcesSaved = false;
        draw();
      }),
    );

    const fileInput = outlet.querySelector("#ob-statement");
    fileInput?.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      outlet.querySelector("#ob-statement-label").textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
      outlet.querySelector("#ob-pdf-extra").hidden = false;
      outlet.querySelector("#ob-pdf-btn").hidden = false;
    });

    outlet.querySelector("#ob-pdf-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = fileInput?.files?.[0];
      if (!file) return;
      const btn = outlet.querySelector("#ob-pdf-btn");
      btn.disabled = true;
      btn.textContent = "Uploading…";
      const fd = new FormData();
      fd.append("file", file);
      fd.append("provider_key", "auto");
      const pw = e.target.elements.pdf_password?.value;
      if (pw) fd.append("password", pw);
      try {
        s.job = await api.upload("/import/statement", fd);
        s.importSummary = "";
        draw();
        pollJob();
      } catch (err) {
        showToast(err?.message || "Could not upload that PDF.");
        btn.disabled = false;
        btn.textContent = "Import statement";
      }
    });

    outlet.querySelector("#ob-token-btn")?.addEventListener("click", async (e) => {
      e.target.disabled = true;
      try {
        const res = await api.post("/auth/tokens", {
          name: `Sync Key ${new Date().toISOString().slice(0, 10)}`,
          scope: "ingest",
        });
        s.token = res.token;
        draw();
      } catch (err) {
        showToast(err?.message || "Could not create a sync key.");
        e.target.disabled = false;
      }
    });

    outlet.querySelector("#ob-copy")?.addEventListener("click", async (e) => {
      try {
        await navigator.clipboard.writeText(s.token);
        e.target.textContent = "Copied";
      } catch {
        showToast("Select the key and copy it manually.");
      }
    });

    outlet.querySelector("#ob-gross")?.addEventListener("input", (e) => {
      const minor = toMinor(e.target.value || "");
      s.grossMinor = minor && minor > 0 ? minor : null;
    });

    outlet.querySelector("#ob-pay-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const minor = toMinor(e.target.elements.gross_kes?.value || "");
      if (!minor || minor <= 0) {
        showToast("Enter your monthly gross in KES.");
        return;
      }
      const btn = e.target.querySelector("button");
      btn.disabled = true;
      try {
        s.payroll = await api.put("/budgets/payroll", { gross_minor: minor });
        draw();
      } catch (err) {
        showToast(err?.message || "Could not calculate that.");
        btn.disabled = false;
      }
    });

    const catSelect = outlet.querySelector("#ob-budget-cat");
    if (catSelect) {
      api
        .get("/accounts", { signal })
        .then((res) => {
          const cats = (res.accounts || []).filter((a) => a.kind === "expense" && !/uncategori[sz]ed|fees/i.test(a.name));
          for (const c of cats) {
            const opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            if (c.name === s.insight?.topName) opt.selected = true;
            catSelect.append(opt);
          }
        })
        .catch(() => {});
    }

    outlet.querySelector("#ob-budget-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = e.target.elements.category_id.value;
      const limit = toMinor(e.target.elements.limit_kes.value || "");
      if (!id || !limit || limit <= 0) {
        showToast("Pick a category and a monthly amount.");
        return;
      }
      try {
        await api.put(`/budgets/${encodeURIComponent(id)}`, { limit_minor: limit });
        s.budgetSaved = true;
        draw();
      } catch (err) {
        if (err?.status !== 402) showToast(err?.message || "Could not save that budget.");
      }
    });

    outlet.querySelector("#ob-hide")?.addEventListener("change", (e) => {
      s.hideBalances = e.target.checked;
    });

    outlet.querySelectorAll(".plan-price").forEach((btn) =>
      btn.addEventListener("click", () => {
        s.selectedPlan = btn.dataset.plan;
        draw();
      }),
    );
    outlet.querySelector("#ob-see-plans")?.addEventListener("click", () => openPlanSheet());
  }

  function draw() {
    setHTML(outlet, views[STEPS[s.step]]());
    bind();
  }

  if (applyAnswers) {
    setHTML(
      outlet,
      html`
        <div class="welcome-screen onboard-screen">
          <div class="welcome-card onboard-flow">
            <div class="onboard-body onboard-applying" role="status">
              <span class="tour-kicker">One moment</span>
              <h1 class="welcome-title tour-title">Setting up your account…</h1>
              <p class="welcome-subtitle">Creating your wallets and saving your answers.</p>
            </div>
          </div>
        </div>
      `,
    );
    applyIntroAnswers(finished).finally(draw);
  } else {
    draw();
  }
}
