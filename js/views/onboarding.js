// First-run onboarding: nine short steps that end with the person seeing something true about
// their own money, then their Pro trial. Every step after the goal can be skipped; nothing
// here blocks the app. The trial itself started at sign-up (server side, no card).
//
// 1 Welcome · 2 Goal · 3 Money sources · 4 History · 5 First insight · 6 Salary
// 7 First budget · 8 Privacy · 9 Your plan
import { html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { formatKES, toMinor } from "../lib/money.js";
import { featureTable, openPlanSheet, priceCards } from "../components/plan-sheet.js";
import { planState, refreshPlan } from "../lib/plan.js";

const STEPS = ["welcome", "goal", "sources", "history", "insight", "salary", "budget", "privacy", "plan"];
const PRIVACY_KEY = "synchela_hide_balances";

const GOALS = [
  { id: "fees", title: "Stop fee leaks", desc: "See every M-Pesa and bank charge, and what they add up to." },
  { id: "budget", title: "Stick to a budget", desc: "Set limits per category and watch them fill up." },
  { id: "salary", title: "Track my salary", desc: "Net pay after PAYE, SHIF, NSSF and the Housing Levy." },
  { id: "overview", title: "See everything in one place", desc: "Every wallet, bank and MMF in one ledger." },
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

export function render(outlet, { signal } = {}) {
  const user = getState().user;
  const firstName = (user?.display_name || "there").split(/\s+/)[0];

  const s = {
    step: 0,
    goal: user?.onboarding?.goal || null,
    picked: new Set(["M-Pesa"]),
    sourcesSaved: false,
    job: null, // statement import job
    importSummary: "",
    token: "",
    insight: null, // { fees, spent, topName, topMinor, topId, count }
    payroll: null,
    budgetSaved: false,
    hideBalances: localStorage.getItem(PRIVACY_KEY) === "1",
    selectedPlan: "yearly",
    heardFrom: user?.onboarding?.heard_from || null,
    heardDetail: "",
    heardSaved: Boolean(user?.onboarding?.heard_from),
  };
  let pollTimer = null;
  signal?.addEventListener("abort", () => clearInterval(pollTimer));

  const go = (delta) => {
    s.step = Math.max(0, Math.min(STEPS.length - 1, s.step + delta));
    draw();
    outlet.scrollIntoView?.({ block: "start" });
  };

  function frame(body, { next = "Continue", skip = false, back = true } = {}) {
    return html`
      <div class="onboard-shell">
        <div class="onboard-card">
          <ol class="onboard-progress" aria-label="Step ${s.step + 1} of ${STEPS.length}">
            ${STEPS.map(
              (_, i) => html`<li data-state="${i < s.step ? "done" : i === s.step ? "current" : "todo"}"></li>`,
            )}
          </ol>
          ${body}
          <footer class="onboard-nav">
            ${back && s.step > 0 ? html`<button type="button" class="btn btn-soft" data-nav="back">Back</button>` : ""}
            ${skip ? html`<button type="button" class="btn btn-ghost" data-nav="skip">Skip</button>` : ""}
            <button type="button" class="btn btn-primary onboard-next" data-nav="next">${next}</button>
          </footer>
        </div>
      </div>
    `;
  }

  // ---- steps -----------------------------------------------------------------------------
  const views = {
    welcome: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">Karibu, ${firstName}</span>
            <h1 class="onboard-title">Every shilling, every wallet, one ledger.</h1>
            <p class="onboard-sub">Two minutes of setup and SyncHela starts working for you.</p>
          </header>
          <ul class="onboard-points">
            <li>
              <strong>Your SMS become your bookkeeping</strong>
              <span>M-Pesa, bank and MMF messages are read and filed for you, fees included.</span>
            </li>
            <li>
              <strong>Statements fill in the past</strong>
              <span>Drop in an M-Pesa or bank PDF and years of history appear in your ledger.</span>
            </li>
            <li>
              <strong>Private by design</strong>
              <span>Statements are parsed in memory and never kept. Your data is never sold.</span>
            </li>
          </ul>
        `,
        { next: "Let's set up", back: false },
      ),

    goal: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">Your goal</span>
            <h1 class="onboard-title">What do you want SyncHela to do for you?</h1>
            <p class="onboard-sub">We'll put that first. You get everything either way.</p>
          </header>
          <div class="onboard-choices" role="radiogroup" aria-label="Your goal">
            ${GOALS.map(
              (g) => html`
                <button type="button" class="onboard-choice" role="radio" data-goal="${g.id}"
                  aria-checked="${s.goal === g.id ? "true" : "false"}">
                  <strong>${g.title}</strong>
                  <span>${g.desc}</span>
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
            <span class="onboard-step">Your money</span>
            <h1 class="onboard-title">Where does your money live?</h1>
            <p class="onboard-sub">Tap every one you use. We'll create a wallet for each.</p>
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
        { next: s.picked.size ? `Create ${s.picked.size} wallet${s.picked.size === 1 ? "" : "s"}` : "Continue", skip: true },
      ),

    history: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">Your history</span>
            <h1 class="onboard-title">Bring in what already happened.</h1>
            <p class="onboard-sub">Do one now or both later from Import and Settings.</p>
          </header>
          <section class="onboard-option">
            <h2 class="onboard-option-title">Upload a statement PDF</h2>
            <p class="onboard-option-desc">M-Pesa, Equity, Co-op, KCB or Etica. Password-protected PDFs work: enter your ID number or PIN.</p>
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
            <h2 class="onboard-option-title">Forward new SMS automatically</h2>
            <p class="onboard-option-desc">
              Create a sync key and paste it into an SMS forwarder on your Android phone. New M-Pesa and bank
              messages then land in your ledger by themselves. Message bodies are parsed and discarded.
            </p>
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
      const body = !i
        ? html`
            <div class="onboard-insight onboard-insight--empty">
              <p>Loading what we found…</p>
            </div>
          `
        : i.count === 0
          ? html`
              <div class="onboard-insight onboard-insight--empty">
                <strong>Nothing to show yet, and that's fine.</strong>
                <p>As soon as a statement or your first forwarded SMS arrives, Home will show where your money went, what fees cost you, and your biggest categories.</p>
              </div>
            `
          : html`
              <div class="onboard-insight">
                ${i.fees > 0
                  ? html`<p class="onboard-insight-big">You've paid <strong class="num">${formatKES(i.fees, { cents: false })}</strong> in transaction fees.</p>`
                  : ""}
                <p>You spent <strong class="num">${formatKES(i.spent, { cents: false })}</strong> across ${i.count} transactions.</p>
                ${i.topName
                  ? html`<p>Your biggest category is <strong>${i.topName}</strong> at <strong class="num">${formatKES(i.topMinor, { cents: false })}</strong>.</p>`
                  : ""}
              </div>
            `;
      return frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">What we found</span>
            <h1 class="onboard-title">${i?.count ? "Here's your money, at a glance." : "You're ready for your first data."}</h1>
          </header>
          ${body}
        `,
      );
    },

    salary: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">Salary · optional</span>
            <h1 class="onboard-title">Know your real take-home pay.</h1>
            <p class="onboard-sub">Enter your monthly gross. We'll work out PAYE, SHIF, NSSF and the Housing Levy for 2026.</p>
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
        { skip: !s.payroll },
      ),

    budget: () => {
      const top = s.insight?.topName;
      return frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">First budget · optional</span>
            <h1 class="onboard-title">${top ? `Set a monthly limit for ${top}.` : "Set your first monthly limit."}</h1>
            <p class="onboard-sub">One budget is enough to start. You'll see it fill up on Budgets.</p>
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
        { skip: !s.budgetSaved },
      );
    },

    privacy: () =>
      frame(
        html`
          <header class="onboard-head">
            <span class="onboard-step">Privacy</span>
            <h1 class="onboard-title">Your money stays yours.</h1>
          </header>
          <ul class="onboard-points">
            <li><strong>Statements are never stored</strong><span>PDFs are parsed in memory and discarded.</span></li>
            <li><strong>SMS bodies are discarded</strong><span>We keep the transaction, not the message.</span></li>
            <li><strong>Nothing is sold or shared</strong><span>No ads, no data brokers. Ever.</span></li>
            <li><strong>Auto sign-out</strong><span>After 15 minutes idle, so a borrowed laptop stays safe.</span></li>
          </ul>
          <label class="hub-row hub-row--pointer onboard-toggle">
            <span class="row-main">
              <span class="row-title">Hide balances on Home</span>
              <span class="row-meta">Mask totals when people are around. Change it anytime in Account.</span>
            </span>
            <input id="ob-hide" type="checkbox" class="hub-switch" ${s.hideBalances ? "checked" : ""}>
          </label>
        `,
      ),

    plan: () => {
      const plan = planState();
      const days = plan?.trial_days_left ?? 30;
      return frame(
        html`
          <header class="onboard-head">
            <span class="pro-badge">PRO TRIAL</span>
            <h1 class="onboard-title">Your ${days} days of Pro have started.</h1>
            <p class="onboard-sub">No card, nothing to cancel. When the trial ends you move to Free and keep all your data.</p>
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
        api.patch("/auth/me", { onboarding_goal: s.goal }).catch(() => {});
        saveHeardFrom();
      }
      if (name === "sources" && s.picked.size && !s.sourcesSaved) await createWallets();
      if (name === "history") loadInsight();
      if (name === "privacy") {
        localStorage.setItem(PRIVACY_KEY, s.hideBalances ? "1" : "0");
        await refreshPlan();
      }
      if (name === "plan") {
        finishOnboarding(getState().user);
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
    if (!s.heardFrom || s.heardSaved) return;
    s.heardSaved = true;
    const detail = s.heardDetail.trim();
    api
      .patch("/auth/me", { heard_from: s.heardFrom, ...(detail ? { heard_from_detail: detail.slice(0, 120) } : {}) })
      .catch(() => {
        s.heardSaved = false;
      });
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

  draw();
}
