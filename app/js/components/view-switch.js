// The switches that join several views into one tab (docs/app-layout.md):
// As on the phone (23 Dec 2026): Ledger is Transactions | Categories | Receipts | Tax, and Plan is
// Bills & subs · Budgets · Goals · Pay · Loans.
// Links rather than a toggle, so each view keeps its own address and Back works between them.
import { html } from "../lib/dom.js";

function viewSwitch(label, tabs, active) {
  return html`
    <nav class="view-switch" aria-label="${label}">
      ${tabs.map(([route, text]) => html`
        <a href="#${route}" class="view-switch-tab" ${active === route ? html`aria-current="page"` : ""}>${text}</a>
      `)}
    </nav>
  `;
}

export const ledgerSwitch = (active) =>
  viewSwitch("Ledger views", [["ledger", "Transactions"], ["categories", "Categories"], ["receipts", "Receipts"], ["tax", "Tax"]], active);

export const planSwitch = (active) =>
  viewSwitch("Plan views", [["bills", "Bills & subs"], ["budgets", "Budgets"], ["goals", "Goals"], ["pay", "Pay"], ["loans", "Loans"]], active);
