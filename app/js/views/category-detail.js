import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong, formatRange } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { errorNotice, notice } from "../components/notice.js";
import { transactionRow } from "../components/transaction-row.js";
import { showToast } from "../components/toast.js";

const SYSTEM_PROTECTED = new Set(["Uncategorised", "Uncategorised Income", "Fees"]);

function groupByDay(rows) {
  const groups = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.day === row.occurred_on) last.rows.push(row);
    else groups.push({ day: row.occurred_on, rows: [row] });
  }
  return groups;
}

function defaultSearchHint(catName) {
  const parts = String(catName || "").split(/\s+[-–—]\s+/);
  return (parts.length > 1 ? parts[parts.length - 1] : catName).trim();
}

export async function render(outlet, { signal, params }) {
  const catId = params?.id;
  if (!catId) {
    location.hash = "#categories";
    return;
  }

  setHTML(
    outlet,
    html`
      <div class="stack" aria-hidden="true">
        <div class="skeleton skeleton--strip"></div>
        <div class="skeleton skeleton--hero"></div>
        <div class="skeleton skeleton--card"></div>
      </div>
    `,
  );

  let data;
  try {
    data = await api.get(`/categories/${encodeURIComponent(catId)}`, { signal });
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  if (signal.aborted || !data) return;

  const cat = data.category;
  const sum = data.summary || {};
  const txs = data.transactions || [];
  const isProtected = SYSTEM_PROTECTED.has(cat.name);
  const accountsList = sum.accounts || [];
  const span =
    sum.first_seen && sum.last_seen
      ? formatRange(sum.first_seen, sum.last_seen)
      : "All recorded history";

  let pickerOpen = false;
  let pickerQuery = defaultSearchHint(cat.name);
  let pickerResults = [];
  let pickerLoading = false;
  const selectedIds = new Set();
  let searchTimer = null;
  let activeSearchCtrl = null;

  function renderPickerBody() {
    const container = outlet.querySelector("#cat-picker-results");
    const countBar = outlet.querySelector("#cat-picker-actions");
    if (!container || !countBar) return;

    if (pickerLoading) {
      setHTML(container, html`<p class="eyebrow">Searching transactions…</p>`);
      countBar.replaceChildren();
      return;
    }

    // Exclude transactions already assigned to this category
    const available = pickerResults.filter((r) => r.category !== cat.name);

    if (available.length === 0) {
      setHTML(
        container,
        html`
          <p class="eyebrow">
            ${pickerResults.length > 0
              ? `All matching ${cat.kind} entries are already in ${cat.name}.`
              : `No matching ${cat.kind} transactions found for "${pickerQuery}".`}
          </p>
        `,
      );
      countBar.replaceChildren();
      return;
    }

    const allChecked = available.length > 0 && available.every((r) => selectedIds.has(r.id));

    setHTML(
      countBar,
      html`
        <div class="cat-pick-bar">
          <label class="cat-pick-check">
            <input
              type="checkbox"
              id="cat-pick-all"
              ?checked="${allChecked}"
            >
            <span>Select all (${available.length})</span>
          </label>
          <button
            type="button"
            id="cat-pick-apply"
            class="btn btn-primary"
            ?disabled="${selectedIds.size === 0}"
          >
            Add ${selectedIds.size > 0 ? `${selectedIds.size} ` : ""}selected
          </button>
        </div>
      `,
    );

    setHTML(
      container,
      html`
        <ul class="cat-pick-list">
          ${available.map(
            (row) => html`
              <li>
                <label class="cat-pick-row">
                  <input
                    type="checkbox"
                    data-pick-id="${row.id}"
                  >
                  <div class="row-main">
                    <span class="row-title">${row.title}</span>
                    <span class="row-meta">
                      ${formatDayLong(row.occurred_on)} · ${row.account?.name || "Account"} · ${row.category || "Uncategorised"}
                    </span>
                  </div>
                  <span class="amount num">${formatKES(row.amount_minor, { cents: false })}</span>
                </label>
              </li>
            `,
          )}
        </ul>
      `,
    );

    const allBox = outlet.querySelector("#cat-pick-all");
    if (allBox) {
      allBox.checked = allChecked;
      allBox.addEventListener("change", (e) => {
        if (e.target.checked) {
          available.forEach((r) => selectedIds.add(r.id));
        } else {
          available.forEach((r) => selectedIds.delete(r.id));
        }
        renderPickerBody();
      });
    }

    container.querySelectorAll("[data-pick-id]").forEach((cb) => {
      const id = cb.dataset.pickId;
      cb.checked = selectedIds.has(id);
      cb.addEventListener("change", () => {
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        renderPickerBody();
      });
    });

    outlet.querySelector("#cat-pick-apply")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      if (selectedIds.size === 0) return;
      btn.disabled = true;
      try {
        const res = await api.post(`/categories/${encodeURIComponent(cat.id)}/entries`, {
          transaction_ids: [...selectedIds],
        });
        const count = res?.updated ?? selectedIds.size;
        showToast(`Added ${count} ${count === 1 ? "entry" : "entries"} to ${cat.name}.`);
        await render(outlet, { signal, params });
      } catch (err) {
        showToast(err?.message || "Could not add selected entries.");
        btn.disabled = false;
      }
    });
  }

  async function runPickerSearch(q) {
    activeSearchCtrl?.abort();
    const ctrl = new AbortController();
    activeSearchCtrl = ctrl;
    signal.addEventListener("abort", () => ctrl.abort(), { once: true });

    pickerLoading = true;
    selectedIds.clear();
    renderPickerBody();

    try {
      const query = {
        all_time: true,
        kind: cat.kind,
        limit: 100,
        offset: 0,
      };
      if (q && q.trim()) query.q = q.trim();
      const res = await api.get("/transactions", { query, signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      pickerResults = res.transactions || [];
    } catch (err) {
      if (isAbort(err)) return;
      pickerResults = [];
      showToast(err?.message || "Search failed.");
    } finally {
      if (!ctrl.signal.aborted) {
        pickerLoading = false;
        renderPickerBody();
      }
    }
  }

  setHTML(
    outlet,
    html`
      <div class="stack">
        <header class="tx-topbar">
          <div class="tx-topbar-left">
            <button type="button" id="cat-back-btn" class="tx-ghost-btn" aria-label="Back to categories">←</button>
            <div>
              <h2 class="tx-topbar-title">${cat.name}</h2>
              <p class="eyebrow">${cat.kind === "income" ? "Income category" : "Expense category"} · ${span}</p>
            </div>
          </div>
          ${isProtected
            ? ""
            : html`
                <div class="cat-right-actions">
                  <button
                    type="button"
                    id="cat-rename-btn"
                    class="cat-icon-btn"
                    aria-label="Rename category"
                    title="Rename category"
                  >
                    ${icon("edit")}
                  </button>
                  <button type="button" id="cat-merge-btn" class="btn btn-soft btn-sm" title="Move every entry into another category">Merge into…</button>
                  <button
                    type="button"
                    id="cat-delete-btn"
                    class="cat-icon-btn cat-icon-btn--danger"
                    aria-label="Delete category"
                    title="Delete category"
                  >
                    ${icon("trash")}
                  </button>
                </div>
              `}
        </header>

        <section class="card stack" aria-label="Category totals">
          <div class="grid-2">
            <div class="stat">
              <span class="eyebrow">Total amount in</span>
              <div class="stat-value num pos">${formatKES(sum.total_in_minor || 0, { cents: false })}</div>
            </div>
            <div class="stat">
              <span class="eyebrow">Total amount out</span>
              <div class="stat-value num neg">${formatKES(sum.total_out_minor || 0, { cents: false })}</div>
            </div>
          </div>

          <div class="grid-2">
            <div class="stat">
              <span class="eyebrow">Different accounts</span>
              <div class="stat-value num">${sum.account_count || 0}</div>
              <span class="row-meta">
                ${accountsList.length > 0 ? accountsList.join(" · ") : "No accounts yet"}
              </span>
            </div>
            <div class="stat">
              <span class="eyebrow">Number of entries</span>
              <div class="stat-value num">${sum.entry_count || 0}</div>
              <span class="row-meta">
                ${sum.entry_count === 1 ? "1 recorded transaction" : `${sum.entry_count || 0} recorded transactions`}
              </span>
            </div>
          </div>
        </section>

        ${cat.name.startsWith("Uncategorised") ? html`<div id="smart-sort-slot"></div>` : ""}

        <section class="card stack" aria-label="Category transactions">
          <div class="card-head">
            <h3 class="card-title">Transactions</h3>
            <div class="cat-right-actions">
              <span class="eyebrow">${txs.length} shown</span>
              <button
                type="button"
                id="cat-toggle-picker"
                class="cat-icon-btn cat-icon-btn--primary"
                aria-label="Add entries to category"
                title="Add entries"
              >
                ${icon("plus")}
              </button>
            </div>
          </div>

          <div id="cat-picker-panel" class="cat-picker-panel" hidden>
            <input
              id="cat-picker-search"
              class="input"
              type="search"
              value="${pickerQuery}"
              placeholder="Search name, phone, paybill, or till to select entries…"
              aria-label="Search transactions to add"
              autocomplete="off"
            >
            <div id="cat-picker-actions"></div>
            <div id="cat-picker-results"></div>
          </div>

          ${txs.length === 0
            ? notice({
                title: "No entries in this category yet",
                body: "Tap + above to search and select transactions for this category.",
              })
            : html`
                <div>
                  ${groupByDay(txs).map(
                    (group) => html`
                      <section class="day">
                        <h4 class="day-title">${formatDayLong(group.day)}</h4>
                        <ul class="rows">${group.rows.map(transactionRow)}</ul>
                      </section>
                    `,
                  )}
                </div>
              `}
        </section>
      </div>
    `,
  );

  const pickerPanel = outlet.querySelector("#cat-picker-panel");
  const pickerToggleBtn = outlet.querySelector("#cat-toggle-picker");
  const pickerSearchInput = outlet.querySelector("#cat-picker-search");

  pickerToggleBtn?.addEventListener("click", () => {
    pickerOpen = !pickerOpen;
    pickerPanel.hidden = !pickerOpen;
    setHTML(pickerToggleBtn, pickerOpen ? icon("close") : icon("plus"));
    pickerToggleBtn.setAttribute("aria-label", pickerOpen ? "Close entry picker" : "Add entries to category");
    pickerToggleBtn.title = pickerOpen ? "Close" : "Add entries";
    if (pickerOpen) {
      pickerSearchInput?.focus();
      runPickerSearch(pickerQuery);
    } else {
      activeSearchCtrl?.abort();
    }
  });

  pickerSearchInput?.addEventListener("input", () => {
    pickerQuery = pickerSearchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runPickerSearch(pickerQuery), 250);
  });

  outlet.querySelector("#cat-back-btn")?.addEventListener("click", () => {
    if (window.history.length > 1) window.history.back();
    else location.hash = "#categories";
  });

  outlet.querySelector("#cat-rename-btn")?.addEventListener("click", async () => {
    const next = window.prompt("Rename category", cat.name);
    if (!next || !next.trim() || next.trim() === cat.name) return;
    try {
      await api.patch(`/accounts/${cat.id}`, { name: next.trim() });
      showToast("Category renamed.");
      await render(outlet, { signal, params });
    } catch (err) {
      showToast(err?.message || "Could not rename category.");
    }
  });

  // Smart Uncategorised: grouped suggestions above the list, as on the phone.
  const smartSlot = outlet.querySelector("#smart-sort-slot");
  if (smartSlot) {
    import("../components/smart-sort.js").then(({ mountSmartSort }) =>
      mountSmartSort(smartSlot, { kind: cat.kind, signal, onFiled: () => render(outlet, { signal, params }) }));
  }

  // Merge: every entry moves into another category of the same kind, then this one goes.
  outlet.querySelector("#cat-merge-btn")?.addEventListener("click", () => openMergeSheet(cat, outlet, { signal, params }));

  outlet.querySelector("#cat-delete-btn")?.addEventListener("click", async () => {
    if (!window.confirm(`Delete "${cat.name}"?`)) return;
    try {
      await api.del(`/accounts/${cat.id}`);
      showToast(`Deleted "${cat.name}".`);
      location.hash = "#categories";
    } catch (err) {
      showToast(err?.message || "Could not delete category.");
    }
  });

  outlet.addEventListener("click", (event) => {
    if (event.target.closest("#cat-picker-panel")) return;
    const row = event.target.closest("[data-tx-id]");
    if (!row) return;
    location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  });

  return () => {
    clearTimeout(searchTimer);
    activeSearchCtrl?.abort();
  };
}

