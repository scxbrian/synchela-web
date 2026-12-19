import { icon } from "../components/icon.js";
import { api, isAbort } from "../api/client.js";
import { ledgerSwitch } from "../components/view-switch.js";
import { getState, subscribe } from "../state.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDayLong, formatRange, todayISO } from "../lib/dates.js";
import { errorNotice, notice } from "../components/notice.js";
import { transactionRow } from "../components/transaction-row.js";
import { mountPeriodStepper } from "../components/month-nav.js";
import { openEntrySheet } from "../components/entry-sheet.js";

export const PAGE_SIZE = 50;
export const KINDS = [
  ["all", "All"],
  ["expense", "Spending"],
  ["income", "Income"],
  ["transfer", "Transfers"],
  ["uncategorised", "Uncategorised"],
];

export function buildQuery({ granularity, anchorDate, month, kind, q, category, offset }) {
  const hasSearch = Boolean((q && q.trim()) || (category && category.trim()));
  const gran = granularity || "month";
  const query = { limit: PAGE_SIZE, offset };

  if (hasSearch || gran === "all") {
    query.all_time = true;
    query.granularity = "all";
  } else {
    query.granularity = gran;
    query.date =
      gran === "month" && month && (!anchorDate || !anchorDate.startsWith(month))
        ? `${month}-01`
        : anchorDate || todayISO();
    if (month) query.month = month;
  }

  if (kind && kind !== "all" && kind !== "uncategorised") query.kind = kind;
  if (q && q.trim()) query.q = q.trim();
  if (category && category.trim()) query.category = category.trim();
  return query;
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

function groupNetMinor(dayRows) {
  let net = 0;
  for (const r of dayRows || []) {
    const amt = Number(r.amount_minor || 0);
    const fee = Number(r.fee_minor || 0);
    if (r.kind === "income") net += amt - fee;
    else if (r.kind === "expense") net -= amt + fee;
  }
  return net;
}

function isUncategorisedExpense(row) {
  return row.kind === "expense" && (!row.category || row.category === "Uncategorised");
}

function spotlightCard({ label, summary }) {
  if (!summary || summary.tx_count === 0) return "";

  const spent = Number(summary.spent_minor || 0);
  const received = Number(summary.received_minor || 0);
  const transfers = Number(summary.transfer_minor || 0);
  const count = Number(summary.tx_count || 0);
  const span =
    summary.first_seen && summary.last_seen
      ? formatRange(summary.first_seen, summary.last_seen)
      : "All time";

  const isTwoWay = spent > 0 && received > 0;
  let leftLabel = "Total spent";
  let leftMinor = spent;
  let rightLabel = "Avg per entry";
  let rightValue = formatKES(count > 0 ? Math.round(spent / count) : 0, { cents: false });

  if (isTwoWay) {
    leftLabel = "Money sent";
    leftMinor = spent;
    rightLabel = "Money received";
    rightValue = formatKES(received, { cents: false });
  } else if (received > 0 && spent === 0) {
    leftLabel = "Total received";
    leftMinor = received;
    rightLabel = "Avg received";
    rightValue = formatKES(count > 0 ? Math.round(received / count) : 0, { cents: false });
  } else if (spent === 0 && received === 0 && transfers > 0) {
    leftLabel = "Total moved";
    leftMinor = transfers;
    rightLabel = "Transfers";
    rightValue = `${count} ${count === 1 ? "entry" : "entries"}`;
  }

  return html`
    <article class="card" aria-label="All-time search summary">
      <div class="card-head">
        <div>
          <span class="eyebrow">All-time spotlight</span>
          <h3 class="card-title">${label}</h3>
        </div>
        <span class="eyebrow">${span} · ${count} ${count === 1 ? "entry" : "entries"}</span>
      </div>
      <div class="grid-2">
        <div class="stat">
          <span class="eyebrow">${leftLabel}</span>
          <div class="stat-value num">${formatKES(leftMinor, { cents: false })}</div>
        </div>
        <div class="stat">
          <span class="eyebrow">${rightLabel}</span>
          <div class="stat-value num">${rightValue}</div>
        </div>
      </div>
    </article>
  `;
}

const shell = () => html`
  ${ledgerSwitch("ledger")}
  <section class="card">
    <div class="card-head">
      <div>
        <h2 class="card-title">Transactions</h2>
        <p id="ledger-count" class="eyebrow" aria-live="polite">Loading…</p>
      </div>
      <div id="ledger-period-stepper"></div>
    </div>
    <div class="filters">
      <div class="search-pill">
        ${icon("search")}
        <input id="ledger-search" type="search" placeholder="Search a payee, shop or phone"
               aria-label="Search transactions" autocomplete="off">
        <button type="button" id="ledger-filter-btn" class="search-pill-btn" aria-expanded="false" aria-controls="ledger-chips" aria-label="Filters">
          ${icon("sliders")}<span class="search-pill-dot" hidden></span>
        </button>
      </div>
      <div class="chips" id="ledger-chips" role="group" aria-label="Type" hidden>
        ${KINDS.map(
          ([value, label]) => html`<button type="button" class="chip-btn" data-kind="${value}"
            aria-pressed="${value === "all" ? "true" : "false"}">${label}</button>`,
        )}
      </div>
    </div>
    <div id="ledger-spotlight" hidden></div>
    <div id="ledger-list" aria-busy="true"></div>
    <button type="button" id="ledger-more" class="btn btn-soft btn-block" hidden>Show more</button>
  </section>
`;

export function render(outlet, { signal }) {
  setHTML(outlet, shell());
  const countEl = outlet.querySelector("#ledger-count");
  const stepperEl = outlet.querySelector("#ledger-period-stepper");
  const spotlightEl = outlet.querySelector("#ledger-spotlight");
  const listEl = outlet.querySelector("#ledger-list");
  const moreEl = outlet.querySelector("#ledger-more");
  const searchEl = outlet.querySelector("#ledger-search");
  const chips = [...outlet.querySelectorAll("[data-kind]")];

  const unmountStepper = mountPeriodStepper(stepperEl);

  const filters = { kind: "all", q: "", category: "" };
  const prefillQ = sessionStorage.getItem("synchela_ledger_q");
  if (prefillQ) {
    sessionStorage.removeItem("synchela_ledger_q");
    filters.q = prefillQ;
    searchEl.value = prefillQ;
  }

  let rows = [];
  let total = 0;
  let summary = null;
  let isAllTime = false;
  let current = null;
  let timer = null;

  function paint() {
    const visibleRows = filters.kind === "uncategorised" ? rows.filter(isUncategorisedExpense) : rows;
    const hasSearch = Boolean((filters.q && filters.q.trim()) || (filters.category && filters.category.trim()));

    countEl.textContent =
      filters.kind === "uncategorised"
        ? `${visibleRows.length} uncategorised`
        : `${total} ${total === 1 ? "entry" : "entries"}${isAllTime ? " · all time" : ""}`;

    const activeLabel = (filters.q || filters.category || "").trim();
    if (isAllTime && activeLabel && summary && summary.tx_count > 0) {
      spotlightEl.hidden = false;
      setHTML(spotlightEl, spotlightCard({ label: activeLabel, summary }));
      // Same person under two names (a till and a phone number): join them, as on the phone.
      if (filters.q && filters.q.trim()) {
        spotlightEl.querySelector(".card")?.insertAdjacentHTML("beforeend",
          `<button type="button" class="join-link" data-join>Same person under another name? Join them</button>`);
      }
    } else {
      spotlightEl.hidden = true;
      spotlightEl.replaceChildren();
    }

    if (visibleRows.length === 0) {
      const filtered = filters.kind !== "all" || hasSearch;
      setHTML(
        listEl,
        html`
          ${notice({
            title: filtered ? "Nothing matches" : "Nothing recorded in this period",
            body: filtered
              ? "Try a different search or filter."
              : "Transactions appear here as they are recorded.",
          })}
          ${!filtered
            ? html`
                <div class="ledger-empty-action">
                  <button type="button" id="ledger-empty-add" class="btn btn-primary btn-block">
                    Record entry
                  </button>
                </div>
              `
            : ""}
        `,
      );
      listEl.querySelector("#ledger-empty-add")?.addEventListener("click", () => {
        openEntrySheet({ onSaved: () => load(true) });
      });
    } else {
      setHTML(
        listEl,
        html`${groupByDay(visibleRows).map((group) => {
          const net = groupNetMinor(group.rows);
          const netLabel =
            net === 0
              ? ""
              : `${net > 0 ? "+" : "-"}${formatKES(Math.abs(net), { cents: false })}`;
          return html`
            <section class="day">
              <div class="day-head">
                <h3 class="day-title">${formatDayLong(group.day)}</h3>
                ${netLabel
                  ? html`<span class="eyebrow num" data-tone="${net > 0 ? "pos" : "neg"}">${netLabel}</span>`
                  : ""}
              </div>
              <ul class="rows">${group.rows.map(transactionRow)}</ul>
            </section>
          `;
        })}`,
      );
    }
    listEl.removeAttribute("aria-busy");
    moreEl.hidden = rows.length >= total;
  }

  async function load(reset) {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    signal.addEventListener("abort", () => controller.abort(), { once: true });
    if (reset) listEl.setAttribute("aria-busy", "true");

    try {
      const st = getState();
      const query = buildQuery({
        granularity: st.granularity,
        anchorDate: st.anchorDate,
        month: st.month,
        ...filters,
        offset: reset ? 0 : rows.length,
      });
      const data = await api.get("/transactions", { query, signal: controller.signal });
      if (controller.signal.aborted) return;
      rows = reset ? data.transactions : rows.concat(data.transactions);
      total = data.total;
      summary = data.summary || null;
      isAllTime = Boolean(data.all_time);
      paint();
    } catch (err) {
      if (isAbort(err)) return;
      countEl.textContent = "";
      spotlightEl.hidden = true;
      moreEl.hidden = true;
      setHTML(listEl, errorNotice(err));
      listEl.removeAttribute("aria-busy");
    }
  }

  const unsubscribe = subscribe((_state, changed) => {
    if (changed.includes("granularity") || changed.includes("anchorDate") || changed.includes("month")) {
      load(true);
    }
  });

  listEl.addEventListener("click", (event) => {
    const row = event.target.closest("[data-tx-id]");
    if (!row) return;
    location.hash = `#tx/${encodeURIComponent(row.dataset.txId)}`;
  });

  spotlightEl.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-join]")) return;
    const { openJoinPayees } = await import("../components/join-payees.js");
    openJoinPayees(filters.q.trim(), (into) => {
      searchEl.value = into;
      filters.q = into;
      load(true);
    });
  });

  // Filters live behind the button inside the search bar, as on the phone; a dot shows one is on.
  const filterBtn = outlet.querySelector("#ledger-filter-btn");
  const chipsEl = outlet.querySelector("#ledger-chips");
  const markFilter = () => {
    filterBtn.querySelector(".search-pill-dot").hidden = filters.kind === "all";
  };
  markFilter();
  if (filters.kind !== "all") { chipsEl.hidden = false; filterBtn.setAttribute("aria-expanded", "true"); }
  filterBtn.addEventListener("click", () => {
    chipsEl.hidden = !chipsEl.hidden;
    filterBtn.setAttribute("aria-expanded", String(!chipsEl.hidden));
  });
  chips.forEach((chip) =>
    chip.addEventListener("click", () => {
      filters.kind = chip.dataset.kind;
      chips.forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
      markFilter();
      load(true);
    }),
  );
  searchEl.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      filters.q = searchEl.value;
      load(true);
    }, 300);
  });
  moreEl.addEventListener("click", () => load(false));

  load(true);
  return () => {
    clearTimeout(timer);
    current?.abort();
    unsubscribe();
    unmountStepper();
  };
}