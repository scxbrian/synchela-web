// Accounts: choose which wallets SyncHela tracks, and add new ones.
// Switching one off hides it (DELETE /accounts/{id}, the server's archive): it leaves Home,
// totals, insights, budgets and lists, and so do its transactions. Nothing is deleted;
// switching it on (POST /accounts/{id}/restore) brings everything back.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { icon } from "../components/icon.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

const TYPES = [
  // [subtype, label, kind, icon]
  ["mpesa", "M-Pesa or mobile money", "asset", "phone"],
  ["bank", "Bank account", "asset", "bank"],
  ["cash", "Cash", "asset", "cash"],
  ["mmf", "Money market fund (MMF)", "asset", "piggy"],
  ["savings", "Savings (M-Shwari…)", "asset", "piggy"],
  // Holdings: valued by hand on Wealth.
  ["sacco", "SACCO deposits", "asset", "piggy"],
  ["chama", "Chama", "asset", "piggy"],
  ["shares", "Shares (NSE, Ziidi Trader…)", "asset", "chart"],
  ["bond", "Treasury bill or bond", "asset", "bank"],
  ["pension", "Pension", "asset", "piggy"],
  ["policy", "Insurance policy with cash value", "asset", "health"],
  ["property", "Land or property", "asset", "home"],
  ["investment", "Other investment", "asset", "chart"],
  ["card", "Credit card", "liability", "card"],
  ["loan", "Loan (Fuliza, bank loan…)", "liability", "card"],
];
const typeOf = (subtype) => TYPES.find(([s]) => s === (subtype || "").toLowerCase());

export function isWallet(acct) {
  // A loan from messages lives in Owed, not here (the server marks it debt).
  return (acct.kind === "asset" || acct.kind === "liability") && !acct.debt;
}

/** Hides or shows one wallet; resolves to the new state. Shared with the Home wallet sheet. */
export async function setWalletShown(acct, shown) {
  if (shown) await api.post(`/accounts/${encodeURIComponent(acct.id)}/restore`);
  else await api.del(`/accounts/${encodeURIComponent(acct.id)}`);
  window.dispatchEvent(new Event("reconcile:updated"));
  return shown;
}

// The currencies an account can hold (23 Dec 2026), as on the phone and the server's fx.SUPPORTED.
export const CURRENCIES = ["KES", "USD", "EUR", "GBP", "UGX", "TZS", "RWF", "ZAR", "AED", "INR", "CNY", "NGN"];

function openAddSheet(onAdded) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">Add an account</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <form id="wallet-add-form" class="stack form-stack--mt4" novalidate>
          <p id="wallet-add-err" class="form-error" role="alert" hidden></p>
          <label class="field">
            <span>Name</span>
            <input class="input" name="name" type="text" maxlength="60" placeholder="e.g. Equity Bank, Chama, Shop Till" required>
          </label>
          <label class="field">
            <span>Type</span>
            <select class="input" name="subtype">
              ${TYPES.map(([s, label]) => html`<option value="${s}">${label}</option>`)}
            </select>
          </label>
          <label class="field">
            <span>Currency</span>
            <select class="input" name="currency">
              ${CURRENCIES.map((c) => html`<option value="${c}">${c}</option>`)}
            </select>
          </label>
          <p class="field-hint" id="wallet-add-hint">Set its balance from Home once it's added.</p>
          <button type="submit" class="btn btn-primary btn-block">Add account</button>
        </form>
      </div>
    `,
  );
  const form = sheet.querySelector("#wallet-add-form");
  const err = sheet.querySelector("#wallet-add-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("input", () => { err.hidden = true; });
  form.currency.addEventListener("change", () => {
    const c = form.currency.value;
    sheet.querySelector("#wallet-add-hint").textContent = c === "KES"
      ? "Set its balance from Home once it's added."
      : `Its balance and payments are in ${c}. Home shows them in ${c} and adds them to your totals in KES at today's rate.`;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (!name) {
      err.textContent = "Give the account a name.";
      err.hidden = false;
      return;
    }
    const [subtype, , kind] = typeOf(form.subtype.value);
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const currency = form.currency.value;
      await api.post("/accounts", { name, kind, subtype, ...(currency !== "KES" && { currency }) });
      sheet.close();
      showToast(`${name} added.`);
      onAdded?.();
    } catch (error) {
      err.textContent = error?.message || "Could not add the account.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.showModal();
  form.name.focus();
}

