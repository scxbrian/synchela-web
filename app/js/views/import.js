import { html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { trackImportJob } from "../lib/import-jobs.js";
import { formatKES, toMinor } from "../lib/money.js";
import { openEntrySheet } from "../components/entry-sheet.js";
import { showToast } from "../components/toast.js";


const CATEGORY_LABELS = {
  mobile_money: "Mobile Money (M-Pesa, Airtel)",
  mmf: "Money Market Fund (MMF)",
  bank: "Bank Statement",
};

const FALLBACK_PROVIDERS = [
  { key: "mpesa", name: "Safaricom M-Pesa", category: "mobile_money" },
  { key: "etica", name: "Etica Capital MMF", category: "mmf" },
  { key: "coop", name: "Co-operative Bank", category: "bank" },
  { key: "equity", name: "Equity Bank", category: "bank" },
];

async function downscaleToDataUrl(file, maxDim = 960, quality = 0.78) {
  if (typeof createImageBitmap !== "function") return null;

  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } catch {
    return null;
  } finally {
    bitmap?.close?.();
  }
}

async function detectQrFromFile(file) {
  if (typeof createImageBitmap !== "function") return null;
  const maxDim = 1280;
  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    if ("BarcodeDetector" in window) {
      try {
        const codes = await new window.BarcodeDetector({ formats: ["qr_code"] }).detect(canvas);
        if (codes?.[0]?.rawValue) return codes[0].rawValue;
      } catch {
        /* fall through to jsQR */
      }
    }
    if (window.jsQR) {
      const img = ctx.getImageData(0, 0, width, height);
      const hit = window.jsQR(img.data, width, height, { inversionAttempts: "attemptBoth" });
      if (hit?.data) return hit.data;
    }
    return null;
  } catch {
    return null;
  } finally {
    bitmap?.close?.();
  }
}

function normalizeReceipt(rawRes) {
  const r = rawRes?.receipt || rawRes?.data || rawRes;
  if (!r || typeof r !== "object") return null;

  let totalMinor = Number(r.total_minor ?? r.amount_minor ?? 0) || 0;
  if (!totalMinor && r.total != null) totalMinor = toMinor(String(r.total));

  let vatMinor = Number(r.vat_minor ?? r.tax_minor ?? 0) || 0;
  if (!vatMinor && (r.vat != null || r.tax != null)) vatMinor = toMinor(String(r.vat ?? r.tax));

  const merchant = String(r.merchant || r.merchant_name || r.payee || r.vendor || "").trim();
  const occurredOn = String(r.occurred_on || r.date || r.receipt_date || "").slice(0, 10);
  const invoiceNumber = String(r.invoice_number || r.receipt_number || r.ref || "").trim();
  const qrUrl = String(r.qr_url || "").trim();

  if (!merchant && !totalMinor && !occurredOn && !invoiceNumber && !qrUrl) return null;

  return {
    merchant,
    total_minor: totalMinor,
    vat_minor: vatMinor,
    occurred_on: occurredOn,
    invoice_number: invoiceNumber,
    qr_url: qrUrl,
  };
}

function buildReceiptNote(parsed) {
  const noteParts = [];
  if (parsed?.invoice_number) noteParts.push(`Invoice: ${parsed.invoice_number}`);
  if (parsed?.vat_minor) noteParts.push(`VAT: ${formatKES(parsed.vat_minor)}`);
  if (parsed?.qr_url) noteParts.push(`KRA: ${parsed.qr_url}`);
  return noteParts.join(" · ");
}

async function findMatchingTransaction(parsed) {
  if (!parsed?.total_minor) return null;
  const month = (parsed.occurred_on || "").slice(0, 7);
  try {
    const res = await api.get("/transactions", {
      query: month ? { month, limit: 200, offset: 0 } : { limit: 100, offset: 0 },
    });
    const txs = res?.transactions || [];
    const targetAmt = Number(parsed.total_minor);
    const targetDate = (parsed.occurred_on || "").slice(0, 10);
    const merchantWords = (parsed.merchant || "")
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);

    let match = txs.find(
      (t) =>
        (t.kind === "expense" || t.kind === "fee") &&
        Number(t.amount_minor) === targetAmt &&
        (!targetDate || String(t.occurred_at || "").slice(0, 10) === targetDate),
    );

    if (!match && merchantWords.length > 0) {
      match = txs.find((t) => {
        if (t.kind !== "expense" && t.kind !== "fee") return false;
        if (Number(t.amount_minor) !== targetAmt) return false;
        const title = (t.title || "").toLowerCase();
        return merchantWords.some((w) => title.includes(w));
      });
    }
    return match || null;
  } catch {
    return null;
  }
}

