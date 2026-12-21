import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { errorNotice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { bindQuestionSection, questionSection } from "./questions.js";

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
    .replace(/^(?:Sent to|Received from|Pochi La Biashara ·)\s+/i, "")
    .trim();
  if (!rawName) return null;

  const digits = rawName.replace(/[\s\-()]/g, "");
  if (PHONE_RE.test(digits)) {
    return { matchType: "counterparty_ref", matchValue: digits, label: digits, isPhone: true };
  }

  return { matchType: "merchant_key", matchValue: rawName, label: rawName, isPhone: false };
}

function formatTimestamp(tx) {
  if (tx.occurred_at) {
    const d = new Date(tx.occurred_at);
    if (!Number.isNaN(d.getTime())) {
      const dateStr = d.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      const timeStr = d.toLocaleTimeString("en-KE", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      });
      return `${dateStr} · ${timeStr}`;
    }
  }
  return formatDayLong(tx.occurred_on);
}

function directionMeta(tx) {
  if (tx.kind === "income") {
    return {
      iconName: "income",
      sign: "+",
      tone: "pos",
      status: "Received",
    };
  }
  if (tx.kind === "transfer") {
    return {
      iconName: "transfer",
      sign: "",
      tone: "neutral",
      status: tx.to_account?.name ? `Moved to ${tx.to_account.name}` : "Transfer",
    };
  }
  return {
    iconName: "expense",
    sign: "-",
    tone: "neg",
    status: "Sent",
  };
}

function cleanSpotlightQuery(tx) {
  return (tx.counterparty_name || tx.title || "")
    .replace(/^(?:Sent to|Received from)\s+/i, "")
    .trim();
}

