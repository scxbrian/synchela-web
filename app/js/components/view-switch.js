// The switches that join several views into one tab (docs/app-layout.md):
// Ledger is Transactions | Categories | Receipts, and Plan is Budgets · Bills & loans · Goals · Pay · Tax.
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
  viewSwitch("Ledger views", [["ledger", "Transactions"], ["categories", "Categories"], ["receipts", "Receipts"]], active);

export const planSwitch = (active) =>
  viewSwitch("Plan views", [["budgets", "Budgets"], ["bills", "Bills & loans"], ["goals", "Goals"], ["pay", "Pay"], ["tax", "Tax"]], active);
