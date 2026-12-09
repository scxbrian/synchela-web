import { html, setHTML } from "../lib/dom.js";
import { api } from "../api/client.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { toMinor } from "../lib/money.js";

function appName() {
  return window.FINANCE_CONFIG?.appName || "SyncHela";
}

function finishOnboarding(user) {
  if (user?.id) {
    try {
      localStorage.removeItem(`onboarding_pending:${user.id}`);
      localStorage.setItem(`onboarding_done:${user.id}`, "1");
    } catch {
      /* ignore */
    }
  }
  location.hash = "#overview";
  setState({ user: { ...user } });
}

export function render(outlet) {
  const brand = appName();
  const user = getState().user;
  const firstName = (user?.display_name || "there").split(/\s+/)[0];

  let step = 1;
  let tokenValue = "";
  let statementSummary = "";
  let walletsReady = false;
  let payrollSaved = false;

  function draw() {
    if (step === 2) {
      setHTML(
        outlet,
        html`
          <div class="onboard-shell">
            <div class="onboard-card done-card">
              <div class="done-badge-wrap">
                <span class="done-check" aria-hidden="true">✓</span>
                <span class="onboard-step">Step 2 of 2 · You're all set</span>
              </div>

              <h1 class="done-headline">Experience ledgers differently.</h1>
              <p class="onboard-sub">
                Your ${brand} workspace is ready, ${firstName}. Every transaction, transfer, and statement stays structured in Kenyan shillings.
              </p>

              <ul class="done-checklist">
                <li>
                  <strong>Account ready:</strong> ${user?.email || firstName}
                </li>
                <li>
                  <strong>Sync / forwarder key:</strong>
                  ${tokenValue ? "Generated & ready to paste" : "Can be generated anytime in Settings"}
                </li>
                <li>
                  <strong>Historical statements:</strong>
                  ${statementSummary || "Ready to import anytime from Settings"}
                </li>
              </ul>

              <footer class="onboard-foot">
                <button type="button" id="enter-ledger-btn" class="btn btn-primary btn-block entry-pill-btn">
                  Open my ledger
                </button>
              </footer>
            </div>
          </div>
        `,
      );

      outlet.querySelector("#enter-ledger-btn")?.addEventListener("click", () => {
        finishOnboarding(user);
      });
      return;
    }

    setHTML(
      outlet,
      html`
        <div class="onboard-shell">
          <div class="onboard-card">
            <header class="onboard-head">
              <span class="onboard-step">Step 1 of 2 · Statements &amp; Key Generation</span>
              <h1 class="onboard-title">Karibu, ${firstName}. Connect your history &amp; sync key.</h1>
              <p class="onboard-sub">
                Import a statement PDF and generate your sync key now, or continue and set them up later in Settings.
              </p>
            </header>

            <div class="onboard-options">
              <section class="onboard-option" aria-labelledby="opt-pdf-title">
                <div class="onboard-option-head">
                  <span class="tile">
                    <svg class="icon" aria-hidden="true"><use href="assets/icons.svg#list"></use></svg>
                  </span>
                  <div>
                    <h2 id="opt-pdf-title" class="onboard-option-title">Upload M-Pesa or Bank Statement</h2>
                    <p class="onboard-option-desc">
                      Backfill historical PDFs from M-Pesa, Equity Bank, Co-op Bank, or Etica MMF (supports ID-protected PDFs).
                    </p>
                  </div>
                </div>

                ${
                  statementSummary
                    ? html`<p class="onboard-status-ok">${statementSummary}</p>`
                    : ""
                }

                <form id="pdf-onboard-form" class="stack">
                  <label class="file-drop" for="statement-file">
                    <input id="statement-file" name="statement" type="file" accept="application/pdf,.pdf" class="visually-hidden" />
                    <span id="statement-file-label">Choose PDF statement…</span>
                  </label>
                  <div id="pdf-extra" class="stack" hidden>
                    <label class="field">
                      <span>PDF Password (National ID / PIN if protected)</span>
                      <input class="input" type="password" name="pdf_password" placeholder="Optional" />
                    </label>
                    <button type="submit" id="upload-pdf-btn" class="btn btn-primary btn-block">
                      Upload &amp; Import Statement
                    </button>
                  </div>
                </form>
              </section>

              <section class="onboard-option" aria-labelledby="opt-sms-title">
                <div class="onboard-option-head">
                  <span class="tile">
                    <svg class="icon" aria-hidden="true"><use href="assets/icons.svg#message"></use></svg>
                  </span>
                  <div>
                    <h2 id="opt-sms-title" class="onboard-option-title">Generate Sync &amp; Forwarder Key</h2>
                    <p class="onboard-option-desc">
                      Create a personal ingest token for SMS forwarders or mobile sync. Raw SMS bodies are parsed and purged immediately.
                    </p>
                  </div>
                </div>

                <div id="sms-token-box" class="onboard-drawer" ${tokenValue ? "" : "hidden"}>
                  <p class="field-hint">
                    Copy this token now—it is shown only once:
                  </p>
                  <div class="token-row">
                    <code id="sms-token-value" class="token-code">${tokenValue || "Generating…"}</code>
                    <button type="button" id="copy-token-btn" class="btn btn-soft">Copy</button>
                  </div>
                </div>

                <button
                  type="button"
                  id="gen-sms-token-btn"
                  class="btn btn-primary btn-block"
                  ${tokenValue ? "hidden" : ""}
                >
                  Generate Sync Key
                </button>
              </section>
            </div>

            <section class="onboard-wallets">
              <div class="onboard-wallets-head">
                <strong>Starter wallets</strong>
                <span>Create M-Pesa, Bank, and Cash accounts right away if not already created.</span>
              </div>
              <button type="button" id="seed-wallets-btn" class="btn btn-soft btn-block">
                ${walletsReady ? "Wallets ready (M-Pesa, Bank, Cash)" : "Create M-Pesa, Bank & Cash Wallets"}
              </button>
            </section>

            <section class="onboard-wallets">
              <div class="onboard-wallets-head">
                <strong>Monthly gross salary (optional)</strong>
                <span>Pre-calculate your Kenya PAYE, NSSF, SHIF &amp; Housing Levy so Budgets knows your net pay.</span>
              </div>
              <form id="onboard-payroll-form" class="token-row">
                <input
                  class="input"
                  name="gross_kes"
                  type="number"
                  min="1"
                  step="1"
                  inputmode="numeric"
                  placeholder="e.g. 120000"
                />
                <button type="submit" id="save-onboard-payroll-btn" class="btn btn-soft">
                  ${payrollSaved ? "Saved ✓" : "Save"}
                </button>
              </form>
            </section>

            <footer class="onboard-foot">
              <button type="button" id="next-step-btn" class="btn btn-primary btn-block entry-pill-btn">
                Continue
              </button>
            </footer>
          </div>
        </div>
      `,
    );

    const genTokenBtn = outlet.querySelector("#gen-sms-token-btn");
    const tokenValEl = outlet.querySelector("#sms-token-value");
    const copyBtn = outlet.querySelector("#copy-token-btn");
    const fileInput = outlet.querySelector("#statement-file");
    const fileLabel = outlet.querySelector("#statement-file-label");
    const pdfExtra = outlet.querySelector("#pdf-extra");
    const pdfForm = outlet.querySelector("#pdf-onboard-form");
    const seedWalletsBtn = outlet.querySelector("#seed-wallets-btn");
    const payrollForm = outlet.querySelector("#onboard-payroll-form");
    const nextStepBtn = outlet.querySelector("#next-step-btn");

    genTokenBtn?.addEventListener("click", async () => {
      genTokenBtn.disabled = true;
      genTokenBtn.textContent = "Generating key…";
      try {
        const res = await api.post("/auth/tokens", {
          name: `Sync Key ${new Date().toISOString().slice(0, 10)}`,
          scope: "ingest",
        });
        tokenValue = res.token;
        showToast("Sync key generated.");
        draw();
      } catch (err) {
        showToast(err?.message || "Could not create sync key.");
        genTokenBtn.disabled = false;
        genTokenBtn.textContent = "Generate Sync Key";
      }
    });

    copyBtn?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(tokenValEl?.textContent || tokenValue);
        copyBtn.textContent = "Copied";
        showToast("Key copied to clipboard.");
      } catch {
        showToast("Select and copy the key manually.");
      }
    });

    fileInput?.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file) {
        fileLabel.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
        pdfExtra.hidden = false;
      }
    });

    pdfForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = fileInput.files?.[0];
      if (!file) return;

      const uploadBtn = outlet.querySelector("#upload-pdf-btn");
      const password = pdfForm.elements.pdf_password?.value || "";
      const fd = new FormData();
      fd.append("file", file);
      fd.append("provider_key", "auto");
      if (password) fd.append("password", password);

      uploadBtn.disabled = true;
      uploadBtn.textContent = "Importing statement…";
      try {
        const res = await api.upload("/import/statement", fd);
        const dupNote = res.duplicates_skipped ? ` (${res.duplicates_skipped} duplicates skipped)` : "";
        statementSummary = `Imported ${res.imported} entries into ${res.account_name}${dupNote}.`;
        showToast(statementSummary);
        draw();
      } catch (err) {
        showToast(err?.message || "Could not parse PDF statement.");
        uploadBtn.disabled = false;
        uploadBtn.textContent = "Upload & Import Statement";
      }
    });

    seedWalletsBtn?.addEventListener("click", async () => {
      seedWalletsBtn.disabled = true;
      seedWalletsBtn.textContent = "Creating wallets…";
      const starters = [
        { name: "M-Pesa", kind: "asset", subtype: "mpesa" },
        { name: "Bank", kind: "asset", subtype: "bank" },
        { name: "Cash", kind: "asset", subtype: "cash" },
      ];
      try {
        const existing = await api.get("/accounts");
        const names = new Set((existing.accounts || []).map((a) => a.name.toLowerCase()));
        for (const w of starters) {
          if (!names.has(w.name.toLowerCase())) {
            await api.post("/accounts", w);
          }
        }
        walletsReady = true;
        showToast("Starter wallets ready.");
        draw();
      } catch (err) {
        showToast(err?.message || "Could not create starter wallets.");
        seedWalletsBtn.disabled = false;
        seedWalletsBtn.textContent = "Create M-Pesa, Bank & Cash Wallets";
      }
    });

    payrollForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const minor = toMinor(payrollForm.elements.gross_kes?.value || "");
      if (!minor || minor <= 0) {
        showToast("Enter a monthly gross amount in KES.");
        return;
      }
      const btn = outlet.querySelector("#save-onboard-payroll-btn");
      btn.disabled = true;
      btn.textContent = "Saving…";
      try {
        await api.put("/budgets/payroll", { gross_minor: minor });
        payrollSaved = true;
        showToast("Salary & deductions calculated.");
        draw();
      } catch (err) {
        showToast(err?.message || "Could not save salary.");
        btn.disabled = false;
        btn.textContent = "Save";
      }
    });

    nextStepBtn?.addEventListener("click", () => {
      step = 2;
      draw();
    });
  }

  draw();
}
