import { $, html, setHTML } from "../lib/dom.js";

const LEGAL_DOCS = {
  terms: {
    title: "Terms of Service",
    updated: "Effective December 7, 2026 · SCX Labs (Eldoret, Kenya)",
    body: html`
      <h4>1. Eligibility &amp; Account Registration</h4>
      <p>You must be at least 18 years old and capable of forming a binding contract under the laws of Kenya to use SyncHela. You are responsible for safeguarding your login credentials and all activity under your account.</p>

      <h4>2. Not Financial, Tax, or Legal Advice</h4>
      <p>SyncHela is a personal ledger and financial analytics tool operated by SCX Labs. Insights, health scores, and projections are for informational purposes only and do not constitute financial, investment, tax, or legal advice. SyncHela is not a bank or mobile money operator and never holds or transmits your funds.</p>

      <h4>3. Automated SMS &amp; Statement Parsing</h4>
      <p>Automated extraction from M-Pesa/bank SMS alerts, PDFs, and receipts relies on third-party message formats and OCR, which may occasionally misclassify entries. You remain responsible for verifying your ledger records.</p>

      <h4>4. Acceptable Use &amp; Ownership</h4>
      <p>You retain full ownership of all financial data you enter or import. You agree not to reverse-engineer, scrape, overload, or use the Service for unlawful activity.</p>

      <h4>5. Limitation of Liability &amp; Governing Law</h4>
      <p>The Service is provided “as is.” To the fullest extent permitted by the Laws of the Republic of Kenya, SCX Labs is not liable for indirect or consequential financial losses. These Terms are governed by the Laws of the Republic of Kenya.</p>
    `,
  },
  privacy: {
    title: "Privacy Policy",
    updated: "Effective December 7, 2026 · Kenya Data Protection Act, 2019 Compliant",
    body: html`
      <h4>1. Raw SMS Bodies Are Never Stored</h4>
      <p>When you use SyncHela’s SMS parsing features, raw SMS message bodies are processed transiently in memory solely to extract structured transaction metadata (amount, reference code, counterparty, timestamp, and balance) and are discarded immediately—never written to persistent databases or logs.</p>

      <h4>2. Information We Collect</h4>
      <p>We collect only your account credentials (email/hashed password or Google/Apple OAuth ID), structured ledger records, and temporary uploaded statement files (deleted immediately after parsing).</p>

      <h4>3. How We Use &amp; Protect Your Data</h4>
      <p>Your data is used strictly to sync your ledger, categorize transactions, and generate private insights. We never sell, rent, or trade your data to advertisers, data brokers, or credit bureaus. All traffic is encrypted via TLS/HTTPS.</p>

      <h4>4. Your Rights &amp; Data Deletion</h4>
      <p>Under the Kenya Data Protection Act, 2019, you may access, export, rectify, or permanently erase your account and all associated records at any time (purged from active databases within 30 days), or lodge a complaint with the Office of the Data Protection Commissioner (ODPC).</p>
    `,
  },
};

export function openLegalSheet(docKey = "terms") {
  const sheet = $("#sheet");
  const doc = LEGAL_DOCS[docKey] || LEGAL_DOCS.terms;
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="legal-sheet">
        <div class="legal-sheet-head">
          <div>
            <h2 class="legal-sheet-title">${doc.title}</h2>
            <p class="legal-sheet-meta">${doc.updated}</p>
          </div>
          <button type="button" id="legal-sheet-close" class="sheet-close" aria-label="Close">Done</button>
        </div>

        <div class="legal-tabs" role="tablist">
          <button type="button" class="legal-tab ${docKey === "terms" ? "is-active" : ""}" data-doc="terms">
            Terms of Service
          </button>
          <button type="button" class="legal-tab ${docKey === "privacy" ? "is-active" : ""}" data-doc="privacy">
            Privacy Policy
          </button>
        </div>

        <div class="legal-sheet-body">${doc.body}</div>
      </div>
    `
  );

  sheet.querySelector("#legal-sheet-close")?.addEventListener("click", () => sheet.close());
  sheet.querySelectorAll(".legal-tab").forEach((tab) => {
    tab.addEventListener("click", () => openLegalSheet(tab.dataset.doc));
  });

  if (!sheet.open) sheet.showModal();
}