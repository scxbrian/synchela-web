import { $, html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { signOut } from "../api/auth.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { icon } from "../components/icon.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong } from "../lib/dates.js";
import { openEntrySheet } from "../components/entry-sheet.js";
import { openLegalSheet } from "../components/legal-sheet.js";

const THEME_KEY = "ft-theme";

function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}

function currentTheme() {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function applyTheme(next) {
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* private browsing */
  }
  syncThemeColor();
}

function formatMismatchDate(iso) {
  if (!iso) return "";
  const day = String(iso).slice(0, 10);
  const timeMatch = String(iso).match(/T(\d{2}:\d{2})/);
  const dayLabel = formatDayLong(day);
  return timeMatch ? `${dayLabel} · ${timeMatch[1]}` : dayLabel;
}

function renderMismatchItem(m) {
  const title = m.title || (m.reference ? `Ref ${m.reference}` : "Synced message");
  const dateStr = formatMismatchDate(m.occurred_at);
  const refPart = m.reference ? ` · ${m.reference}` : "";
  const stepJump = Number(m.step_delta_minor || 0);
  const cumDelta = Number(m.delta_minor || 0);
  const badgeText = m.is_root_cause
    ? `Jump ${formatKES(stepJump, { sign: true })}`
    : `Carried ${formatKES(cumDelta, { sign: true })}`;

  const body = html`
    <div class="row-main">
      <span class="row-title">${title}</span>
      <span class="row-meta">${dateStr}${refPart}</span>
      <span class="row-meta">
        Ledger ${formatKES(m.expected_minor)} → Reported ${formatKES(m.reported_minor)} (${badgeText})
      </span>
      <span class="row-meta">
        <strong>Issue:</strong> ${m.reason || "Balance mismatch"}
      </span>
      <span class="row-meta">
        <strong>Fix:</strong> ${m.fix_hint || "Sync balance or import statement PDF."}
      </span>
    </div>
    ${m.transaction_id ? html`<span class="row-action" aria-hidden="true">${icon("chevron-right")}</span>` : ""}
  `;

  if (m.transaction_id) {
    return html`
      <li class="row" data-tx-id="${m.transaction_id}" style="cursor:pointer;">
        ${body}
      </li>
    `;
  }
  return html`<li class="row">${body}</li>`;
}

function reconciliationCard(reconcileData) {
  const flagged = (reconcileData?.providers || []).filter(
    (p) => Array.isArray(p.mismatches) && p.mismatches.length > 0,
  );
  if (flagged.length === 0) return "";

  const providerSections = flagged.map((p) => {
    const mismatches = p.mismatches;
    const latest = mismatches[mismatches.length - 1];
    const rootCount = mismatches.filter((m) => m.is_root_cause).length;
    const label = p.provider.toUpperCase();
    const delta = formatKES(latest.delta_minor, { sign: true });
    const reported = formatKES(latest.reported_minor);

    return html`
      <div class="stack" style="padding-top:var(--s-3);border-top:1px solid var(--line);">
        <div class="row" style="padding:0;">
          <div class="row-main">
            <span class="row-title">${label} · Reported ${reported}</span>
            <span class="row-meta">
              ${mismatches.length} ${mismatches.length === 1 ? "mismatch" : "mismatches"} (${rootCount} root ${rootCount === 1 ? "cause" : "causes"}) · net delta ${delta}
            </span>
          </div>
          <button
            type="button"
            class="chip-btn"
            data-sync-account-id="${p.account_id}"
            data-sync-provider="${label}"
            data-sync-balance-minor="${latest.reported_minor}"
          >
            Sync balance
          </button>
        </div>

        <ul class="rows" style="max-height:22rem;overflow-y:auto;padding-right:var(--s-1);">
          ${mismatches.map(renderMismatchItem)}
        </ul>
      </div>
    `;
  });

  return html`
    <section class="notice" data-tone="warn" aria-label="Balance discrepancy">
      <div class="stack">
        <div>
          <p class="notice-title">Balance discrepancy detected</p>
          <p class="notice-body">
            Review every mismatch below to see where your ledger diverged, open any entry to inspect it, import a PDF statement to fill missing history, or sync directly to the latest reported balance.
          </p>
        </div>

        ${providerSections}

        <div class="chips">
          ${flagged.length > 1
            ? html`
                <button type="button" id="reconcile-sync-all-btn" class="btn btn-primary">
                  Sync all (${flagged.length})
                </button>
              `
            : ""}
          <a href="#import" class="btn btn-soft">Import statement PDF</a>
        </div>
      </div>
    </section>
  `;
}

