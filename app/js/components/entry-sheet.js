import { $, html, setHTML } from "../lib/dom.js";
import { toMinor } from "../lib/money.js";
import { api } from "../api/client.js";
import { showToast } from "./toast.js";
import { trackImportJob } from "../lib/import-jobs.js";

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const QUICK_AMOUNTS = [100, 500, 1000, 5000];

const KINDS = [
  ["expense", "Expense"],
  ["income", "Income"],
  ["transfer", "Transfer"],
  ["import", "Import PDF"],
];

const STATEMENT_TYPES = [
  {
    id: "mobile_money",
    label: "Mobile Money (M-Pesa, Airtel)",
    institutions: [
      { id: "mpesa", label: "Safaricom M-Pesa" },
      { id: "airtel", label: "Airtel Money" },
    ],
  },
  {
    id: "bank",
    label: "Bank Statement",
    institutions: [
      { id: "equity", label: "Equity Bank" },
      { id: "coop", label: "Co-operative Bank" },
      { id: "kcb", label: "KCB Bank" },
      { id: "ncba", label: "NCBA Bank" },
    ],
  },
  {
    id: "mmf",
    label: "Money Market Fund (MMF)",
    institutions: [
      { id: "etica", label: "Etica Capital MMF" },
      { id: "ziidi", label: "Ziidi MMF" },
      { id: "sanlam", label: "Sanlam MMF" },
      { id: "cytonn", label: "Cytonn MMF" },
    ],
  },
];

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function runBackgroundStatementImport(file, { provider, pdfPassword, accountId }) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("provider_key", provider || "auto");
  if (pdfPassword) fd.append("password", pdfPassword);
  if (accountId) fd.append("account_id", accountId);

  showToast("Uploading statement…");

  api
    .upload("/import/statement", fd)
    .then((res) => {
      if (res?.job_id) {
        trackImportJob(res);
        showToast("Processing in background — keep browsing.");
      } else if (typeof res?.imported === "number") {
        const dupNote = res.duplicates_skipped ? ` (${res.duplicates_skipped} duplicates skipped)` : "";
        showToast(`Imported ${res.imported} entries${dupNote}.`);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      } else {
        showToast("Statement finished processing.");
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
    })
    .catch((err) => {
      showToast(err?.message || "Statement upload failed.");
    });
}

