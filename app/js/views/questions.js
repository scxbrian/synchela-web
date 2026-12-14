// Cash withdrawals and deposits waiting for an answer (the API's services/questions.py).
//
// Cash from an agent or ATM is posted as a move into the Cash wallet, then SyncHela asks:
//   cash_withdrawal: "kept" (it stays in Cash) or "spent" (a spending entry from Cash is added)
//   cash_deposit:    "from_cash" (cash you had) or "income" (new money: an income entry is added)
// An answer can be changed later on the transaction page; the server undoes the added entry.

import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { showToast } from "../components/toast.js";

const WITHDRAWAL = "cash_withdrawal";
const DEPOSIT = "cash_deposit";

let cached = null;

export async function loadQuestions({ signal } = {}) {
  cached = await api.get("/questions", { signal });
  return cached;
}

export function cachedQuestions() {
  return cached;
}

/** [leave as posted, add the linked entry] for a question type. */
function answersFor(type) {
  return type === DEPOSIT ? ["from_cash", "income"] : ["kept", "spent"];
}

const LABELS = { kept: "Kept as cash", spent: "Spent it", from_cash: "Cash I had", income: "New money" };

function prompt(type) {
  return type === DEPOSIT ? "Was this cash you already had, or new money?" : "Did you keep this cash, or spend it?";
}

/** Home's card; empty when nothing is waiting. Click is handled by [data-open-questions]. */
export function questionsCard(data) {
  const open = data?.questions || [];
  const count = data?.count || 0;
  if (!count || !open.length) return html``;
  const withdrawals = open.filter((q) => q.type === WITHDRAWAL).length;
  const noun =
    withdrawals === count
      ? `cash ${count === 1 ? "withdrawal" : "withdrawals"}`
      : withdrawals === 0
        ? `cash ${count === 1 ? "deposit" : "deposits"}`
        : "cash entries";
  return html`
    <button type="button" class="card bills-nudge questions-card" data-open-questions>
      <span class="tile tile--circle" data-cat-tone="green">${icon("wallet")}</span>
      <span class="row-main">
        <span class="row-title">${count} ${noun} to sort</span>
        <span class="row-meta">${withdrawals > 0
          ? "Kept as cash, or spent? Your totals count it right once you say."
          : "Cash you had, or new money? Your income counts it right once you say."}</span>
      </span>
      ${icon("chevron-right")}
    </button>
  `;
}

/** The sheet: every open question with its two answers, and "leave the rest as cash". */
export function openQuestionsSheet(data, onChanged) {
  const sheet = document.getElementById("sheet");
  if (!sheet || !data) return;
  let open = [...(data.questions || [])];

  const draw = () => {
    if (!open.length) {
      sheet.close();
      return;
    }
    setHTML(
      sheet,
      html`
        <div class="sheet-body">
          <div class="sheet-head">
            <h2 class="sheet-title">Sort your cash</h2>
            <button type="button" class="sheet-close" data-close>Close</button>
          </div>
          <p class="field-hint">Cash from an agent or ATM is moved to your Cash wallet. If you spent it, say so and it counts as spending. You can change an answer later on the transaction.</p>
          ${data.count > open.length ? html`<p class="field-hint">Showing the newest ${open.length} of ${data.count}.</p>` : ""}
          <ul class="rows">
            ${open.map((q) => {
              const [keep, other] = answersFor(q.type);
              return html`
                <li class="row question-row" data-q="${q.transaction_id}">
                  <span class="row-main">
                    <span class="row-title">${q.title}</span>
                    <span class="row-meta">${formatDay(q.occurred_on)}</span>
                  </span>
                  <span class="num">${formatKES(q.amount_minor)}</span>
                  <span class="question-actions">
                    <button type="button" class="btn btn-soft btn-sm" data-answer="${keep}">${LABELS[keep]}</button>
                    <button type="button" class="btn btn-primary btn-sm" data-answer="${other}">${LABELS[other]}</button>
                  </span>
                </li>
              `;
            })}
          </ul>
          <button type="button" class="btn btn-soft btn-block" data-accept-all>Leave the rest as cash</button>
        </div>
      `,
    );
  };

  sheet.onclick = async (e) => {
    if (e.target.closest("[data-close]")) return sheet.close();
    const all = e.target.closest("[data-accept-all]");
    const btn = e.target.closest("[data-answer]");
    if (!all && !btn) return;
    sheet.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    try {
      if (all) {
        const { answered } = await api.post("/questions/accept-all", {});
        showToast(answered === 1 ? "1 entry left as cash." : `${answered} entries left as cash.`);
        open = [];
      } else {
        const id = btn.closest("[data-q]").dataset.q;
        await api.post(`/transactions/${encodeURIComponent(id)}/answer`, { answer: btn.dataset.answer });
        showToast(`${LABELS[btn.dataset.answer]}.`);
        open = open.filter((q) => q.transaction_id !== id);
      }
      cached = { questions: open, count: Math.max(0, (data.count || 0) - ((data.questions || []).length - open.length)) };
      onChanged?.();
    } catch (err) {
      showToast(err?.message || "Could not save. Check your connection.");
    }
    draw();
  };
  sheet.addEventListener("close", () => { sheet.onclick = null; }, { once: true });
  draw();
  sheet.showModal();
}

/** The transaction page's section, for a transaction whose `question` is set. */
export function questionSection(tx) {
  const q = tx.question;
  if (!q) return "";
  const [keep, other] = answersFor(q.type);
  const deposit = q.type === DEPOSIT;
  const status =
    q.answer == null
      ? "Not answered yet. Until you do, it stays in your Cash wallet."
      : q.answer === keep
        ? deposit ? "You said this was cash you had." : "You said you kept it: it's in your Cash wallet."
        : deposit ? "You said this was new money: it counts as income." : "You said you spent it: it counts as spending.";
  let link = "";
  if (String(tx.id) === String(q.linked_transaction_id)) {
    link = html`<a class="card-link" href="#tx/${encodeURIComponent(q.transaction_id)}">${deposit ? "See the cash deposit" : "See the cash withdrawal"}</a>`;
  } else if (q.linked_transaction_id) {
    link = html`<a class="card-link" href="#tx/${encodeURIComponent(q.linked_transaction_id)}">${deposit ? "See or recategorise the income entry" : "See or recategorise the spending entry"}</a>`;
  }
  return html`
    <div class="tx-section">
      <section class="tx-group-card question-card" data-question="${q.transaction_id}">
        <p class="row-title">${prompt(q.type)}</p>
        <p class="row-meta">${status}</p>
        <div class="question-actions">
          ${[keep, other].map(
            (a) => html`<button type="button" class="btn ${q.answer === a ? "btn-primary" : "btn-soft"} btn-sm" data-answer="${a}" aria-pressed="${q.answer === a}">${LABELS[a]}</button>`,
          )}
        </div>
        ${link}
      </section>
    </div>
  `;
}

/** Wires the section's buttons; [onAnswered] gets the updated question. */
export function bindQuestionSection(root, tx, onAnswered) {
  const card = root.querySelector("[data-question]");
  if (!card) return;
  card.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-answer]");
    if (!btn || btn.getAttribute("aria-pressed") === "true") return;
    card.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    try {
      const res = await api.post(`/transactions/${encodeURIComponent(card.dataset.question)}/answer`, { answer: btn.dataset.answer });
      cached = null;
      showToast(`${LABELS[btn.dataset.answer]}.`);
      onAnswered?.(res.question);
    } catch (err) {
      showToast(err?.message || "Could not save. Check your connection.");
      card.querySelectorAll("button").forEach((b) => { b.disabled = false; });
    }
  });
}
