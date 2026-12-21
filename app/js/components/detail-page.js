// What an account's and a loan's own page share with a category's: the header, the totals, the
// entries by day that load more, and the "delete this and its data" sheet.
import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatDay, formatDayLong, formatRange, todayISO } from "../lib/dates.js";
import { icon } from "./icon.js";
import { notice } from "./notice.js";
import { showToast } from "./toast.js";
import { transactionRow } from "./transaction-row.js";

export const PAGE_SIZE = 100;

/** "2 Jan – 1 Dec", with years once any of it is from another year. */
export function spanOf(first, last, today = todayISO()) {
  if (!first || !last) return "No entries yet";
  const [a, b, year] = [first.slice(0, 10), last.slice(0, 10), today.slice(0, 4)];
  if (a.startsWith(year) && b.startsWith(year)) return formatRange(a, b);
  return `${formatDay(a)} ${a.slice(0, 4)} – ${formatDay(b)} ${b.slice(0, 4)}`;
}

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function detailHeader({ title, subtitle, canDelete, deleteLabel }) {
  return html`
    <header class="tx-topbar">
      <div class="tx-topbar-left">
        <button type="button" class="tx-ghost-btn" data-back aria-label="Back">←</button>
        <div>
          <h2 class="tx-topbar-title">${title}</h2>
          <p class="eyebrow">${subtitle}</p>
        </div>
      </div>
      ${canDelete
        ? html`<div class="cat-right-actions">
            <button type="button" class="cat-icon-btn cat-icon-btn--danger" data-delete aria-label="${deleteLabel}" title="${deleteLabel}">${icon("trash")}</button>
          </div>`
        : ""}
    </header>
  `;
}

export function stat(label, value, { meta = "", tone = "" } = {}) {
  return html`
    <div class="stat">
      <span class="eyebrow">${label}</span>
      <div class="stat-value num ${tone}">${value}</div>
      ${meta ? html`<span class="row-meta">${meta}</span>` : ""}
    </div>
  `;
}

export function groupByDay(rows) {
  const groups = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.day === row.occurred_on) last.rows.push(row);
    else groups.push({ day: row.occurred_on, rows: [row] });
  }
  return groups;
}

export function historyCard(rows, total, emptyText) {
  const left = total - rows.length;
  return html`
    <section class="card stack" aria-label="Transactions">
      <div class="card-head">
        <h3 class="card-title">Transactions</h3>
        <span class="eyebrow">${left > 0 ? `${rows.length} of ${total}` : `${rows.length} shown`}</span>
      </div>
      ${rows.length
        ? html`<div>${groupByDay(rows).map((g) => html`
            <section class="day">
              <h4 class="day-title">${formatDayLong(g.day)}</h4>
              <ul class="rows">${g.rows.map(transactionRow)}</ul>
            </section>`)}</div>`
        : notice({ title: "No entries yet", body: emptyText })}
      ${left > 0 ? html`<button type="button" class="btn btn-soft btn-block" data-more>Load ${Math.min(left, PAGE_SIZE)} more (${left} left)</button>` : ""}
    </section>
  `;
}

/** Back, opening an entry, loading more and deleting: the same on both pages. */
export function wireDetail(outlet, { path, data, signal, deleteBody, backTo }) {
  const rows = [...(data.transactions || [])];
  const slot = outlet.querySelector("#detail-history");
  outlet.addEventListener("click", async (event) => {
    if (event.target.closest("[data-back]")) {
      if (window.history.length > 1) window.history.back();
      else location.hash = backTo;
      return;
    }
    if (event.target.closest("[data-delete]")) {
      openDeleteSheet(data.name, data.id, deleteBody, backTo);
      return;
    }
    const more = event.target.closest("[data-more]");
    if (more) {
      more.disabled = true;
      more.textContent = "Loading…";
      try {
        const next = await api.get(path, { query: { limit: PAGE_SIZE, offset: rows.length }, signal });
        const seen = new Set(rows.map((r) => r.id));
        rows.push(...(next.transactions || []).filter((r) => !seen.has(r.id)));
        setHTML(slot, historyCard(rows, Math.max(next.total, rows.length), ""));
      } catch (err) {
        if (signal?.aborted) return;
        more.disabled = false;
        more.textContent = "Try again";
        showToast(err?.message || "Couldn't load more.");
      }
      return;
    }
    const row = event.target.closest("[data-tx-id]");
    if (row) location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  }, { signal });
}

function openDeleteSheet(name, id, body, backTo) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  setHTML(sheet, html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">Delete ${name} and its data?</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <p class="row-meta detail-wrap">${body}</p>
      <button type="button" class="btn btn-danger btn-block" data-confirm>Delete for good</button>
      <button type="button" class="btn btn-soft btn-block" data-close>Keep it</button>
    </div>
  `);
  sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => sheet.close()));
  sheet.querySelector("[data-confirm]").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.post(`/accounts/${encodeURIComponent(id)}/delete-data`, { confirm_name: name });
      sheet.close();
      showToast(`${name} and its data are deleted.`);
      window.dispatchEvent(new Event("reconcile:updated"));
      location.hash = backTo;
    } catch (err) {
      btn.disabled = false;
      showToast(err?.message || "Couldn't delete it.");
    }
  });
  if (!sheet.open) sheet.showModal();
}
