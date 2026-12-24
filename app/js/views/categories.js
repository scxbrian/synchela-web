import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { icon } from "../components/icon.js";
import { notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { categoryTile } from "../lib/category-badge.js";
import { ledgerSwitch } from "../components/view-switch.js";
import { formatKES } from "../lib/money.js";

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

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/**
 * Auto-categorise past payments (24 Dec 2026): checks every category, rule and payment first,
 * shows what would be filed (untick a group to leave it), the payees it couldn't decide and
 * rules that disagree with past filing. Applying files one batch that Undo puts back.
 */
function openAutofileSheet(onChanged) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const skip = new Set();
  let preview = null;
  let done = null;
  let error = "";
  let busy = false;
  let status = "Checking every category, rule and payment…";

  const close = () => {
    if (typeof sheet.close === "function" && sheet.open) sheet.close();
    else sheet.removeAttribute("open");
  };

  const groupRow = (g) => html`
    <label class="autofile-row">
      <input type="checkbox" data-skip="${g.key}" ${skip.has(g.key) ? "" : "checked"}>
      <span class="autofile-main">
        <strong>${g.category}${g.new_category ? " (new)" : ""}</strong>
        <span class="autofile-sub">${g.payees.map((p) => (p.count > 1 ? `${p.name} (${p.count})` : p.name)).join(", ")}${g.more_payees ? ` +${g.more_payees} more` : ""}</span>
      </span>
      <span class="autofile-num"><strong>${String(g.count)}</strong><span class="autofile-sub">${formatKES(g.total_minor, { cents: false })}</span></span>
    </label>
  `;

  const body = () => {
    if (done?.undone != null) return html`<p>Put back: ${String(done.undone)} ${plural(done.undone, "payment")} are Uncategorised again.</p>`;
    if (done) {
      return html`<p>Filed ${String(done.moved)} ${plural(done.moved, "payment")}.${done.rules ? ` Saved ${done.rules} ${plural(done.rules, "rule")}, so new messages from those payees file themselves.` : ""} Undo puts them all back.</p>`;
    }
    if (!preview) return html`<p class="muted">${status}</p>`;
    const c = preview.checked;
    const bySource = new Map();
    for (const g of preview.groups) {
      if (!bySource.has(g.source_label)) bySource.set(g.source_label, []);
      bySource.get(g.source_label).push(g);
    }
    return html`
      <p class="muted">Checked ${String(c.categories)} ${plural(c.categories, "category", "categories")}, ${String(c.rules)} ${plural(c.rules, "rule")} and ${String(c.uncategorised)} uncategorised ${plural(c.uncategorised, "payment")}, however old. Nothing you filed yourself is moved.</p>
      ${preview.groups.length ? "" : html`<p><strong>Nothing to file right now.</strong></p>`}
      ${[...bySource.entries()].map(([label, groups]) => html`<p class="eyebrow">${label}</p>${groups.map(groupRow)}`)}
      ${preview.questions.length
        ? html`
            <p class="eyebrow">Couldn't decide</p>
            <p class="autofile-sub">File one payment of these by hand and SyncHela files the rest of that payee for you.</p>
            ${preview.questions.map((q) => html`
              <div class="autofile-row">
                <span class="autofile-main">
                  <strong>${q.payee}</strong>
                  ${q.filed_as.length ? html`<span class="autofile-sub">Filed before as ${q.filed_as.map((f) => `${f.name} (${f.count})`).join(", ")}</span>` : ""}
                </span>
                <span class="autofile-num autofile-sub">${String(q.count)} · ${formatKES(q.total_minor, { cents: false })}</span>
              </div>
            `)}
            ${preview.more_questions ? html`<p class="autofile-sub">…and ${String(preview.more_questions)} more payees.</p>` : ""}
          `
        : ""}
      ${preview.rule_conflicts.length
        ? html`
            <p class="eyebrow">Rules to check</p>
            ${preview.rule_conflicts.map((r) => html`<p class="autofile-sub">${r.value}: your rule says ${r.rule_category}, but you filed ${String(r.count)} of ${String(r.of)} payments as ${r.usually_filed_as}.</p>`)}
          `
        : ""}
    `;
  };

  const footer = () => {
    if (done?.undone != null) return html`<button type="button" class="btn btn-primary btn-block" data-close>Close</button>`;
    if (done) {
      return html`<div class="autofile-actions">
        ${done.batch_id ? html`<button type="button" class="btn btn-soft" data-undo ${busy ? "disabled" : ""}>${busy ? "Undoing…" : "Undo"}</button>` : ""}
        <button type="button" class="btn btn-primary" data-close>Done</button>
      </div>`;
    }
    if (!preview?.can_file) return "";
    const n = preview.groups.filter((g) => !skip.has(g.key)).reduce((a, g) => a + g.count, 0);
    return html`<button type="button" class="btn btn-primary btn-block" data-apply ${busy || n === 0 ? "disabled" : ""}>${busy ? "Filing…" : `File ${n} ${plural(n, "payment")}`}</button>`;
  };

  const paint = () => {
    setHTML(
      sheet,
      html`
        <div class="sheet-body">
          <div class="sheet-head">
            <h2 class="sheet-title">Auto-categorise past payments</h2>
            <button type="button" class="sheet-close" data-close>Close</button>
          </div>
          <div class="stack form-stack--mt4">
            ${error ? html`<p class="form-error" role="alert">${error}</p>` : ""}
            ${body()}
            ${footer()}
          </div>
        </div>
      `,
    );
  };

  sheet.onclick = async (e) => {
    if (e.target.closest("[data-close]")) {
      close();
      return;
    }
    const box = e.target.closest("[data-skip]");
    if (box) {
      if (box.checked) skip.delete(box.dataset.skip);
      else skip.add(box.dataset.skip);
      paint();
      return;
    }
    const apply = e.target.closest("[data-apply]");
    const undo = e.target.closest("[data-undo]");
    if (!apply && !undo) return;
    busy = true;
    error = "";
    paint();
    try {
      if (apply) done = await api.post("/categories/autofile", { skip: [...skip] });
      else done = { ...done, undone: (await api.post("/categories/autofile/undo", { batch_id: done.batch_id })).restored };
      await onChanged?.();
    } catch (err) {
      error = err?.message || "That didn't work. Try again.";
    } finally {
      busy = false;
      paint();
    }
  };

  // The sheet is shared with other pages: drop this handler once it closes.
  sheet.addEventListener("close", () => { sheet.onclick = null; }, { once: true });
  paint();
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal();
  else sheet.setAttribute("open", "");
  api
    .get("/categories/autofile")
    .then((p) => {
      preview = p;
    })
    .catch((err) => {
      error = err?.message || "Couldn't check your payments.";
      status = "";
    })
    .finally(paint);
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
            <button type="button" id="retro-cat-btn" class="chip-btn">Auto-categorise past</button>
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
    if (e.target.closest("#retro-cat-btn")) {
      openAutofileSheet(reload);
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