async function openMergeSheet(cat, outlet, ctx) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  let others = [];
  try {
    const res = await api.get("/accounts");
    others = (res.accounts || []).filter((a) => a.kind === cat.kind && a.id !== cat.id && !a.archived);
  } catch (err) {
    showToast(err?.message || "Couldn't load your categories.");
    return;
  }
  setHTML(sheet, html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">Merge ${cat.name} into…</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">✕</button>
      </div>
      <p class="eyebrow">Every entry in ${cat.name} moves to the category you pick, and ${cat.name} is removed. Its budget doesn't carry over.</p>
      ${others.length
        ? html`<select class="input" id="merge-into" aria-label="Merge into">${others.map((o) => html`<option value="${o.id}">${o.name}</option>`)}</select>
            <button type="button" class="btn btn-primary btn-block" id="merge-go">Merge</button>`
        : html`<p class="row-meta">No other ${cat.kind} category to merge into.</p>`}
    </div>`);
  const close = () => (sheet.open ? sheet.close() : sheet.removeAttribute("open"));
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal(); else sheet.setAttribute("open", "");
  sheet.querySelector("[data-close]")?.addEventListener("click", close);
  sheet.querySelector("#merge-go")?.addEventListener("click", async (e) => {
    const into = sheet.querySelector("#merge-into").value;
    const name = others.find((o) => o.id === into)?.name || "it";
    e.currentTarget.disabled = true;
    try {
      const res = await api.post(`/accounts/${cat.id}/merge`, { into });
      close();
      showToast(`${res.moved ?? 0} entries moved into ${name}.`);
      location.hash = `#category/${encodeURIComponent(into)}`;
    } catch (err) {
      e.currentTarget.disabled = false;
      showToast(err?.message || "Couldn't merge them.");
    }
  });
}
