// What Settings used to hold, now shown inside You (views/account.js): the balance-mismatch
// card and its sync buttons, the ledger export, and the reset sheet.
import { $, html, setHTML } from "../lib/dom.js";
import { api } from "../api/client.js";
import { getState } from "../state.js";
import { showToast } from "../components/toast.js";
import { icon } from "../components/icon.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong } from "../lib/dates.js";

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
      <span class="row-meta"><strong>Issue:</strong> ${m.reason || "Balance mismatch"}</span>
      <span class="row-meta"><strong>Fix:</strong> ${m.fix_hint || "Sync balance or import statement PDF."}</span>
    </div>
    ${m.transaction_id ? html`<span class="row-action" aria-hidden="true">${icon("chevron-right")}</span>` : ""}
  `;

  if (m.transaction_id) {
    return html`<li class="row row--pointer" data-tx-id="${m.transaction_id}">${body}</li>`;
  }
  return html`<li class="row">${body}</li>`;
}

export function reconciliationCard(reconcileData) {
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
      <div class="stack stack--divider-top">
        <div class="row row--flush">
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

        <ul class="rows rows--scroll">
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
            Review mismatches below, import a PDF statement to fill missing history, or sync directly to the latest reported balance.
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

export function openResetDataSheet({ onConfirm }) {
  const sheet = $("#sheet");
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="legal-sheet">
        <div class="legal-sheet-head">
          <div>
            <h2 class="legal-sheet-title">Reset financial data</h2>
            <p class="legal-sheet-meta">Keep account · Wipe ledger</p>
          </div>
          <button type="button" id="reset-sheet-cancel" class="sheet-close">Cancel</button>
        </div>

        <div class="legal-sheet-body">
          <p>
            This permanently deletes all your transactions, import history and salary details (Net Pay and
            deductions), so you can start clean with fresh uploads. Your <strong>account, login and SMS forwarder
            token</strong> stay.
          </p>

          <label class="ref-consent-row ref-consent-row--spaced">
            <input type="checkbox" id="keep-structure-box" checked />
            <span>Keep my accounts (M-Pesa, Bank, MMF), categories, rules and budgets. Only the money goes; balances return to KES 0.</span>
          </label>

          <label class="ref-field ref-field--mt12">
            <span>Type <strong>RESET</strong> to confirm</span>
            <input
              id="reset-confirm-input"
              class="ref-input"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="RESET"
            />
          </label>

          <button
            type="button"
            id="reset-confirm-submit"
            class="btn btn-danger btn-block mt16"
            disabled
          >
            Wipe financial data
          </button>
        </div>
      </div>
    `,
  );

  const input = sheet.querySelector("#reset-confirm-input");
  const submit = sheet.querySelector("#reset-confirm-submit");
  const keepBox = sheet.querySelector("#keep-structure-box");

  sheet.querySelector("#reset-sheet-cancel")?.addEventListener("click", () => sheet.close());

  input?.addEventListener("input", () => {
    if (submit) submit.disabled = input.value.trim().toUpperCase() !== "RESET";
  });

  submit?.addEventListener("click", async () => {
    submit.disabled = true;
    submit.textContent = "Wiping data…";
    try {
      await onConfirm({ keepStructure: Boolean(keepBox?.checked) });
      sheet.close();
    } catch (err) {
      showToast(err?.message || "Could not reset financial data.");
      submit.disabled = false;
      submit.textContent = "Wipe financial data";
    }
  });

  if (!sheet.open) sheet.showModal();
  input?.focus();
}

/** The "Sync balance" buttons on the mismatch card. [rerender] redraws the screen after. */
export function wireReconcile(outlet, rerender) {
  outlet.querySelectorAll("[data-sync-account-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const { syncAccountId, syncProvider, syncBalanceMinor } = btn.dataset;
      btn.disabled = true;
      btn.textContent = "Syncing…";
      try {
        await api.post(`/accounts/${encodeURIComponent(syncAccountId)}/balance`, {
          balance_minor: Number(syncBalanceMinor),
        });
        showToast(`${syncProvider} synced to ${formatKES(Number(syncBalanceMinor))}.`);
        await rerender();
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
      await rerender();
    } catch (err) {
      showToast(err?.message || "Could not sync all balances.");
      syncAllBtn.disabled = false;
      syncAllBtn.textContent = `Sync all (${targets.length})`;
    }
  });

}

/** Downloads every account and transaction as JSON. */
export async function exportLedger(exportBtn, exportTitle) {
  exportBtn.disabled = true;
  if (exportTitle) exportTitle.textContent = "Preparing backup…";
  try {
    // The server serves at most 200 a page. Asking for 5,000 at once was refused, and the
    // .catch(() => []) then saved backups with no transactions in them. Walk the pages.
    const accounts = (await api.get("/accounts"))?.accounts || [];
    const transactions = [];
    for (let offset = 0; offset <= 200000; offset += 200) {
      const page = await api.get("/transactions", {
        query: { granularity: "all", all_time: "true", limit: 200, offset },
        timeoutMs: 30000,
      });
      const rows = page?.transactions || [];
      transactions.push(...rows);
      if (exportTitle) exportTitle.textContent = `Preparing backup… ${transactions.length} entries`;
      if (rows.length < 200) break;
    }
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
    if (exportTitle) exportTitle.textContent = "Export ledger backup";
  }
}
