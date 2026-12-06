import { html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { signOut } from "../api/auth.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { icon } from "../components/icon.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong } from "../lib/dates.js";
import { openEntrySheet } from "../components/entry-sheet.js";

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
              <p class="eyebrow">Preferences, balance sync, and session controls</p>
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
            <h2 class="card-title">Sync &amp; Tools</h2>
          </div>
          <div class="stack">
            <button type="button" id="settings-add-btn" class="btn btn-primary btn-block">
              ${icon("plus")}
              <span>Add Entry or Import PDF</span>
            </button>
            <a href="#onboarding" class="btn btn-soft btn-block">SMS Token &amp; Forwarder Setup</a>
          </div>
        </section>

        <section class="card" aria-label="Privacy and session">
          <div class="card-head">
            <h2 class="card-title">Privacy &amp; Session</h2>
          </div>
          <p class="eyebrow" style="margin-bottom:var(--s-3);">
            Argon2id session · Zero-retention SMS parsing · Auto sign-out after 15 minutes idle
          </p>
          <div class="stack">
            <button type="button" id="account-logout-btn" class="btn btn-soft btn-block">Log out</button>
            <button type="button" id="account-delete-btn" class="btn btn-danger btn-block">Delete account</button>
          </div>
        </section>
      </div>
    `,
  );

  const themeBtn = outlet.querySelector("#account-theme-btn");
  const themeLabel = outlet.querySelector("#theme-state-label");
  const logoutBtn = outlet.querySelector("#account-logout-btn");
  const deleteBtn = outlet.querySelector("#account-delete-btn");

  outlet.querySelector("#settings-add-btn")?.addEventListener("click", () => {
    openEntrySheet();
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

  deleteBtn?.addEventListener("click", async () => {
    const confirmed = window.confirm(
      "Permanently delete your account and all ledger entries? This cannot be undone.",
    );
    if (!confirmed) return;

    deleteBtn.disabled = true;
    deleteBtn.textContent = "Deleting account…";
    try {
      await api.delete("/auth/me");
      showToast("Account deleted.");
      setState({ user: null });
    } catch (err) {
      showToast(err?.message || "Could not delete account.");
      deleteBtn.disabled = false;
      deleteBtn.textContent = "Delete account";
    }
  });
}