export async function openEntrySheet(prefill = {}) {
  const sheet = $("#sheet");
  if (!sheet) return;

  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };

  let accounts = [];
  try {
    const res = await api.get("/accounts");
    accounts = res.accounts || [];
  } catch {
    accounts = [];
  }

  const wallets = accounts.filter((a) => (a.kind === "asset" || a.kind === "liability") && !a.debt);
  const expenseCats = accounts.filter((a) => a.kind === "expense");
  const incomeCats = accounts.filter((a) => a.kind === "income");

  const initialType = STATEMENT_TYPES[0];
  const draft = {
    kind: prefill.kind || prefill.defaultKind || "expense",
    title: prefill.title || "",
    amount: prefill.amount != null ? String(prefill.amount) : "",
    occurredOn: prefill.occurredOn || todayIso(),
    accountId: prefill.accountId || wallets[0]?.id || "",
    toAccountId: prefill.toAccountId || wallets[1]?.id || wallets[0]?.id || "",
    categoryId: prefill.categoryId || "",
    fee: prefill.fee != null ? String(prefill.fee) : "",
    note: prefill.note || "",
    statementType: prefill.statementType || initialType.id,
    institution: prefill.institution || initialType.institutions[0].id,
    pdfPassword: "",
    pdfFile: null,
  };

  function captureForm() {
    const form = sheet.querySelector("#entry-form");
    if (!form) return;
    draft.title = form.elements.title?.value ?? draft.title;
    draft.amount = form.elements.amount?.value ?? draft.amount;
    draft.occurredOn = form.elements.occurred_on?.value ?? draft.occurredOn;
    draft.accountId = form.elements.account_id?.value ?? draft.accountId;
    if (form.elements.to_account_id) draft.toAccountId = form.elements.to_account_id.value;
    if (form.elements.category_id) draft.categoryId = form.elements.category_id.value;
    if (form.elements.fee) draft.fee = form.elements.fee.value;
    draft.note = form.elements.note?.value ?? draft.note;
  }

  function captureImportForm() {
    const form = sheet.querySelector("#import-form");
    if (!form) return;
    if (form.elements.statement_type) draft.statementType = form.elements.statement_type.value;
    if (form.elements.institution) draft.institution = form.elements.institution.value;
    if (form.elements.pdf_password) draft.pdfPassword = form.elements.pdf_password.value;
  }

  function renderImportForm() {
    const activeType =
      STATEMENT_TYPES.find((t) => t.id === draft.statementType) || STATEMENT_TYPES[0];
    const institutions = activeType.institutions;
    const validInstitution =
      institutions.find((inst) => inst.id === draft.institution)?.id || institutions[0].id;
    draft.institution = validInstitution;

    setHTML(
      sheet,
      html`
        <div class="sheet-body stack">
          <div class="sheet-head">
            <div>
              <h2 class="sheet-title">Import statement PDF</h2>
              <p class="eyebrow">
                Backfill history chronologically without altering today's live balance. Same-source SMS rows update cleanly.
              </p>
            </div>
            <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
          </div>

          <div class="chips" role="group" aria-label="Action type">
            ${KINDS.map(
              ([val, label]) => html`
                <button type="button" class="chip-btn" data-entry-kind="${val}"
                  aria-pressed="${draft.kind === val ? "true" : "false"}">${label}</button>
              `,
            )}
          </div>

          <form id="import-form" class="stack" novalidate>
            <label class="field">
              <span>1. Statement type</span>
              <select class="input" name="statement_type">
                ${STATEMENT_TYPES.map(
                  (t) => html`
                    <option value="${t.id}" ?selected="${t.id === activeType.id}">${t.label}</option>
                  `,
                )}
              </select>
            </label>

            <label class="field">
              <span>2. Supported institution</span>
              <select class="input" name="institution">
                ${institutions.map(
                  (inst) => html`
                    <option value="${inst.id}" ?selected="${inst.id === validInstitution}">
                      ${inst.label}
                    </option>
                  `,
                )}
              </select>
            </label>

            <label class="file-drop" for="pdf-file-input">
              <strong id="pdf-file-label">
                ${draft.pdfFile
                  ? `${draft.pdfFile.name} (${Math.max(1, Math.round(draft.pdfFile.size / 1024))} KB)`
                  : "3. Choose statement PDF (max 10 MB)…"}
              </strong>
              <span class="eyebrow">
                ${draft.pdfFile
                  ? "Ready to upload and parse"
                  : "Backfills statement entries in the background"}
              </span>
              <input id="pdf-file-input" name="file" type="file" accept="application/pdf,.pdf">
            </label>

            <label class="field">
              <span>PDF password (optional — e.g. National ID)</span>
              <input
                class="input"
                type="password"
                name="pdf_password"
                placeholder="Leave blank if unencrypted"
                value="${draft.pdfPassword}"
                autocomplete="off"
              >
            </label>

            <p id="import-err" class="form-error" role="alert" hidden></p>

            <button type="submit" id="import-submit" class="btn btn-primary btn-block">
              Upload &amp; import statement
            </button>

            <button type="button" id="request-provider-btn" class="btn btn-soft btn-block">
              Don't see your bank or MMF? Request support
            </button>
          </form>
        </div>
      `,
    );

    sheet.querySelector("#sheet-close")?.addEventListener("click", close);

    sheet.querySelectorAll("[data-entry-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        captureImportForm();
        draft.kind = btn.dataset.entryKind;
        renderCurrent();
      });
    });

    const importForm = sheet.querySelector("#import-form");
    const errEl = sheet.querySelector("#import-err");

    importForm?.elements.statement_type?.addEventListener("change", (e) => {
      draft.statementType = e.target.value;
      const nextType = STATEMENT_TYPES.find((t) => t.id === draft.statementType) || STATEMENT_TYPES[0];
      draft.institution = nextType.institutions[0].id;
      draft.pdfPassword = importForm.elements.pdf_password?.value || "";
      renderImportForm();
    });

    importForm?.elements.institution?.addEventListener("change", (e) => {
      draft.institution = e.target.value;
    });

    const fileInput = sheet.querySelector("#pdf-file-input");
    fileInput?.addEventListener("change", () => {
      const picked = fileInput.files?.[0] || null;
      if (picked && picked.size > MAX_PDF_BYTES) {
        errEl.textContent = "Statement PDF must be 10 MB or smaller.";
        errEl.hidden = false;
        fileInput.value = "";
        draft.pdfFile = null;
        return;
      }
      if (errEl) errEl.hidden = true;
      draft.pdfFile = picked;
      const labelEl = sheet.querySelector("#pdf-file-label");
      if (labelEl && picked) {
        labelEl.textContent = `${picked.name} (${Math.max(1, Math.round(picked.size / 1024))} KB)`;
      }
    });

    sheet.querySelector("#request-provider-btn")?.addEventListener("click", () => {
      showToast("Support request noted — include bank/MMF name in Settings.");
    });

    importForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      captureImportForm();

      if (!draft.pdfFile) {
        errEl.textContent = "Select a PDF statement first.";
        errEl.hidden = false;
        return;
      }
      if (draft.pdfFile.size > MAX_PDF_BYTES) {
        errEl.textContent = "Statement PDF must be 10 MB or smaller.";
        errEl.hidden = false;
        return;
      }

      const matchingAccount = wallets.find(
        (w) =>
          String(w.subtype || "").toLowerCase() === draft.institution.toLowerCase() ||
          String(w.name || "").toLowerCase().includes(draft.institution.toLowerCase()),
      );

      const fileToUpload = draft.pdfFile;
      const providerKey = draft.institution;
      const pdfPassword = draft.pdfPassword.trim();
      const accountId = matchingAccount?.id || "";

      close();
      runBackgroundStatementImport(fileToUpload, {
        provider: providerKey,
        pdfPassword,
        accountId,
      });
    });
  }

  function renderForm() {
    const isTransfer = draft.kind === "transfer";
    const cats = draft.kind === "income" ? incomeCats : expenseCats;

    setHTML(
      sheet,
      html`
        <div class="sheet-body stack">
          <div class="sheet-head">
            <h2 class="sheet-title">Record transaction</h2>
            <button type="button" id="sheet-close" class="icon-btn" aria-label="Close">✕</button>
          </div>

          <div class="chips" role="group" aria-label="Transaction kind">
            ${KINDS.map(
              ([val, label]) => html`
                <button type="button" class="chip-btn" data-entry-kind="${val}"
                  aria-pressed="${draft.kind === val ? "true" : "false"}">${label}</button>
              `,
            )}
          </div>

          <form id="entry-form" class="stack" novalidate>
            <label class="field">
              <span>Amount (KES)</span>
              <input class="input" name="amount" type="number" step="0.01" min="0.01"
                     inputmode="decimal" placeholder="0.00" value="${draft.amount}" required>
            </label>
            <div class="chips" role="group" aria-label="Quick amounts">
              ${QUICK_AMOUNTS.map(
                (amt) => html`
                  <button type="button" class="chip-btn" data-quick-add="${amt}">
                    +${amt.toLocaleString("en-KE")}
                  </button>
                `,
              )}
            </div>

            <label class="field">
              <span>${isTransfer ? "Description" : "Title / Payee"}</span>
              <input class="input" name="title" type="text"
                     placeholder="${isTransfer ? "M-Pesa to Ziidi" : "Naivas Supermarket"}"
                     value="${draft.title}" required>
            </label>

            <div class="grid-cards">
              <label class="field">
                <span>${isTransfer ? "From wallet" : "Wallet"}</span>
                <select class="input" name="account_id">
                  ${wallets.map(
                    (w) => html`<option value="${w.id}" ?selected="${w.id === draft.accountId}">${w.name}</option>`,
                  )}
                </select>
              </label>

              ${isTransfer
                ? html`
                    <label class="field">
                      <span>To wallet</span>
                      <select class="input" name="to_account_id">
                        ${wallets.map(
                          (w) => html`<option value="${w.id}" ?selected="${w.id === draft.toAccountId}">${w.name}</option>`,
                        )}
                      </select>
                    </label>
                  `
                : html`
                    <label class="field">
                      <span>Category</span>
                      <select class="input" name="category_id">
                        <option value="">Uncategorised</option>
                        ${cats.map(
                          (c) => html`<option value="${c.id}" ?selected="${c.id === draft.categoryId}">${c.name}</option>`,
                        )}
                      </select>
                    </label>
                  `}
            </div>

            <div class="grid-cards">
              <label class="field">
                <span>Date</span>
                <input class="input" name="occurred_on" type="date" value="${draft.occurredOn}" required>
              </label>

              ${draft.kind === "expense"
                ? html`
                    <label class="field">
                      <span>Fee (KES, optional)</span>
                      <input class="input" name="fee" type="number" step="0.01" min="0"
                             inputmode="decimal" placeholder="0.00" value="${draft.fee}">
                    </label>
                  `
                : ""}
            </div>

            <label class="field">
              <span>Note (optional)</span>
              <input class="input" name="note" type="text" placeholder="Receipt # or details" value="${draft.note}">
            </label>

            <p id="entry-err" class="form-error" role="alert" hidden></p>

            <button type="submit" id="entry-submit" class="btn btn-primary btn-block">Save entry</button>
          </form>
        </div>
      `,
    );

    sheet.querySelector("#sheet-close")?.addEventListener("click", close);

    sheet.querySelectorAll("[data-entry-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        captureForm();
        draft.kind = btn.dataset.entryKind;
        draft.categoryId = "";
        renderCurrent();
      });
    });

    const form = sheet.querySelector("#entry-form");
    const errEl = sheet.querySelector("#entry-err");
    const submitBtn = sheet.querySelector("#entry-submit");

    sheet.querySelectorAll("[data-quick-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const addVal = Number(btn.dataset.quickAdd) || 0;
        const curVal = Number(form?.elements.amount?.value) || 0;
        if (form?.elements.amount) {
          form.elements.amount.value = String(curVal + addVal);
          draft.amount = form.elements.amount.value;
        }
      });
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      captureForm();

      const amountMinor = toMinor(draft.amount);
      const feeMinor = draft.kind === "expense" && draft.fee ? toMinor(draft.fee) : 0;

      if (!amountMinor || amountMinor <= 0) {
        errEl.textContent = "Enter a valid amount greater than zero.";
        errEl.hidden = false;
        return;
      }
      if (!draft.title.trim()) {
        errEl.textContent = "Enter a title or description.";
        errEl.hidden = false;
        return;
      }
      if (!draft.accountId) {
        errEl.textContent = "Select a wallet.";
        errEl.hidden = false;
        return;
      }
      if (draft.kind === "transfer" && (!draft.toAccountId || draft.toAccountId === draft.accountId)) {
        errEl.textContent = "Choose two different wallets for a transfer.";
        errEl.hidden = false;
        return;
      }

      errEl.hidden = true;
      submitBtn.disabled = true;
      submitBtn.textContent = "Saving…";

      try {
        await api.post("/transactions", {
          kind: draft.kind,
          title: draft.title.trim(),
          amount_minor: amountMinor,
          occurred_at: `${draft.occurredOn}T12:00:00+03:00`,
          account_id: draft.accountId,
          category_id: draft.kind === "transfer" ? null : draft.categoryId || null,
          to_account_id: draft.kind === "transfer" ? draft.toAccountId : null,
          fee_minor: feeMinor || 0,
          note: draft.note.trim() || null,
        });
        close();
        showToast("Entry saved.");
        if (typeof prefill.onSaved === "function") prefill.onSaved();
        else window.dispatchEvent(new Event("hashchange"));
      } catch (err) {
        errEl.textContent = err?.message || "Could not save entry.";
        errEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Save entry";
      }
    });
  }

  function renderCurrent() {
    if (draft.kind === "import") renderImportForm();
    else renderForm();
  }

  renderCurrent();
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");
}