export async function render(outlet, { signal } = {}) {
  let providers = FALLBACK_PROVIDERS;
  try {
    const res = await api.get("/import/providers", { signal });
    if (Array.isArray(res?.providers) && res.providers.length > 0) {
      providers = res.providers;
    }
  } catch (err) {
    if (isAbort(err)) return;
  }
  if (signal?.aborted) return;

  setHTML(
    outlet,
    html`
      <div class="stack">
        <!-- 1. Structured Statement PDF Import -->
        <section class="card stack" aria-label="Import statement PDF">
          <div class="card-head">
            <div>
              <h2 class="card-title">Import statement PDF</h2>
              <p class="eyebrow">
                Backfill history chronologically without altering today's live balance. Same-source SMS rows update cleanly.
              </p>
            </div>
          </div>

          <form id="stmt-import-form" class="stack">
            <label class="field">
              <span>1. Statement type</span>
              <select id="stmt-category" class="input" required>
                <option value="mobile_money">Mobile Money (M-Pesa, Airtel)</option>
                <option value="mmf">Money Market Fund (MMF)</option>
                <option value="bank">Bank Statement</option>
              </select>
            </label>

            <label class="field">
              <span>2. Supported institution</span>
              <select id="stmt-provider" class="input" required></select>
            </label>

            <label class="file-drop" for="stmt-file-input">
              <input id="stmt-file-input" type="file" accept="application/pdf,.pdf" class="visually-hidden" required>
              <span id="stmt-file-label">3. Choose statement PDF (max 10 MB)…</span>
            </label>

            <label class="field">
              <span>PDF password (optional — e.g. National ID)</span>
              <input id="stmt-password" type="password" class="input" autocomplete="off" placeholder="Leave blank if unencrypted">
            </label>

            <div id="stmt-result" class="notice" hidden></div>

            <button type="submit" id="stmt-submit-btn" class="btn btn-primary btn-block">
              Upload &amp; import statement
            </button>
          </form>

          <div class="stack">
            <button type="button" id="toggle-request-btn" class="chip-btn">
              Don't see your bank or MMF? Request support
            </button>

            <form id="provider-request-form" class="card stack" hidden>
              <div class="card-head">
                <div>
                  <h3 class="card-title">Request bank or MMF support</h3>
                  <p class="eyebrow">
                    Attach a sample PDF statement so we can build its dedicated parser and purge the sample afterward.
                  </p>
                </div>
              </div>

              <label class="field">
                <span>Type</span>
                <select id="req-category" class="input" required>
                  <option value="mmf">Money Market Fund (MMF)</option>
                  <option value="bank">Bank</option>
                  <option value="mobile_money">Mobile Money</option>
                </select>
              </label>

              <label class="field">
                <span>Bank or MMF name</span>
                <input id="req-name" type="text" class="input" maxlength="120" required placeholder="e.g. CIC MMF, KCB, Equity, Airtel Money">
              </label>

              <label class="field">
                <span>Notes (optional)</span>
                <input id="req-notes" type="text" class="input" maxlength="500" placeholder="Any details about the statement format">
              </label>

              <label class="file-drop" for="req-file-input">
                <input id="req-file-input" type="file" accept="application/pdf,.pdf" class="visually-hidden">
                <span id="req-file-label">Attach sample statement PDF (optional)…</span>
              </label>

              <button type="submit" id="req-submit-btn" class="btn btn-primary btn-block">
                Submit institution request
              </button>
            </form>
          </div>
        </section>

        <!-- 2. Scan Receipt (moved beneath statement import) -->
        <section class="card stack" aria-label="Scan receipt">
          <div class="card-head">
            <div>
              <h2 class="card-title">Scan receipt</h2>
              <p class="eyebrow">Snap a KRA eTIMS / till receipt or paste receipt text to match or log an expense.</p>
            </div>
          </div>

          <label class="file-drop" for="receipt-input">
            <input id="receipt-input" type="file" accept="image/*" capture="environment" class="visually-hidden">
            <span id="receipt-label">Tap to take photo or choose receipt image…</span>
          </label>

          <img id="receipt-preview" alt="Selected receipt" class="receipt-preview" hidden>

          <label class="field">
            <span>Receipt text or KRA QR link</span>
            <textarea id="receipt-raw-text" class="input" rows="4"
              placeholder="Auto-filled if a QR code is detected, or paste receipt lines / KRA URL…"></textarea>
          </label>

          <div id="receipt-summary" class="notice" hidden></div>

          <div id="receipt-match" class="card stack" hidden>
            <div class="card-head">
              <h3 class="card-title">Matching transaction found</h3>
              <span id="match-amount" class="amount num"></span>
            </div>
            <p id="match-meta" class="row-meta"></p>
            <div class="chips">
              <button type="button" id="match-attach-btn" class="btn btn-primary">Attach receipt to match</button>
              <button type="button" id="match-new-btn" class="chip-btn">Log as new expense anyway</button>
            </div>
          </div>

          <div class="stack">
            <button type="button" id="receipt-log-btn" class="btn btn-primary btn-block">
              Extract &amp; review expense
            </button>
            <button type="button" id="receipt-manual-btn" class="chip-btn">
              Open blank expense form
            </button>
          </div>
        </section>
      </div>
    `,
  );

  // --- Statement Import Controls ---
  const catSelect = outlet.querySelector("#stmt-category");
  const provSelect = outlet.querySelector("#stmt-provider");
  const stmtForm = outlet.querySelector("#stmt-import-form");
  const stmtFileInput = outlet.querySelector("#stmt-file-input");
  const stmtFileLabel = outlet.querySelector("#stmt-file-label");
  const stmtPassInput = outlet.querySelector("#stmt-password");
  const stmtResultEl = outlet.querySelector("#stmt-result");
  const stmtSubmitBtn = outlet.querySelector("#stmt-submit-btn");

  function populateProviders() {
    const selectedCat = catSelect.value;
    const matching = providers.filter((p) => p.category === selectedCat);
    if (matching.length === 0) {
      provSelect.innerHTML = `<option value="">No supported ${CATEGORY_LABELS[selectedCat] || selectedCat} yet — request below</option>`;
      provSelect.disabled = true;
      stmtSubmitBtn.disabled = true;
      return;
    }
    provSelect.innerHTML = matching
      .map((p) => `<option value="${p.key}">${p.name}</option>`)
      .join("");
    provSelect.disabled = false;
    stmtSubmitBtn.disabled = false;
  }

  // "#import?provider=<key>": an account's Upload button opens its own statement type.
  const asked = new URLSearchParams(location.hash.split("?")[1] || "").get("provider");
  const wanted = asked && providers.find((p) => p.key === asked);
  if (wanted) catSelect.value = wanted.category;
  populateProviders();
  if (wanted) provSelect.value = wanted.key;
  catSelect.addEventListener("change", () => {
    populateProviders();
    stmtResultEl.hidden = true;
  });

  stmtFileInput.addEventListener("change", () => {
    const f = stmtFileInput.files?.[0];
    stmtFileLabel.textContent = f ? f.name : "3. Choose statement PDF (max 10 MB)…";
  });

  stmtForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const providerKey = provSelect.value;
    const file = stmtFileInput.files?.[0];
    if (!providerKey) {
      showToast("Select a supported institution first, or request support below.");
      return;
    }
    if (!file) {
      showToast("Choose a statement PDF to upload.");
      return;
    }

    const fd = new FormData();
    fd.append("provider_key", providerKey);
    fd.append("file", file);
    if (stmtPassInput.value) fd.append("password", stmtPassInput.value);

    stmtSubmitBtn.disabled = true;
    stmtSubmitBtn.textContent = "Importing statement…";
    stmtResultEl.hidden = true;

    try {
      const res = await api.upload("/import/statement", fd);
      if (res?.job_id) {
        trackImportJob(res);
        stmtResultEl.textContent = "Uploaded! Processing in the background — feel free to keep browsing.";
        stmtResultEl.hidden = false;
        showToast("Statement queued. We'll notify you as soon as it's ready.");
      } else {
        stmtResultEl.textContent = `${res.account_name}: ${res.imported} imported · Live balance preserved`;
        stmtResultEl.hidden = false;
        showToast("Statement imported cleanly.");
      }
      stmtForm.reset();
      populateProviders();
      stmtFileLabel.textContent = "3. Choose statement PDF (max 10 MB)…";
    } catch (err) {
      stmtResultEl.textContent = err?.message || "Could not upload statement PDF.";
      stmtResultEl.hidden = false;
    } finally {
      stmtSubmitBtn.disabled = false;
      stmtSubmitBtn.textContent = "Upload & import statement";
    }
  });

  // --- Provider Request Controls ---
  const toggleReqBtn = outlet.querySelector("#toggle-request-btn");
  const reqForm = outlet.querySelector("#provider-request-form");
  const reqCatSelect = outlet.querySelector("#req-category");
  const reqNameInput = outlet.querySelector("#req-name");
  const reqNotesInput = outlet.querySelector("#req-notes");
  const reqFileInput = outlet.querySelector("#req-file-input");
  const reqFileLabel = outlet.querySelector("#req-file-label");
  const reqSubmitBtn = outlet.querySelector("#req-submit-btn");

  toggleReqBtn.addEventListener("click", () => {
    reqForm.hidden = !reqForm.hidden;
    if (!reqForm.hidden) {
      reqCatSelect.value = catSelect.value;
      reqNameInput.focus();
    }
  });

  reqFileInput.addEventListener("change", () => {
    const f = reqFileInput.files?.[0];
    reqFileLabel.textContent = f ? f.name : "Attach sample statement PDF (optional)…";
  });

  reqForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const instName = reqNameInput.value.trim();
    if (!instName) return;

    const fd = new FormData();
    fd.append("category", reqCatSelect.value);
    fd.append("institution_name", instName);
    if (reqNotesInput.value.trim()) fd.append("notes", reqNotesInput.value.trim());
    if (reqFileInput.files?.[0]) fd.append("file", reqFileInput.files[0]);

    reqSubmitBtn.disabled = true;
    reqSubmitBtn.textContent = "Submitting request…";

    try {
      await api.upload("/import/provider-requests", fd);
      showToast(`Request submitted for ${instName}.`);
      reqForm.reset();
      reqFileLabel.textContent = "Attach sample statement PDF (optional)…";
      reqForm.hidden = true;
    } catch (err) {
      showToast(err?.message || "Could not submit institution request.");
    } finally {
      reqSubmitBtn.disabled = false;
      reqSubmitBtn.textContent = "Submit institution request";
    }
  });

  // --- Receipt Scan Controls ---
  const input = outlet.querySelector("#receipt-input");
  const label = outlet.querySelector("#receipt-label");
  const preview = outlet.querySelector("#receipt-preview");
  const rawTextEl = outlet.querySelector("#receipt-raw-text");
  const summaryEl = outlet.querySelector("#receipt-summary");
  const matchBox = outlet.querySelector("#receipt-match");
  const matchAmtEl = outlet.querySelector("#match-amount");
  const matchMetaEl = outlet.querySelector("#match-meta");
  const matchAttachBtn = outlet.querySelector("#match-attach-btn");
  const matchNewBtn = outlet.querySelector("#match-new-btn");
  const logBtn = outlet.querySelector("#receipt-log-btn");
  const manualBtn = outlet.querySelector("#receipt-manual-btn");

  let detectedQr = null;
  let lastParsed = null;
  let matchedTx = null;

  function openPrefilledSheet(parsed) {
    openEntrySheet({
      kind: "expense",
      title: parsed?.merchant || "",
      amount: parsed?.total_minor ? (parsed.total_minor / 100).toFixed(2) : "",
      occurredOn: parsed?.occurred_on ? String(parsed.occurred_on).slice(0, 10) : "",
      note: buildReceiptNote(parsed),
    });
  }

  async function requestReceiptParse() {
    const rawText = rawTextEl.value.trim();
    if (!detectedQr && !rawText) return null;

    const rawRes = await api.post("/import/receipt", {
      qr_text: detectedQr || null,
      raw_text: rawText || null,
    });
    return normalizeReceipt(rawRes);
  }

  async function analyzeReceipt() {
    const parsed = await requestReceiptParse();
    lastParsed = parsed;

    if (!parsed) {
      summaryEl.textContent =
        "No receipt fields parsed yet — paste receipt lines or a KRA link above, or tap 'Open blank expense form'.";
      summaryEl.hidden = false;
      matchBox.hidden = true;
      matchedTx = null;
      return null;
    }

    const parts = [];
    if (parsed.merchant) parts.push(`Merchant: ${parsed.merchant}`);
    if (parsed.total_minor) parts.push(`Total: ${formatKES(parsed.total_minor)}`);
    if (parsed.vat_minor) parts.push(`VAT: ${formatKES(parsed.vat_minor)}`);
    if (parsed.occurred_on) parts.push(`Date: ${parsed.occurred_on}`);
    if (parsed.invoice_number) parts.push(`Ref: ${parsed.invoice_number}`);

    summaryEl.textContent = parts.join(" · ");
    summaryEl.hidden = false;

    matchedTx = await findMatchingTransaction(parsed);
    if (matchedTx) {
      matchAmtEl.textContent = formatKES(matchedTx.amount_minor);
      const dateStr = String(matchedTx.occurred_at || "").slice(0, 10);
      const acctName = matchedTx.account?.name || "Wallet";
      matchMetaEl.textContent = `${matchedTx.title} · ${acctName}${dateStr ? ` · ${dateStr}` : ""}`;
      matchBox.hidden = false;
    } else {
      matchBox.hidden = true;
    }

    return parsed;
  }

  rawTextEl.addEventListener("input", () => {
    lastParsed = null;
    matchedTx = null;
    matchBox.hidden = true;
  });

  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;

    detectedQr = null;
    lastParsed = null;
    matchedTx = null;
    matchBox.hidden = true;
    label.textContent = file.name;

    const thumbUrl = await downscaleToDataUrl(file);
    if (thumbUrl) {
      preview.src = thumbUrl;
      preview.hidden = false;
    } else {
      preview.removeAttribute("src");
      preview.hidden = true;
    }

    detectedQr = await detectQrFromFile(file);
    if (detectedQr) {
      if (!rawTextEl.value.trim()) rawTextEl.value = detectedQr;
      showToast("QR code detected — parsing receipt…");
      try {
        await analyzeReceipt();
      } catch (err) {
        summaryEl.textContent = err?.message || "Could not parse QR code.";
        summaryEl.hidden = false;
      }
    } else {
      summaryEl.textContent =
        "No QR code read from this photo — paste receipt lines or KRA link above, or tap 'Open blank expense form'.";
      summaryEl.hidden = false;
    }
  });

  matchAttachBtn?.addEventListener("click", async () => {
    if (!matchedTx) return;
    matchAttachBtn.disabled = true;
    try {
      const receiptNote = buildReceiptNote(lastParsed) || "KRA receipt verified";
      const mergedNote = matchedTx.note ? `${matchedTx.note} · ${receiptNote}` : receiptNote;
      await api.patch(`/transactions/${matchedTx.id}`, {
        note: mergedNote,
        ...(lastParsed?.merchant && !matchedTx.title ? { title: lastParsed.merchant } : {}),
      });
      showToast("Receipt attached to existing transaction.");
      matchBox.hidden = true;
      matchedTx = null;
    } catch (err) {
      showToast(err?.message || "Could not attach receipt to transaction.");
    } finally {
      matchAttachBtn.disabled = false;
    }
  });

  matchNewBtn?.addEventListener("click", () => openPrefilledSheet(lastParsed));
  manualBtn?.addEventListener("click", () => openEntrySheet({ kind: "expense" }));

  logBtn.addEventListener("click", async () => {
    logBtn.disabled = true;
    logBtn.textContent = "Reading receipt…";
    try {
      const parsed = lastParsed || (await analyzeReceipt().catch(() => null));
      if (!parsed) {
        showToast("Paste receipt text or a KRA link first, or tap 'Open blank expense form'.");
        return;
      }
      openPrefilledSheet(parsed);
    } finally {
      logBtn.disabled = false;
      logBtn.textContent = "Extract & review expense";
    }
  });

  return () => {
    preview.removeAttribute("src");
  };
}