import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { categoryTile } from "../lib/category-badge.js";

function openCreateCategorySheet(defaultKind, onCreated) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 class="sheet-title">New category</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <form id="sheet-cat-form" class="stack" style="margin-top: var(--s-4);" novalidate>
          <p id="sheet-cat-err" class="form-error" role="alert" hidden></p>
          <label class="field">
            <span>Category name</span>
            <input
              class="input"
              name="name"
              type="text"
              maxlength="40"
              placeholder="e.g. Groceries, Client & Freelance, Chama"
              required
            >
          </label>
          <label class="field">
            <span>Type</span>
            <select class="input" name="kind">
              <option value="expense" ${defaultKind === "expense" ? "selected" : ""}>Expense (Money Out)</option>
              <option value="income" ${defaultKind === "income" ? "selected" : ""}>Income (Money In)</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary btn-block">Create category</button>
        </form>
      </div>
    `,
  );

  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());

  const form = sheet.querySelector("#sheet-cat-form");
  const errEl = sheet.querySelector("#sheet-cat-err");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = (form.name?.value || "").trim();
    const kind = form.kind?.value || defaultKind;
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
      sheet.close();
      await onCreated?.();
    } catch (err) {
      errEl.textContent = err?.message || "Could not create category.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  sheet.showModal();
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

  const reload = () => render(outlet, { signal });

  const expenseCats = categories.filter((c) => c.kind === "expense");
  const incomeCats = categories.filter((c) => c.kind === "income");

  const renderGroup = (title, kind, items) => html`
    <section class="card stack" aria-label="${title}">
      <div class="card-head">
        <h2 class="card-title">${title}</h2>
        <span class="eyebrow">${items.length}</span>
      </div>
      <div class="cat-grid-4x2">
        ${items.map(
          (c) => html`
            <button
              type="button"
              class="cat-tile"
              data-cat-id="${c.id}"
              title="${c.name}"
            >
              ${categoryTile(c.name, c.kind)}
              <span class="cat-tile-name">${c.name}</span>
            </button>
          `,
        )}
        <button
          type="button"
          class="cat-tile cat-tile--add"
          data-add-kind="${kind}"
          aria-label="Add ${kind} category"
        >
          <span class="cat-tile-icon" aria-hidden="true">+</span>
          <span class="cat-tile-name">Add</span>
        </button>
      </div>
    </section>
  `;

  setHTML(
    outlet,
    html`
      <div class="stack">
        <div class="card-head" style="padding-inline: 2px;">
          <span class="eyebrow">Tap a box to view entries</span>
          <button type="button" id="retro-cat-btn" class="chip-btn">Auto-categorize past</button>
        </div>

        ${renderGroup("Expense", "expense", expenseCats)}
        ${renderGroup("Income", "income", incomeCats)}

        ${categories.length === 0
          ? notice({
              title: "Organize your money",
              body: "Tap + Add in either box above to create your first category.",
            })
          : ""}
      </div>
    `,
  );

  outlet.querySelector("#retro-cat-btn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await api.post("/categories/recategorize", {});
      const updated = res?.updated ?? res?.count ?? 0;
      showToast(`Updated ${updated} past ${updated === 1 ? "transaction" : "transactions"}.`);
    } catch (err) {
      showToast(err?.message || "Could not run auto-categorization.");
    } finally {
      btn.disabled = false;
    }
  });

  outlet.addEventListener("click", (e) => {
    const addBtn = e.target.closest("[data-add-kind]");
    if (addBtn) {
      openCreateCategorySheet(addBtn.dataset.addKind, reload);
      return;
    }

    const tile = e.target.closest("[data-cat-id]");
    if (tile) {
      location.hash = `#category/${encodeURIComponent(tile.dataset.catId)}`;
    }
  });
}