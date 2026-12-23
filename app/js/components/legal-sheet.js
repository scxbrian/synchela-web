import { $, html, setHTML } from "../lib/dom.js";

const LEGAL_DOCS = {
  terms: {
    title: "Terms of Service",
    updated: "Effective December 7, 2026 · Last Updated December 7, 2026",
    body: html`
      <p>
        Welcome to <strong>SyncHela</strong> (“SyncHela,” “we,” “our,” or “us”), a personal finance tracking and ledger
        management platform operated by <strong>SCX Labs</strong>, based in Eldoret, Kenya. By accessing or using the
        SyncHela web application (<code>synchela.scxlabs.co.ke</code>), mobile applications, or related APIs (collectively,
        the “Service”), you agree to be bound by these Terms of Service (“Terms”).
      </p>

      <h4>1. Eligibility &amp; Account Registration</h4>
      <ul>
        <li>You must be at least <strong>18 years old</strong> and capable of entering into a binding contract under the laws of Kenya to use the Service.</li>
        <li>You may register using an email address and password or via supported third-party authentication providers (Google Sign-In or Sign in with Apple).</li>
        <li>You are responsible for maintaining the confidentiality of your login credentials and for all activity occurring under your account. Notify us immediately at <strong>support@scxlabs.co.ke</strong> if you suspect unauthorized access.</li>
      </ul>

      <h4>2. Nature of the Service (Not Financial Advice)</h4>
      <p>SyncHela is a personal financial organization, transaction categorization, and ledger analytics tool.</p>
      <ul>
        <li><strong>No Financial, Tax, or Legal Advice:</strong> Nothing within SyncHela—including financial health scores, spending insights, category projections, or automated summaries—constitutes professional financial, investment, accounting, tax, or legal advice.</li>
        <li><strong>No Banking or Custodial Services:</strong> SyncHela is not a bank, microfinance institution, payment service provider, or mobile money operator. We do not hold, custody, transmit, or settle funds on your behalf.</li>
      </ul>

      <h4>3. Automated Ingestion &amp; User Data Accuracy</h4>
      <p>
        SyncHela allows you to log transactions manually or extract structured transaction metadata from mobile money SMS
        alerts (e.g., M-Pesa, Airtel Money), bank notifications, PDF statements, and uploaded receipts.
      </p>
      <p>
        Automated parsing relies on third-party message formats and optical character recognition (OCR), which may
        occasionally contain errors or misclassifications. <strong>You are solely responsible for reviewing and verifying the accuracy of your ledger entries.</strong>
      </p>

      <h4>4. Acceptable Use</h4>
      <p>You agree not to:</p>
      <ul>
        <li>Use the Service for money laundering, fraud, or any unlawful purpose under Kenyan or international law.</li>
        <li>Reverse-engineer, decompile, scrape, overload, or attempt to gain unauthorized access to SyncHela’s APIs, servers, or databases.</li>
        <li>Upload malicious files, scripts, or statements belonging to another individual without their explicit legal authorization.</li>
      </ul>

      <h4>5. Subscription Tiers &amp; Payments</h4>
      <p>
        SyncHela may offer both free and paid subscription tiers. If you subscribe to a paid plan, fees are billed in
        Kenyan Shillings (KES) or US Dollars (USD) via authorized payment processors (such as M-Pesa or card processors).
      </p>
      <p>
        Subscriptions renew automatically unless canceled prior to the renewal date. Except where required by Kenyan
        consumer protection law, fees paid are non-refundable once a billing cycle begins.
      </p>

      <h4>6. Intellectual Property</h4>
      <p>
        All software, UI designs, branding, logos, algorithms, and documentation associated with SyncHela and SCX Labs
        remain the exclusive intellectual property of SCX Labs.
      </p>
      <p>
        <strong>Your Data Remains Yours:</strong> You retain full ownership of all financial records, categories, and
        ledger entries you create or import into SyncHela.
      </p>

      <h4>7. Service Availability &amp; Limitation of Liability</h4>
      <p>
        The Service is provided on an <strong>“AS IS” and “AS AVAILABLE”</strong> basis. While we maintain regular
        backups and security controls, we do not guarantee uninterrupted uptime or error-free parsing.
      </p>
      <p>
        To the maximum extent permitted by the laws of the Republic of Kenya, SCX Labs shall not be liable for any
        indirect, incidental, consequential, or financial losses—including overdrafts, missed payments, tax penalties, or
        decisions made based on SyncHela insights—arising from your use of the Service.
      </p>

      <h4>8. Account Termination</h4>
      <p>
        You may delete your account and export or purge your data at any time through your account settings or by
        contacting support. We reserve the right to suspend or terminate accounts that violate these Terms or pose a
        security risk to the Service.
      </p>

      <h4>9. Governing Law &amp; Dispute Resolution</h4>
      <p>
        These Terms are governed by and construed in accordance with the <strong>Laws of the Republic of Kenya</strong>.
        Any dispute arising out of these Terms shall first be resolved amicably through good-faith negotiation. If
        unresolved within 30 days, the dispute shall be submitted to the competent courts of Kenya.
      </p>

      <h4>10. Contact Information</h4>
      <p>
        For questions regarding these Terms, please contact:<br />
        <strong>SCX Labs</strong> · Eldoret, Uasin Gishu County, Kenya<br />
        Email: <strong>legal@scxlabs.co.ke</strong>
      </p>
    `,
  },
  privacy: {
    title: "Privacy Policy",
    updated: "Effective December 7, 2026 · Last Updated December 23, 2026",
    body: html`
      <p>
        <strong>SCX Labs</strong> (“we,” “our,” or “us”) built <strong>SyncHela</strong> with privacy-by-design at its
        core. This Privacy Policy explains what information we collect, how we process it, and your rights under the
        <strong>Kenya Data Protection Act, 2019 (DPA)</strong> and applicable mobile platform policies (Google Play
        &amp; Apple App Store).
      </p>
      <p>
        <strong>We keep the transaction, not the message.</strong> When SyncHela reads a money SMS, it takes the amount, fee, currency, reference code, who it was with, the time and the balance, and the text itself is not kept. The one exception is a message from a sender we support that we can’t read yet: its text is kept for up to 30 days so we can learn that format, then deleted. If a later version reads it sooner, the text is deleted then. Message text is never written to our server logs.
      </p>

      <h4>1. Information We Collect</h4>
      <p>We collect only the minimum data necessary to operate your personal finance ledger:</p>
      <ul>
        <li><strong>Account &amp; Authentication Data:</strong> Your email address, display name, hashed password (if using email login), or OAuth account identifier from Google Sign-In or Sign in with Apple.</li>
        <li><strong>Structured Ledger &amp; Financial Metadata:</strong> Transaction amounts, dates/times, merchant or counterparty names, transaction reference codes, account labels, custom categories, notes, and budget targets you create or import.</li>
        <li><strong>Uploaded Statements:</strong> When you upload a PDF bank or mobile-money statement, our parser extracts line-item transaction data. Temporary upload files are deleted immediately after parsing is complete. If you send us a statement from a bank we don’t support yet, we keep that file until support is added, or for 30 days at most.</li>
        <li><strong>Scanned Receipts:</strong> When you scan a receipt, your phone reads its text and sends that text to SyncHela; the photo stays on your phone and is not uploaded. We keep the shop’s name and KRA PIN, the date, the items with their quantities and prices, the total and VAT, and the KRA control unit (CU) invoice number. A receipt is kept as its own record: it never adds to your spending, and it is linked to a payment only if you choose to link it. Your receipts and the prices on them are private to you and are not shared with other users. You can delete any receipt at any time.</li>
        <li><strong>Checking the messages on your phone (Android):</strong> If you turn on SMS capture, SyncHela first reads every money message already on your phone from the senders it supports, however old, so your history is complete from the first day. After that it reads new ones as they arrive, and looks again every week, and in full every 30 days, for any it missed. It keeps the amount, fee, balance, date, reference and who the payment was with. You can turn SMS capture off at any time.</li>
        <li><strong>Kenya Power tokens:</strong> From a KPLC token message SyncHela keeps the units bought, the amount, how much went to electricity and how much to other charges, and the last 4 digits of the meter number. The token number and the message itself are never kept.</li>
        <li><strong>Water bills (ELDOWAS):</strong> From your water company’s messages SyncHela keeps the bill amount, the balance owed and its date, payments received with their M-Pesa reference, and the last 4 digits of the account number. The name the message is addressed to and the message itself are not kept; safety notices are ignored.</li>
        <li><strong>Senders SyncHela can’t read yet:</strong> The phone also looks, on the phone only, for money messages from other banks, SACCOs and lenders, and tells you when it finds some. Those messages and the senders’ names are not sent to us unless you choose to share one, as below. You can turn this off in SMS capture.</li>
        <li><strong>Message formats you choose to share:</strong> In “Help add your bank” you can send us a message from a bank, SACCO, lender or MMF that SyncHela can’t read yet. It is masked on your device before it is sent: every digit, reference code, email address and link is removed, and any word you tap (such as a name) is hidden. Only what you see is sent. We keep it to add support for that sender, and delete it 30 days after support is added, or after one year at most.</li>
        <li><strong>Challenges you join:</strong> People in the same savings challenge see your display name, photo, the amount you saved since joining, your last top-up and its date, and your rank. They never see which account you use, its balance or your other transactions. Anyone with the code sees the challenge’s name, target, end date, who started it and how many people are in it. Leaving removes you from it at once.</li>
        <li><strong>Invites:</strong> If you use a friend’s invite code, we keep who invited whom. On Android the app also sends a code that stands for your phone; we keep only a scrambled form of it, to give one reward per phone. The person who invited you sees your first name and whether you finished setting up.</li>
        <li><strong>Notifications (Android):</strong> If you allow notifications, they reach your phone through Google’s Firebase service, which gives the app a code that stands for your phone. The text we send that way is general, such as “A bill is due tomorrow”: never a name, an amount or an account. The code is removed when you sign out or turn notifications off.</li>
        <li><strong>Technical &amp; Security Logs:</strong> Basic request metadata (such as IP address, device type, browser/OS version, and error diagnostics) used strictly for authentication security, rate limiting, and debugging.</li>
      </ul>

      <h4>2. How We Use Your Information</h4>
      <p>We process your data solely to:</p>
      <ul>
        <li>Authenticate your account and sync your financial ledger across web and mobile devices.</li>
        <li>Parse transaction alerts and statements into categorized ledger entries, and read scanned receipts into receipt records (shop, items and prices).</li>
        <li>Show you what you paid for items over time and suggest budgets from your own spending, bills and receipts, for your private viewing.</li>
        <li>Generate personal spending insights, cash-flow summaries, and financial health scores for your private viewing.</li>
        <li>Spot bills and subscriptions you pay regularly from your own transactions and track them for you. Reminders stay off unless you turn them on, and “Not a bill” stops tracking one for good.</li>
        <li>Maintain system security, prevent abuse, and respond to your support requests.</li>
      </ul>
      <p>
        <strong>We never sell, rent, or trade your personal or financial data to advertisers, data brokers, credit bureaus, or third parties.</strong>
      </p>

      <h4>3. Legal Basis for Processing (Kenya Data Protection Act, 2019)</h4>
      <p>Under Section 30 of the Kenya Data Protection Act, 2019, we process your personal data based on:</p>
      <ul>
        <li><strong>Contractual Necessity:</strong> To provide the ledger and syncing features you requested when creating an account.</li>
        <li><strong>Explicit Consent:</strong> When you voluntarily enable SMS parsing, grant notification/shortcut permissions, upload statements, or scan receipts. You may revoke this consent at any time.</li>
        <li><strong>Legitimate Interests:</strong> To secure our infrastructure against unauthorized access and fraud.</li>
      </ul>

      <h4>4. Data Storage, Security &amp; Cross-Border Transfers</h4>
      <ul>
        <li><strong>Security Measures:</strong> All data in transit is encrypted using TLS/HTTPS. Passwords are cryptographically hashed, and database access is restricted behind strict authentication and firewall controls.</li>
        <li><strong>Infrastructure &amp; Processors:</strong> SyncHela utilizes reputable infrastructure providers (such as Cloudflare for web edge delivery and secure cloud/dedicated database hosting). Where data is routed or processed outside Kenya, we ensure appropriate safeguards consistent with Section 48 of the Kenya Data Protection Act, 2019.</li>
        <li><strong>A copy on your phone:</strong> So the app opens at once and works without a connection, the mobile app keeps a copy of your ledger and figures in its own private storage on your phone. It is not included in phone backups, and it is deleted when you sign out or uninstall the app. If you add the home-screen widget, it shows your figures on your home screen; you can hide balances in the app.</li>
        <li><strong>Exchange rates:</strong> For accounts in other currencies, SyncHela fetches daily rates from a public exchange-rate service. Only currency codes are requested; nothing about you is sent.</li>
      </ul>

      <h4>5. Data Retention &amp; Deletion</h4>
      <p>We retain your structured ledger records for as long as your SyncHela account remains active.</p>
      <p>
        <strong>Right to Erasure:</strong> You can delete individual transactions, wipe your ledger, or permanently
        delete your entire account at any time. Upon account deletion, all associated personal and financial records are
        permanently purged from our active databases within <strong>30 days</strong>.
      </p>

      <h4>6. Your Rights Under Kenyan Law</h4>
      <p>As a data subject under the Kenya Data Protection Act, 2019, you have the right to:</p>
      <ul>
        <li><strong>Access</strong> a copy of the personal data we hold about you (including exporting your ledger).</li>
        <li><strong>Rectify</strong> inaccurate or incomplete transaction or profile information.</li>
        <li><strong>Erase</strong> your personal data and close your account.</li>
        <li><strong>Withdraw Consent</strong> for automated SMS/statement parsing at any time without affecting prior lawful processing.</li>
        <li><strong>Lodge a Complaint</strong> with the <strong>Office of the Data Protection Commissioner (ODPC)</strong> of Kenya if you believe your data rights have been infringed.</li>
      </ul>

      <h4>7. Children’s Privacy</h4>
      <p>
        SyncHela is not intended for individuals under 18 years of age. We do not knowingly collect personal data from minors.
      </p>

      <h4>8. Changes to This Privacy Policy</h4>
      <p>
        If we make material changes to how we handle your data, we will notify you via email or an in-app notice prior
        to the changes taking effect.
      </p>

      <h4>9. Contact Our Data Protection Contact</h4>
      <p>
        To exercise your data rights or ask privacy questions, please contact:<br />
        <strong>Data Protection Contact — SCX Labs</strong> · Eldoret, Uasin Gishu County, Kenya<br />
        Email: <strong>privacy@scxlabs.co.ke</strong>
      </p>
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

  const bodyEl = sheet.querySelector(".legal-sheet-body");
  if (bodyEl) bodyEl.scrollTop = 0;

  sheet.querySelector("#legal-sheet-close")?.addEventListener("click", () => sheet.close());
  sheet.querySelectorAll(".legal-tab").forEach((tab) => {
    tab.addEventListener("click", () => openLegalSheet(tab.dataset.doc));
  });

  if (!sheet.open) sheet.showModal();
}