export async function render(outlet, { signal, params }) {
  const txId = params?.id;
  if (!txId) {
    location.hash = "#ledger";
    return;
  }

  setHTML(
    outlet,
    html`
      <div class="tx-detail-page">
        <div class="skeleton skeleton--strip"></div>
        <div class="skeleton skeleton--hero"></div>
        <div class="skeleton skeleton--card"></div>
      </div>
    `,
  );

  let tx = null;
  let categories = [];

  try {
    const [txRes, acctRes] = await Promise.all([
      api.get(`/transactions/${encodeURIComponent(txId)}`, { signal }),
      api.get("/accounts", { signal }).catch(() => ({ accounts: [] })),
    ]);
    tx = txRes.transaction;
    categories = (acctRes.accounts || []).filter((a) => a.kind === tx.kind);
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  if (signal.aborted || !tx) return;

  let editingField = null; // "title" | "category" | "note" | null
  let showRawNarration = false;

  function paint() {
    const dir = directionMeta(tx);
    const ruleTarget = tx.kind === "expense" || tx.kind === "income" ? extractRuleTarget(tx) : null;    
    const acctLine =
      tx.kind === "transfer" && tx.to_account?.name
        ? `${tx.account?.name || "Account"} → ${tx.to_account.name}`
        : tx.account?.name || "Account";

    setHTML(
      outlet,
      html`
        <div class="tx-detail-page">
          <header class="tx-topbar">
            <div class="tx-topbar-left">
              <button type="button" id="tx-back-btn" class="tx-ghost-btn" aria-label="Back">←</button>
              <h2 class="tx-topbar-title">Transaction</h2>
            </div>
            <button type="button" id="tx-share-btn" class="tx-ghost-btn" aria-label="Share receipt" title="Share receipt">
              ↗
            </button>
          </header>

          <section class="tx-hero">
            <div class="tx-hero-badge" data-tone="${dir.tone}">
              ${icon(dir.iconName)}
            </div>

            <button
              type="button"
              id="tx-spotlight-jump"
              class="tx-counterparty-btn"
              title="View all-time history for ${cleanSpotlightQuery(tx)}"
            >
              <span>${tx.title}</span>
              <span class="tx-counterparty-chevron" aria-hidden="true">›</span>
            </button>

            <div class="tx-hero-amount num" data-tone="${dir.tone}">
              ${dir.sign}${formatKES(tx.amount_minor)}
            </div>

            <p class="tx-hero-status">${dir.status}</p>
            <p class="tx-hero-meta">${formatTimestamp(tx)} · ${acctLine}</p>
            ${tx.exclude_from_totals
              ? html`<span class="tx-excluded-pill">Excluded from totals</span>`
              : ""}
          </section>

          ${questionSection(tx)}

          <div class="tx-section">
            <h3 class="tx-section-label">Details</h3>
            <section class="tx-group-card">
              <div class="tx-item">
                <div class="tx-item-left">
                  <span class="tx-item-icon">${icon("bank")}</span>
                  <div class="tx-item-body">
                    <div class="tx-item-title">Account</div>
                    <div class="tx-item-sub">${acctLine}</div>
                  </div>
                </div>
              </div>

              ${tx.external_ref
                ? html`
                    <div class="tx-item">
                      <div class="tx-item-left">
                        <span class="tx-item-icon">#</span>
                        <div class="tx-item-body">
                          <div class="tx-item-title">Reference code</div>
                          <div class="tx-item-sub num">${tx.external_ref}</div>
                        </div>
                      </div>
                      <button type="button" id="tx-copy-ref" class="tx-ghost-btn" aria-label="Copy reference code" title="Copy code">
                        ⧉
                      </button>
                    </div>
                  `
                : ""}

              <div class="tx-item">
                <div class="tx-item-left">
                  <span class="tx-item-icon">${icon("tag")}</span>
                  <div class="tx-item-body">
                    <div class="tx-item-title">Transaction fee</div>
                    <div class="tx-item-sub num">${formatKES(tx.fee_minor || 0)}</div>
                  </div>
                </div>
              </div>

              ${tx.balance_after_minor != null
                ? html`
                    <div class="tx-item">
                      <div class="tx-item-left">
                        <span class="tx-item-icon">${icon("wallet")}</span>
                        <div class="tx-item-body">
                          <div class="tx-item-title">Balance after</div>
                          <div class="tx-item-sub num">${formatKES(tx.balance_after_minor)}</div>
                        </div>
                      </div>
                    </div>
                  `
                : ""}
            </section>
          </div>

          <div class="tx-section">
            <h3 class="tx-section-label">Your notes</h3>
            <section class="tx-group-card">
              <div class="tx-item">
                <div class="tx-item-left">
                  <span class="tx-item-icon">✎</span>
                  <div class="tx-item-body">
                    <div class="tx-item-title">Name</div>
                    ${editingField === "title"
                      ? html`
                          <form id="tx-title-form" class="tx-inline-form">
                            <input class="input" name="title" value="${tx.title}" required autofocus>
                            <button type="submit" class="btn btn-primary">Save</button>
                          </form>
                        `
                      : html`<div class="tx-item-sub">${tx.title}</div>`}
                  </div>
                </div>
                ${editingField === "title"
                  ? ""
                  : html`<button type="button" class="tx-ghost-btn" data-edit-field="title" aria-label="Edit name">✎</button>`}
              </div>

              ${categories.length > 0
                ? html`
                    <div class="tx-item">
                      <div class="tx-item-left">
                        <span class="tx-item-icon">${icon("tag")}</span>
                        <div class="tx-item-body">
                          <div class="tx-item-title">Category</div>
                          ${editingField === "category"
                            ? html`
                                <form id="tx-cat-form" class="tx-inline-stack">
                                  <select class="input" name="category_id">
                                    ${categories.map(
                                      (c) =>
                                        html`<option value="${c.id}" ?selected="${c.name === tx.category}">${c.name}</option>`,
                                    )}
                                  </select>
                                  ${ruleTarget
                                    ? html`
                                        <label class="tx-rule-check">
                                          <input type="checkbox" name="remember_rule" checked>
                                          <span>Always categorize <strong>${ruleTarget.label}</strong> this way</span>
                                        </label>
                                      `
                                    : ""}
                                  <button type="submit" class="btn btn-primary">Apply category</button>
                                </form>
                              `
                            : html`<div class="tx-item-sub">${tx.category || "Uncategorised"}</div>`}
                        </div>
                      </div>
                      ${editingField === "category"
                        ? ""
                        : html`<button type="button" class="tx-ghost-btn" data-edit-field="category" aria-label="Change category">›</button>`}
                    </div>
                  `
                : ""}

              <div class="tx-item">
                <div class="tx-item-left">
                  <span class="tx-item-icon">≡</span>
                  <div class="tx-item-body">
                    <div class="tx-item-title">Note</div>
                    ${editingField === "note"
                      ? html`
                          <form id="tx-note-form" class="tx-inline-form">
                            <input class="input" name="note" value="${tx.note || ""}" placeholder="Add a note…" autofocus>
                            <button type="submit" class="btn btn-primary">Save</button>
                          </form>
                        `
                      : html`<div class="tx-item-sub">${tx.note || "Add a note"}</div>`}
                  </div>
                </div>
                ${editingField === "note"
                  ? ""
                  : html`<button type="button" class="tx-ghost-btn" data-edit-field="note" aria-label="Edit note">✎</button>`}
              </div>

              <div class="tx-item">
                <div class="tx-item-left">
                  <span class="tx-item-icon">⊘</span>
                  <div class="tx-item-body">
                    <div class="tx-item-title">Count in totals</div>
                    <div class="tx-item-sub">
                      ${tx.exclude_from_totals
                        ? "Excluded from income, spending, and insights"
                        : "Included in period income, spending, and insights"}
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  id="tx-count-totals"
                  class="tx-switch"
                  aria-label="Count in totals"
                  ?checked="${!tx.exclude_from_totals}"
                >
              </div>

              ${tx.note
                ? html`
                    <div class="tx-item">
                      <div class="tx-item-left">
                        <span class="tx-item-icon">💬</span>
                        <div class="tx-item-body">
                          <div class="tx-item-title">Original statement / SMS narration</div>
                          ${showRawNarration
                            ? html`<div class="tx-item-sub">${tx.note}</div>`
                            : html`<div class="tx-item-sub">Tap to inspect raw source text</div>`}
                        </div>
                      </div>
                      <button type="button" id="tx-toggle-raw" class="tx-ghost-btn" aria-label="Toggle raw text">
                        ${showRawNarration ? "▴" : "›"}
                      </button>
                    </div>
                  `
                : ""}
            </section>
          </div>
        </div>
      `,
    );

    bindQuestionSection(outlet, tx, (question) => {
      if (question && String(question.transaction_id) !== String(tx.id)) {
        // Answered from the entry it added, which is gone now: show the withdrawal and its answer.
        location.hash = `#tx/${encodeURIComponent(question.transaction_id)}`;
        return;
      }
      tx = { ...tx, question };
      paint();
    });

    outlet.querySelector("#tx-back-btn")?.addEventListener("click", () => {
      if (window.history.length > 1) window.history.back();
      else location.hash = "#ledger";
    });

    outlet.querySelector("#tx-share-btn")?.addEventListener("click", async () => {
      const summaryText = `${tx.title}: ${dir.sign}${formatKES(tx.amount_minor)} (${formatTimestamp(tx)})${
        tx.external_ref ? ` · Ref: ${tx.external_ref}` : ""
      }`;
      if (navigator.share) {
        try {
          await navigator.share({ title: tx.title, text: summaryText });
          return;
        } catch {
          /* fall back to clipboard */
        }
      }
      await navigator.clipboard?.writeText(summaryText);
      showToast("Receipt summary copied.");
    });

    outlet.querySelector("#tx-spotlight-jump")?.addEventListener("click", () => {
      const q = cleanSpotlightQuery(tx);
      if (q) sessionStorage.setItem("synchela_ledger_q", q);
      location.hash = "#ledger";
    });

    outlet.querySelector("#tx-copy-ref")?.addEventListener("click", async () => {
      if (!tx.external_ref) return;
      await navigator.clipboard?.writeText(tx.external_ref);
      showToast(`Copied ${tx.external_ref}`);
    });

    outlet.querySelector("#tx-count-totals")?.addEventListener("change", async (e) => {
      const nextExcluded = !e.target.checked;
      e.target.disabled = true;
      try {
        await api.patch(`/transactions/${tx.id}`, { exclude_from_totals: nextExcluded });
        tx.exclude_from_totals = nextExcluded;
        showToast(nextExcluded ? "Excluded from totals." : "Included in totals.");
        paint();
      } catch (err) {
        e.target.checked = !nextExcluded;
        showToast(err?.message || "Could not update setting.");
      } finally {
        e.target.disabled = false;
      }
    });

    outlet.querySelector("#tx-toggle-raw")?.addEventListener("click", () => {
      showRawNarration = !showRawNarration;
      paint();
    });

    outlet.querySelectorAll("[data-edit-field]").forEach((btn) =>
      btn.addEventListener("click", () => {
        editingField = btn.dataset.editField;
        paint();
      }),
    );

    outlet.querySelector("#tx-title-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = e.target.elements.title.value.trim();
      if (!val) return;
      await api.patch(`/transactions/${tx.id}`, { title: val });
      tx.title = val;
      editingField = null;
      showToast("Name updated.");
      paint();
    });

    outlet.querySelector("#tx-note-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = e.target.elements.note.value.trim() || null;
      await api.patch(`/transactions/${tx.id}`, { note: val });
      tx.note = val;
      editingField = null;
      showToast("Note saved.");
      paint();
    });

    outlet.querySelector("#tx-cat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const newCatId = e.target.elements.category_id.value;
      const rememberRule = Boolean(e.target.elements.remember_rule?.checked);
      const selectedCat = categories.find((c) => c.id === newCatId);
      if (!selectedCat) return;

      await api.patch(`/transactions/${tx.id}/category`, { category_id: newCatId });
      tx.category = selectedCat.name;

      let updatedPast = 0;
      if (rememberRule && ruleTarget && selectedCat.name !== "Uncategorised") {
        const res = await api.post("/rules", {
          match_type: ruleTarget.matchType,
          match_value: ruleTarget.matchValue,
          category_account_id: newCatId,
          apply_to_existing: true,
        });
        updatedPast = res?.updated_existing_entries || 0;
      }

      editingField = null;
      showToast(
        updatedPast > 0
          ? `Category saved & updated ${updatedPast} past ${updatedPast === 1 ? "entry" : "entries"}.`
          : "Category updated.",
      );
      paint();
    });
  }

  paint();
}