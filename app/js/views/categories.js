import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { icon } from "../components/icon.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { categoryTile } from "../lib/category-badge.js";
import { ledgerSwitch } from "../components/view-switch.js";

const MAX_VISIBLE_TILES = 6; // 2 columns x 3 rows max

function openCreateCategorySheet(kind, onCreated) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;

  const isIncome = kind === "income";
  const title = isIncome ? "New income category" : "New expense category";
  const placeholder = isIncome
    ? "e.g. Client & Freelance, Salary, Chama Payouts"
    : "e.g. Groceries, Transport, Rent & Bills";

  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">${title}</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <form id="sheet-cat-form" class="stack form-stack--mt4" novalidate>
          <p id="sheet-cat-err" class="form-error" role="alert" hidden></p>
          <label class="field">
            <span>Category name</span>
            <input
              class="input"
              name="name"
              type="text"
              maxlength="40"
              placeholder="${placeholder}"
              required
            >
          </label>
          <button type="submit" class="btn btn-primary btn-block">Create category</button>
        </form>
      </div>
    `,
  );

  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };
  sheet.querySelector("[data-close]")?.addEventListener("click", close);

  const form = sheet.querySelector("#sheet-cat-form");
  const errEl = sheet.querySelector("#sheet-cat-err");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = (form.name?.value || "").trim();
    const btn = form.querySelector("button[type='submit']");

    errEl.hidden = true;
    if (!name) {
      errEl.textContent = "Enter a category name.";
      errEl.hidden = false;
      return;
    }

    btn.disabled = true;
    try {
      await api.post("/accounts", { name, kind });
      showToast(`Created "${name}".`);
      close();
      await onCreated?.();
    } catch (err) {
      errEl.textContent = err?.message || "Could not create category.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");
  sheet.querySelector("input[name='name']")?.focus();
}

export async function render(outlet, { signal }) {
  setHTML(
    outlet,
    html`
      <div class="stack" aria-hidden="true">
        <div class="skeleton skeleton--hero"></div>
        <div class="skeleton skeleton--card"></div>
      </div>
    `,
  );

  let categories = [];
  try {
    const res = await api.get("/accounts", { signal });
    const all = res.accounts || [];
    categories = all.filter((a) => a.kind === "expense" || a.kind === "income");
  } catch (err) {
    if (isAbort(err)) return;
    throw err;
  }
  if (signal.aborted) return;

  const expanded = { expense: false, income: false };
  const reload = () => render(outlet, { signal });

  const expenseCats = categories.filter((c) => c.kind === "expense");
  const incomeCats = categories.filter((c) => c.kind === "income");

  function paint() {
    const renderGroup = (title, kind, items, emptyMsg) => {
      const isExpanded = expanded[kind];
      const hasMore = items.length > MAX_VISIBLE_TILES;
      const visibleItems = isExpanded ? items : items.slice(0, MAX_VISIBLE_TILES);

      return html`
        <section class="card stack" aria-label="${title}">
          <div class="cat-section-head">
            <div class="cat-section-title-wrap">
              <h2 class="card-title">${title}</h2>
              <span class="eyebrow">${items.length}</span>
            </div>
            <button
              type="button"
              class="chip-btn cat-add-btn"
              data-add-kind="${kind}"
              aria-label="Add ${kind} category"
            >
              + Add
            </button>
          </div>

          ${items.length === 0
            ? html`<p class="eyebrow">${emptyMsg}</p>`
            : html`
                <div class="cat-grid-2x3">
                  ${visibleItems.map(
                    (c) => html`
                      <button
                        type="button"
                        class="cat-tile"
                        data-cat-id="${c.id}"
                        title="${c.name}"
                      >
                        ${categoryTile(c.name, c.kind)}
                        <span class="cat-tile-body">
                          <span class="cat-tile-name">${c.name}</span>
                          <span class="cat-tile-meta">View entries</span>
                        </span>
                        <span class="cat-tile-chevron" aria-hidden="true">${icon("chevron-right")}</span>
                      </button>
                    `,
                  )}
                </div>
              `}

          ${hasMore
            ? html`
                <button
                  type="button"
                  class="btn btn-soft btn-block cat-see-all-btn"
                  data-toggle-expand="${kind}"
                >
                  ${isExpanded ? "Show less" : `See all (${items.length})`}
                </button>
              `
            : ""}
        </section>
      `;
    };

    setHTML(
      outlet,
      html`
        <div class="stack">
          ${ledgerSwitch("categories")}
          <div class="card-head card-head--pad-x2">
            <span class="eyebrow">Tap a category to view entries</span>
            <button type="button" id="retro-cat-btn" class="chip-btn">Auto-categorize past</button>
          </div>

          ${renderGroup("Expense", "expense", expenseCats, "No expense categories yet.")}
          ${renderGroup("Income", "income", incomeCats, "No income categories yet.")}

          ${categories.length === 0
            ? notice({
                title: "Organize your money",
                body: "Tap + Add on Expense or Income above to create your first category.",
              })
            : ""}
        </div>
      `,
    );
  }

  paint();

  const onClick = async (e) => {
    const retroBtn = e.target.closest("#retro-cat-btn");
    if (retroBtn) {
      retroBtn.disabled = true;
      try {
        let updated = 0;
        try {
          const res = await api.post("/categories/recategorize", {});
          updated = Number(res?.updated ?? res?.count ?? 0);
        } catch {
          updated = 0;
        }

        if (updated === 0 && categories.length > 0) {
          const txRes = await api.get("/transactions", { query: { all_time: true, limit: 200, offset: 0 } });
          const allTxs = txRes?.transactions || [];
          const buckets = new Map();

          for (const tx of allTxs) {
            if (tx.category && tx.category !== "Uncategorised" && tx.category !== "Uncategorised Income") {
              continue;
            }
            const haystack = `${tx.title || ""} ${tx.note || ""} ${tx.counterparty || ""}`.toLowerCase();
            const match = categories.find((cat) => {
              if (cat.kind !== tx.kind) return false;
              const tokens = String(cat.name || "")
                .toLowerCase()
                .split(/[\s/&,-]+/)
                .filter((t) => t.length >= 3);
              return tokens.some((tok) => haystack.includes(tok));
            });
            if (match) {
              const list = buckets.get(match.id) || [];
              list.push(tx.id);
              buckets.set(match.id, list);
            }
          }

          for (const [targetCatId, ids] of buckets.entries()) {
            const r = await api.post(`/categories/${encodeURIComponent(targetCatId)}/entries`, {
              transaction_ids: ids,
            });
            updated += Number(r?.updated ?? ids.length);
          }
        }

        showToast(
          updated > 0
            ? `Categorized ${updated} past ${updated === 1 ? "entry" : "entries"}.`
            : "No uncategorised entries matched existing category names yet.",
        );
        await reload();
      } catch (err) {
        showToast(err?.message || "Could not run auto-categorization.");
      } finally {
        retroBtn.disabled = false;
      }
      return;
    }

    const addBtn = e.target.closest("[data-add-kind]");
    if (addBtn) {
      openCreateCategorySheet(addBtn.dataset.addKind, reload);
      return;
    }

    const toggleBtn = e.target.closest("[data-toggle-expand]");
    if (toggleBtn) {
      const kind = toggleBtn.dataset.toggleExpand;
      expanded[kind] = !expanded[kind];
      paint();
      return;
    }

    const tile = e.target.closest("[data-cat-id]");
    if (tile) {
      location.hash = `#category/${encodeURIComponent(tile.dataset.catId)}`;
    }
  };

  outlet.addEventListener("click", onClick, { signal });
}