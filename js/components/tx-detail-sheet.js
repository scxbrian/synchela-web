import { $, html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong } from "../lib/dates.js";
import { api } from "../api/client.js";
import { showToast } from "./toast.js";

const PHONE_RE = /^(?:\+?254|0)[17]\d{8}$/;

function extractRuleTarget(tx) {
  const ref = (tx.counterparty_ref || "").trim();
  if (ref) {
    const digits = ref.replace(/[\s\-()]/g, "");
    if (PHONE_RE.test(digits)) {
      return { matchType: "counterparty_ref", matchValue: digits, label: digits, isPhone: true };
    }
    return { matchType: "counterparty_ref", matchValue: ref, label: `Account/Till ${ref}`, isPhone: false };
  }

  const rawName = (tx.counterparty_name || tx.title || "")
    .replace(/^(?:Sent to|Received from)\s+/i, "")
    .trim();
  if (!rawName) return null;

  const digits = rawName.replace(/[\s\-()]/g, "");
  if (PHONE_RE.test(digits)) {
    return { matchType: "counterparty_ref", matchValue: digits, label: digits, isPhone: true };
  }

  return { matchType: "merchant_key", matchValue: rawName, label: rawName, isPhone: false };
}

export async function openTxDetailSheet(tx, { onUpdated } = {}) {
  const sheet = $("#sheet");
  if (!sheet || !tx) return;

  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };

  let categories = [];
  if (tx.kind === "expense" || tx.kind === "income") {
    try {
      const res = await api.get("/accounts");
      categories = (res.accounts || []).filter((a) => a.kind === tx.kind);
    } catch {
      categories = [];
    }
  }

  const ruleTarget = tx.kind === "expense" ? extractRuleTarget(tx) : null;
  const isUncategorised = !tx.category || tx.category === "Uncategorised";

  setHTML(
    sheet,
    html`
      <div class="sheet-body stack">
        <div class="sheet-head">
          <div>
            <h2 class="sheet-title">${tx.title}</h2>
            <p class="eyebrow">${formatDayLong(tx.occurred_on)} · ${tx.account?.name || ""}</p>
          </div>
          <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
        </div>

        <div class="card">
          <span class="eyebrow">Amount</span>
          <div class="stat-value num">${formatKES(tx.amount_minor)}</div>
          ${tx.fee_minor ? html`<p class="eyebrow">Includes ${formatKES(tx.fee_minor)} fee</p>` : ""}
        </div>

        ${isUncategorised && ruleTarget
          ? html`
              <div class="notice">
                <strong>${ruleTarget.isPhone ? "Phone number payment" : "Needs category"}</strong>
                <p class="eyebrow">
                  ${ruleTarget.isPhone
                    ? `Personal numbers (${ruleTarget.label}) aren't guessed automatically—pick a category below to remember it.`
                    : `Choose a category for ${ruleTarget.label} so future payments auto-categorize.`}
                </p>
              </div>
            `
          : ""}

        <form id="tx-edit-form" class="stack">
          <label class="field">
            <span>Title</span>
            <input class="input" name="title" value="${tx.title}" required>
          </label>

          ${categories.length > 0
            ? html`
                <label class="field">
                  <span>Category</span>
                  <select class="input" name="category_id">
                    <option value="">Keep current (${tx.category || "Uncategorised"})</option>
                    ${categories.map(
                      (c) => html`<option value="${c.id}" ?selected="${c.name === tx.category}">${c.name}</option>`,
                    )}
                  </select>
                </label>
              `
            : ""}

          ${ruleTarget
            ? html`
                <label class="field field--row">
                  <input type="checkbox" name="remember_rule" checked>
                  <span>Always categorize <strong>${ruleTarget.label}</strong> this way</span>
                </label>
              `
            : ""}

          <label class="field">
            <span>Note</span>
            <input class="input" name="note" value="${tx.note || ""}" placeholder="Add a note…">
          </label>

          <p id="tx-edit-err" class="form-error" role="alert" hidden></p>

          <button type="submit" id="tx-save-btn" class="btn btn-primary btn-block">Save changes</button>
        </form>
      </div>
    `,
  );

  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");

  sheet.querySelector("#sheet-close")?.addEventListener("click", close);

  const form = sheet.querySelector("#tx-edit-form");
  const errEl = sheet.querySelector("#tx-edit-err");
  const saveBtn = sheet.querySelector("#tx-save-btn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const newTitle = form.elements.title.value.trim();
    const newNote = form.elements.note.value.trim() || null;
    const newCatId = form.elements.category_id?.value || "";
    const rememberRule = Boolean(form.elements.remember_rule?.checked);

    if (!newTitle) {
      errEl.textContent = "Title cannot be empty.";
      errEl.hidden = false;
      return;
    }

    errEl.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";

    try {
      if (newTitle !== tx.title || newNote !== (tx.note || null)) {
        await api.patch(`/transactions/${tx.id}`, { title: newTitle, note: newNote });
      }

      let ruleSavedCount = 0;
      if (newCatId) {
        const selectedCat = categories.find((c) => c.id === newCatId);
        if (selectedCat && selectedCat.name !== tx.category) {
          await api.patch(`/transactions/${tx.id}/category`, { category_id: newCatId });
        }
        if (rememberRule && ruleTarget && selectedCat && selectedCat.name !== "Uncategorised") {
          const ruleRes = await api.post("/rules", {
            match_type: ruleTarget.matchType,
            match_value: ruleTarget.matchValue,
            category_account_id: newCatId,
            apply_to_existing: true,
          });
          ruleSavedCount = ruleRes?.updated_existing_entries || 0;
        }
      }

      close();
      showToast(
        ruleSavedCount > 0
          ? `Saved rule & updated ${ruleSavedCount} past ${ruleSavedCount === 1 ? "entry" : "entries"}.`
          : "Transaction updated.",
      );
      if (typeof onUpdated === "function") onUpdated();
      else window.dispatchEvent(new Event("hashchange"));
    } catch (err) {
      errEl.textContent = err?.message || "Could not update transaction.";
      errEl.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save changes";
    }
  });
}