function openDangerConfirmSheet({
  title,
  description,
  keyword,
  actionLabel,
  showKeepStructureOption = false,
  onConfirm,
}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="legal-sheet">
        <div class="legal-sheet-head">
          <div>
            <h2 class="legal-sheet-title">${title}</h2>
            <p class="legal-sheet-meta">Confirmation required</p>
          </div>
          <button type="button" id="danger-sheet-cancel" class="sheet-close">Cancel</button>
        </div>

        <div class="legal-sheet-body">
          <p>${description}</p>

          ${showKeepStructureOption
            ? html`
                <label class="ref-consent-row" style="margin:12px 0;">
                  <input type="checkbox" id="keep-structure-box" checked />
                  <span>Keep my accounts (M-Pesa, Bank, MMF) and custom categories—only wipe transactions, import history, and reset balances to KES 0.</span>
                </label>
              `
            : ""}

          <label class="ref-field" style="margin-top:12px;">
            <span>Type <strong>${keyword}</strong> to confirm</span>
            <input
              id="danger-confirm-input"
              class="ref-input"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="${keyword}"
            />
          </label>

          <button
            type="button"
            id="danger-confirm-submit"
            class="btn btn-danger btn-block"
            style="margin-top:16px;"
            disabled
          >
            ${actionLabel}
          </button>
        </div>
      </div>
    `,
  );

  const input = sheet.querySelector("#danger-confirm-input");
  const submit = sheet.querySelector("#danger-confirm-submit");
  const keepBox = sheet.querySelector("#keep-structure-box");

  sheet.querySelector("#danger-sheet-cancel")?.addEventListener("click", () => sheet.close());

  input?.addEventListener("input", () => {
    const matches = input.value.trim().toUpperCase() === keyword;
    if (submit) submit.disabled = !matches;
  });

  submit?.addEventListener("click", async () => {
    submit.disabled = true;
    submit.textContent = "Processing…";
    try {
      await onConfirm({ keepStructure: Boolean(keepBox?.checked) });
      sheet.close();
    } catch (err) {
      showToast(err?.message || "Action failed.");
      submit.disabled = false;
      submit.textContent = actionLabel;
    }
  });

  if (!sheet.open) sheet.showModal();
  input?.focus();
}

export async function render(outlet, { signal } = {}) {
  const isDark = currentTheme() === "dark";

  let reconcileData = null;
  try {
    reconcileData = await api.get("/reconcile", { signal });
  } catch (err) {
    if (isAbort(err)) return;
    reconcileData = null;
  }
  if (signal?.aborted) return;

  window.dispatchEvent(new Event("reconcile:updated"));

  setHTML(
    outlet,
    html`
      <div class="stack">
        <header class="tx-topbar">
          <div class="tx-topbar-left">
            <button type="button" id="settings-back-btn" class="tx-ghost-btn" aria-label="Back to account">←</button>
            <div>
              <h2 class="tx-topbar-title">Settings &amp; Privacy</h2>
              <p class="eyebrow">Preferences, balance sync, data reset, and legal policies</p>
            </div>
          </div>
        </header>

        ${reconciliationCard(reconcileData)}

        <section class="card" aria-label="Appearance settings">
          <div class="card-head">
            <h2 class="card-title">Appearance</h2>
            <span class="eyebrow" id="theme-state-label">${isDark ? "Dark mode" : "Light mode"}</span>
          </div>
          <div class="account-row">
            <div>
              <strong>Theme</strong>
              <p class="eyebrow">Switch between crisp light mode and dark mode.</p>
            </div>
            <button
              type="button"
              id="account-theme-btn"
              class="theme-circle-btn"
              aria-label="${isDark ? "Switch to light mode" : "Switch to dark mode"}"
              aria-pressed="${isDark ? "true" : "false"}"
              title="${isDark ? "Switch to Light" : "Switch to Dark"}"
            >
              ${icon("contrast")}
            </button>
          </div>
        </section>

        <section class="card" aria-label="Sync and tools">
          <div class="card-head">
            <h2 class="card-title">Sync &amp; Ingestion</h2>
          </div>
          <div class="stack">
            <button type="button" id="settings-add-btn" class="btn btn-primary btn-block">
              ${icon("plus")}
              <span>Add Entry or Import PDF</span>
            </button>
            <a href="#onboarding" class="btn btn-soft btn-block">SMS Token &amp; Forwarder Setup</a>
          </div>
        </section>

        <section class="card" aria-label="Data and legal">
          <div class="card-head">
            <h2 class="card-title">Data &amp; Legal</h2>
          </div>
          <p class="eyebrow" style="margin-bottom:var(--s-3);">
            Kenya Data Protection Act, 2019 · Export your records or review SCX Labs policies
          </p>
          <div class="stack">
            <button type="button" id="export-ledger-btn" class="btn btn-soft btn-block">
              Export Ledger Backup (JSON)
            </button>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2);">
              <button type="button" id="settings-terms-btn" class="btn btn-soft">Terms of Service</button>
              <button type="button" id="settings-privacy-btn" class="btn btn-soft">Privacy Policy</button>
            </div>
          </div>
        </section>

        <section class="card" aria-label="Privacy and session">
          <div class="card-head">
            <h2 class="card-title">Session &amp; Danger Zone</h2>
          </div>
          <p class="eyebrow" style="margin-bottom:var(--s-3);">
            Argon2id session · Zero-retention SMS parsing · Auto sign-out after 15 minutes idle
          </p>
          <div class="stack">
            <button type="button" id="account-logout-btn" class="btn btn-soft btn-block">Log out</button>
            <button type="button" id="ledger-reset-btn" class="btn btn-soft btn-block" style="color:var(--neg-ink);">
              Reset Financial Data (Keep Account)
            </button>
            <button type="button" id="account-delete-btn" class="btn btn-danger btn-block">
              Delete Account Permanently
            </button>
          </div>
        </section>
      </div>
    `,
  );

  const themeBtn = outlet.querySelector("#account-theme-btn");
  const themeLabel = outlet.querySelector("#theme-state-label");
  const logoutBtn = outlet.querySelector("#account-logout-btn");
  const exportBtn = outlet.querySelector("#export-ledger-btn");
  const resetBtn = outlet.querySelector("#ledger-reset-btn");
  const deleteBtn = outlet.querySelector("#account-delete-btn");

  outlet.querySelector("#settings-add-btn")?.addEventListener("click", () => {
    openEntrySheet();
  });

  outlet.querySelector("#settings-terms-btn")?.addEventListener("click", () => {
    openLegalSheet("terms");
  });

  outlet.querySelector("#settings-privacy-btn")?.addEventListener("click", () => {
    openLegalSheet("privacy");
  });

  outlet.querySelector("#settings-back-btn")?.addEventListener("click", () => {
    if (window.history.length > 1) window.history.back();
    else location.hash = "#account";
  });

  outlet.addEventListener("click", (event) => {
    if (event.target.closest("button, a")) return;
    const row = event.target.closest("[data-tx-id]");
    if (!row) return;
    location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  });

  async function syncProviderBalance(accountId, providerLabel, balanceMinor) {
    await api.post(`/accounts/${encodeURIComponent(accountId)}/balance`, {
      balance_minor: Number(balanceMinor),
    });
    showToast(`${providerLabel} synced to ${formatKES(Number(balanceMinor))}.`);
    await render(outlet, { signal });
  }

  outlet.querySelectorAll("[data-sync-account-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const { syncAccountId, syncProvider, syncBalanceMinor } = btn.dataset;
      btn.disabled = true;
      btn.textContent = "Syncing…";
      try {
        await syncProviderBalance(syncAccountId, syncProvider, syncBalanceMinor);
      } catch (err) {
        showToast(err?.message || `Could not sync ${syncProvider}.`);
        btn.disabled = false;
        btn.textContent = "Sync balance";
      }
    });
  });

  outlet.querySelector("#reconcile-sync-all-btn")?.addEventListener("click", async (e) => {
    const syncAllBtn = e.currentTarget;
    const targets = [...outlet.querySelectorAll("[data-sync-account-id]")];
    syncAllBtn.disabled = true;
    syncAllBtn.textContent = "Syncing all…";
    try {
      for (const btn of targets) {
        await api.post(`/accounts/${encodeURIComponent(btn.dataset.syncAccountId)}/balance`, {
          balance_minor: Number(btn.dataset.syncBalanceMinor),
        });
      }
      showToast("All account balances synced.");
      await render(outlet, { signal });
    } catch (err) {
      showToast(err?.message || "Could not sync all balances.");
      syncAllBtn.disabled = false;
      syncAllBtn.textContent = `Sync all (${targets.length})`;
    }
  });

  themeBtn?.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    applyTheme(next);
    const nowDark = next === "dark";
    themeBtn.setAttribute("aria-pressed", nowDark ? "true" : "false");
    themeBtn.setAttribute("aria-label", nowDark ? "Switch to light mode" : "Switch to dark mode");
    themeBtn.title = nowDark ? "Switch to Light" : "Switch to Dark";
    if (themeLabel) themeLabel.textContent = nowDark ? "Dark mode" : "Light mode";
    showToast(nowDark ? "Dark mode enabled." : "Light mode enabled.");
  });

  exportBtn?.addEventListener("click", async () => {
    exportBtn.disabled = true;
    exportBtn.textContent = "Preparing backup…";
    try {
      const [accounts, transactions] = await Promise.all([
        api.get("/accounts").catch(() => []),
        api.get("/transactions?limit=5000").catch(() => []),
      ]);
      const payload = {
        exported_at: new Date().toISOString(),
        app: "SyncHela",
        user: getState().user?.email || null,
        accounts,
        transactions,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `synchela-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Ledger backup downloaded.");
    } catch (err) {
      showToast(err?.message || "Could not export ledger.");
    } finally {
      exportBtn.disabled = false;
      exportBtn.textContent = "Export Ledger Backup (JSON)";
    }
  });

  logoutBtn?.addEventListener("click", async () => {
    logoutBtn.disabled = true;
    logoutBtn.textContent = "Logging out…";
    try {
      await signOut();
      setState({ user: null });
    } catch (err) {
      showToast(err?.message || "Could not log out.");
      logoutBtn.disabled = false;
      logoutBtn.textContent = "Log out";
    }
  });

  resetBtn?.addEventListener("click", () => {
    openDangerConfirmSheet({
      title: "Reset Financial Data",
      description:
        "This permanently deletes all transactions, double-entry lines, budgets, and import logs so you can redo clean statement uploads. Your email, login, and SMS forwarder token will remain intact.",
      keyword: "RESET",
      actionLabel: "Wipe Financial Data",
      showKeepStructureOption: true,
      onConfirm: async ({ keepStructure }) => {
        await api.post("/ledger/reset", { keep_structure: keepStructure });
        window.dispatchEvent(new Event("reconcile:updated"));
        showToast("Financial data cleared. Ready for fresh uploads.");
        location.hash = "#import";
      },
    });
  });

  deleteBtn?.addEventListener("click", () => {
    openDangerConfirmSheet({
      title: "Delete Account Permanently",
      description:
        "This permanently deletes your SyncHela profile, login credentials, SMS forwarder key, and all financial records. This action cannot be undone.",
      keyword: "DELETE",
      actionLabel: "Delete Account Forever",
      onConfirm: async () => {
        await api.delete("/auth/me");
        showToast("Account deleted.");
        setState({ user: null });
      },
    });
  });
}