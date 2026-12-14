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
const SHORT = { kept: "Kept", spent: "Spent", from_cash: "Had it", income: "New" };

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
          ? "Kept as cash, or spent? Answer them all in one tap."
          : "Cash you had, or new money? Your income counts it right once you say."}</span>
      </span>
      ${icon("chevron-right")}
    </button>
  `;
}

const DEFAULTS = [["ask", "Ask me"], ["kept", "Always kept"], ["spent", "Always spent"]];

/**
 * The sheet, built to be quick: a row's own button answers it at once (it leaves the list before
 * the server replies), ticked rows are answered together, "All kept"/"All spent" answer every
 * waiting withdrawal, and "Always kept/spent" answers new ones as they arrive. Home is refreshed
 * once, when the sheet closes, if anything changed.
 */
export function openQuestionsSheet(data, onChanged) {
  const sheet = document.getElementById("sheet");
  if (!sheet || !data) return;
  let open = [...(data.questions || [])];
  let total = data.count || open.length;
  const ticked = new Set();
  let changed = false;
  let current = null; // the saved default, once read
  let offer = null; // "kept" | "spent": offer to apply the new default to those waiting

  const withdrawals = () => open.filter((q) => q.type === WITHDRAWAL);
  const waiting = () => withdrawals().length + Math.max(0, total - open.length);

  const send = (answer, ids) => {
    changed = true;
    const type = answer === "from_cash" || answer === "income" ? DEPOSIT : WITHDRAWAL;
    const before = { open, total };
    const gone = open.filter((q) => q.type === type && (!ids || ids.includes(q.transaction_id)));
    open = open.filter((q) => !gone.includes(q));
    total = ids ? Math.max(open.length, total - gone.length) : open.filter((q) => q.type !== type).length;
    gone.forEach((q) => ticked.delete(q.transaction_id));
    cached = { questions: open, count: total };
    draw();
    api
      .post("/questions/answer-many", ids ? { answer, transaction_ids: ids } : { answer })
      .then((res) => {
        total = res.count;
        cached = { questions: open, count: total };
        draw();
      })
      .catch((err) => {
        ({ open, total } = before);
        cached = { questions: open, count: total };
        showToast(err?.message || "Could not save. Check your connection.");
        draw();
      });
  };

  const draw = () => {
    const w = withdrawals();
    const tickedNow = [...ticked].filter((id) => w.some((q) => q.transaction_id === id));
    const n = tickedNow.length || waiting();
    setHTML(
      sheet,
      html`
        <div class="sheet-body">
          <div class="sheet-head">
            <h2 class="sheet-title">Sort your cash</h2>
            <button type="button" class="sheet-close" data-close>Close</button>
          </div>
          <p class="field-hint"><strong>New cash withdrawals</strong></p>
          <div class="view-switch question-default" role="radiogroup" aria-label="New cash withdrawals">
            ${DEFAULTS.map(
              ([value, label]) => html`<button type="button" role="radio" class="view-switch-tab"
                aria-checked="${(current || "ask") === value}" data-default="${value}">${label}</button>`,
            )}
          </div>
          ${offer && w.length
            ? html`<button type="button" class="btn btn-soft btn-sm btn-block" data-apply="${offer}">Also mark the ${waiting()} waiting as ${offer}</button>`
            : ""}
          ${open.length
            ? html`
                <div class="question-tools">
                  <span class="field-hint">${tickedNow.length ? `${tickedNow.length} ticked` : "Tap Kept or Spent on each, or tick several."}</span>
                  ${w.length > 1
                    ? html`<button type="button" class="card-link" data-tick-all>${tickedNow.length === w.length ? "Clear" : "Tick all"}</button>`
                    : ""}
                </div>
                ${total > open.length ? html`<p class="field-hint">Showing the newest ${open.length} of ${total}. "All" answers every one.</p>` : ""}
                <ul class="rows">
                  ${open.map((q) => {
                    const [keep, other] = answersFor(q.type);
                    const tickable = q.type === WITHDRAWAL;
                    return html`
                      <li class="row question-row" data-q="${q.transaction_id}">
                        ${tickable
                          ? html`<input type="checkbox" class="question-tick" aria-label="Tick ${q.title}" ${ticked.has(q.transaction_id) ? "checked" : ""}>`
                          : ""}
                        <span class="row-main">
                          <span class="row-title">${q.title}</span>
                          <span class="row-meta">${formatDay(q.occurred_on)} · ${formatKES(q.amount_minor)}</span>
                        </span>
                        <button type="button" class="btn btn-soft btn-sm" data-answer="${keep}">${SHORT[keep]}</button>
                        <button type="button" class="btn btn-primary btn-sm" data-answer="${other}">${SHORT[other]}</button>
                      </li>
                    `;
                  })}
                </ul>
                ${w.length
                  ? html`<div class="question-actions question-bulk">
                      <button type="button" class="btn btn-soft" data-bulk="kept">${tickedNow.length ? `Kept (${n})` : `All kept (${n})`}</button>
                      <button type="button" class="btn btn-primary" data-bulk="spent">${tickedNow.length ? `Spent (${n})` : `All spent (${n})`}</button>
                    </div>`
                  : ""}
              `
            : html`<p class="field-hint">All sorted. Nothing is waiting.</p>`}
        </div>
      `,
    );
  };

  sheet.onclick = (e) => {
    if (e.target.closest("[data-close]")) return sheet.close();
    const row = e.target.closest("[data-q]");
    const btn = e.target.closest("[data-answer]");
    if (btn && row) return send(btn.dataset.answer, [row.dataset.q]);
    if (e.target.closest(".question-tick") && row) {
      if (ticked.has(row.dataset.q)) ticked.delete(row.dataset.q);
      else ticked.add(row.dataset.q);
      return draw();
    }
    if (e.target.closest("[data-tick-all]")) {
      const w = withdrawals().map((q) => q.transaction_id);
      if (w.every((id) => ticked.has(id))) ticked.clear();
      else w.forEach((id) => ticked.add(id));
      return draw();
    }
    const bulk = e.target.closest("[data-bulk]");
    if (bulk) {
      const ids = [...ticked].filter((id) => withdrawals().some((q) => q.transaction_id === id));
      return send(bulk.dataset.bulk, ids.length ? ids : null);
    }
    const apply = e.target.closest("[data-apply]");
    if (apply) {
      offer = null;
      return send(apply.dataset.apply, null);
    }
    const def = e.target.closest("[data-default]");
    if (def && def.dataset.default !== (current || "ask")) {
      const previous = current;
      current = def.dataset.default;
      draw();
      api
        .put("/questions/settings", { withdrawals: current, apply_to_open: false })
        .then(() => {
          showToast(current === "ask" ? "SyncHela will ask about each withdrawal." : `New withdrawals will be marked ${current === "kept" ? "kept as cash" : "spent"}.`);
          offer = current === "ask" ? null : current;
          draw();
        })
        .catch((err) => {
          current = previous;
          showToast(err?.message || "Could not save. Check your connection.");
          draw();
        });
    }
  };
  sheet.addEventListener(
    "close",
    () => {
      sheet.onclick = null;
      if (changed) onChanged?.();
    },
    { once: true },
  );
  draw();
  sheet.showModal();
  api
    .get("/questions/settings")
    .then((res) => {
      current = res.withdrawals;
      if (sheet.open) draw();
    })
    .catch(() => {});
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