export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);

  let wallets = [];
  let deleted = [];
  try {
    const res = await api.get("/accounts", { signal, query: { include_archived: "true" } });
    wallets = (res?.accounts || []).filter(isWallet);
    // Deleted by the person, so messages don't bring them back. Only an extra: never stops the page.
    deleted = (await api.get("/accounts/deleted", { signal }).catch(() => null))?.accounts || [];
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, notice({ title: "Couldn't load your accounts", body: error?.message || "Try again.", tone: "error" }));
    return;
  }
  wallets.sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
  const shown = wallets.filter((w) => !w.archived).length;

  setHTML(
    outlet,
    html`
      <div class="stack stack--gap4">
        <p class="field-hint wallets-intro">
          Choose what SyncHela tracks. A switched-off account leaves Home, totals, insights, budgets and
          your lists, with its transactions. Nothing is deleted: switch it back on any time.
        </p>
        <section class="card hub-menu" aria-label="Your accounts">
          ${wallets.length
            ? wallets.map((w) => {
                const t = typeOf(w.subtype);
                return html`
                  <label class="hub-row hub-row--pointer${w.archived ? " wallet-row--off" : ""}">
                    <span class="tile">${icon(t?.[3] || "wallet")}</span>
                    <span class="row-main">
                      <span class="row-title">${w.name}</span>
                      <span class="row-meta">${w.archived ? "Hidden · not counted" : t?.[1] || (w.kind === "liability" ? "Debt" : "Account")}</span>
                    </span>
                    ${w.archived ? "" : html`<a class="cat-icon-btn" aria-label="View ${w.name}" title="View"
                      href="#${w.kind === "liability" && (w.subtype || "").toLowerCase() === "loan" ? "loan" : "wallet"}/${encodeURIComponent(w.id)}">${icon("eye")}</a>`}
                    <input type="checkbox" class="hub-switch" data-wallet-id="${w.id}"
                      aria-label="Track ${w.name}" ${w.archived ? "" : "checked"}>
                  </label>
                `;
              })
            : html`<p class="hub-row row-meta">No accounts yet. Add one below, or import an M-Pesa or bank statement.</p>`}
        </section>
        <button type="button" id="wallet-add-btn" class="btn btn-primary btn-block">${icon("plus")} Add an account</button>
        ${deleted.length
          ? html`<section class="card hub-menu" aria-label="Deleted accounts">
              ${deleted.map((a, i) => html`
                <div class="hub-row wallet-row--off">
                  <span class="tile">${icon("trash")}</span>
                  <span class="row-main"><span class="row-title">${a.name}</span><span class="row-meta">Deleted · new messages are left out</span></span>
                  <button type="button" class="chip-btn" data-track-again="${i}">Track again</button>
                </div>`)}
            </section>`
          : ""}
        <p class="field-hint">${shown} of ${wallets.length} tracked.</p>
      </div>
    `,
  );

  outlet.querySelector("#wallet-add-btn")?.addEventListener("click", () => openAddSheet(() => render(outlet, { signal })));
  outlet.querySelectorAll("[data-track-again]").forEach((btn) => btn.addEventListener("click", async () => {
    const a = deleted[Number(btn.dataset.trackAgain)];
    btn.disabled = true;
    try {
      await api.post("/accounts/deleted/track-again", { kind: a.kind, name: a.name });
      showToast(`${a.name} is tracked again from its next message. A statement brings its history back.`);
      render(outlet, { signal });
    } catch (error) {
      btn.disabled = false;
      showToast(error?.message || "Couldn't change that. Try again.");
    }
  }));
  outlet.querySelectorAll("[data-wallet-id]").forEach((box) => {
    box.addEventListener("change", async () => {
      const w = wallets.find((x) => String(x.id) === box.dataset.walletId);
      const want = box.checked;
      if (!want && wallets.filter((x) => !x.archived).length === 1) {
        if (!confirm(`Hide ${w.name}? It's your only tracked account, so Home will be empty.`)) {
          box.checked = true;
          return;
        }
      }
      box.disabled = true;
      try {
        await setWalletShown(w, want);
        showToast(want ? `${w.name} is tracked again.` : `${w.name} hidden. Switch it on any time.`);
        render(outlet, { signal });
      } catch (error) {
        box.checked = !want;
        box.disabled = false;
        showToast(error?.message || "Couldn't change that. Try again.");
      }
    });
  });
}
