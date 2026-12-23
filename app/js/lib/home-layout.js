// Home's sections in the person's order (You → Arrange Home) and "Get to know SyncHela", as on
// the phone since 23 Dec 2026. Both are kept in this browser, per account, as the phone keeps
// them on the phone. The balance card always comes first and can't be hidden.
import { html, setHTML } from "./dom.js";
import { api } from "../api/client.js";
import { icon } from "../components/icon.js";

export const SECTIONS = [
  ["accounts", "Accounts", "Your wallets, banks and savings"],
  ["start", "Get to know SyncHela", "Steps to try, until they're done"],
  ["prompts", "Prompts", "Questions about your money, last month's recap"],
  ["plans", "Goals and bills", "Savings goal, bills we spotted, bills and loans"],
  ["totals", "Income and expenses", "Income, expenses, saved and fees for the period"],
  ["recent", "Recent activity", "Your latest transactions"],
];

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};
const layoutKey = (uid) => `home_layout:${uid}`;

/** Every section in order with whether it shows: saved order first, a new section at the end. */
export function parseLayout(value) {
  const saved = String(value || "").split(",").map((part) => part.split(":"))
    .filter(([id, on]) => on !== undefined && SECTIONS.some(([s]) => s === id))
    .map(([id, on]) => [id, on !== "0"]);
  const seen = new Set();
  const unique = saved.filter(([id]) => (seen.has(id) ? false : seen.add(id)));
  return [...unique, ...SECTIONS.filter(([s]) => !seen.has(s)).map(([s]) => [s, true])];
}
export const readLayout = (uid) => parseLayout(store.get(layoutKey(uid)));
export const saveLayout = (uid, layout) => store.set(layoutKey(uid), layout.map(([id, on]) => `${id}:${on ? 1 : 0}`).join(","));

/** CSS order and visibility for each section, for Home to put on its wrappers. */
export function sectionStyle(layout, id) {
  const at = layout.findIndex(([s]) => s === id);
  return { order: at + 1, hidden: at >= 0 && !layout[at][1] };
}

export function openArrangeSheet(uid, onSaved) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  let layout = readLayout(uid);
  const paint = () => setHTML(sheet, html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">Arrange Home</h2>
        <button type="button" class="sheet-close" data-close>Done</button>
      </div>
      <p class="field-hint">Move sections up or down, or hide the ones you don't use. Your balance stays at the top.</p>
      <ul class="rows">${layout.map(([id, on], i) => {
        const [, label, hint] = SECTIONS.find(([s]) => s === id);
        return html`<li class="row arrange-row">
          <div class="row-main"><span class="row-title">${label}</span><span class="row-meta">${hint}</span></div>
          <button type="button" class="icon-btn" data-move="${i}" data-dir="-1" aria-label="Move ${label} up" ${i === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="icon-btn" data-move="${i}" data-dir="1" aria-label="Move ${label} down" ${i === layout.length - 1 ? "disabled" : ""}>↓</button>
          <input type="checkbox" class="hub-switch" data-show="${i}" aria-label="Show ${label}" ${on ? "checked" : ""}>
        </li>`;
      })}</ul>
      <button type="button" class="btn btn-soft btn-block" data-reset>Put back as it was</button>
    </div>`);
  const commit = () => { saveLayout(uid, layout); onSaved?.(); paint(); };
  paint();
  sheet.onclick = (e) => {
    if (e.target.closest("[data-close]")) { sheet.close(); return; }
    const move = e.target.closest("[data-move]");
    if (move && !move.disabled) {
      const i = Number(move.dataset.move);
      const j = i + Number(move.dataset.dir);
      [layout[i], layout[j]] = [layout[j], layout[i]];
      commit();
      sheet.querySelector(`[data-move="${j}"][data-dir="${move.dataset.dir}"]`)?.focus();
      return;
    }
    if (e.target.closest("[data-reset]")) { layout = SECTIONS.map(([s]) => [s, true]); commit(); }
  };
  sheet.onchange = (e) => {
    const box = e.target.closest("[data-show]");
    if (!box) return;
    layout[Number(box.dataset.show)][1] = box.checked;
    commit();
  };
  if (!sheet.open) sheet.showModal();
}

// ---------------------------------------------------------------- Get to know SyncHela
/** What the web can do, most captivating first. The phone-only ones (SMS, the widget) are left out. */
export const TASKS = [
  ["figure", "chart", "Click Income or Expenses on Home", "Every figure on Home opens its own page: the total against last time, six periods of bars, what it's made of and each entry.", "#figure/expenses"],
  ["bills", "repeat", "See your bills and subscriptions", "Bills you pay regularly are tracked by themselves, and new ones show on Home under Bills we spotted.", "#bills"],
  ["bill-page", "receipt", "Open a bill's page", "A year of payments month by month, or All time. Kenya Power shows units and the price per unit too.", "#bills"],
  ["receipt", "camera", "Scan a receipt", "Every item and its price is kept, so you can see what milk or fuel costs you over time.", "#scan"],
  ["goal", "piggy", "Set a savings goal", "Name what you're saving for and watch it fill as money lands in the account you pick.", "#goals"],
  ["challenge", "trophy", "Start a savings challenge", "Save with friends and see who's ahead. They join with one link.", "#challenges"],
  ["budget", "gauge", "Set a budget", "A limit per category, with a nudge at 80% and when it's used up.", "#budgets"],
  ["category", "tag", "Fix a category once", "Change one payment's category and SyncHela files that payee the same way from then on.", "#ledger"],
  ["subscription", "film", "Add a subscription", "Netflix, Showmax, a gym: in Bills & subs click Add a subscription.", "#bills"],
  ["fees", "card", "See what fees cost you", "Click Fees on Home: M-Pesa, bank and Fuliza charges by type, against last time.", "#figure/fees"],
  ["pulse", "bolt", "Open your Hela Pulse", "Your month in money as slides. Hela Rewind does the whole year.", "#pulse"],
  ["arrange", "home", "Arrange your Home", "In You, Arrange Home moves sections up or down, or hides the ones you don't use.", "#account"],
  ["tax", "briefcase", "See your tax", "Ledger › Tax works out what you've paid for the year.", "#tax"],
  ["currency", "bank", "Add an account in another currency", "Dollars, euros or pounds: in Accounts click Add and pick the currency.", "#wallets"],
  ["salary", "briefcase", "Add your salary", "See your take-home pay after PAYE, SHIF, NSSF and the Housing Levy.", "#pay"],
  ["statement", "list", "Import a statement", "Bring in months of history from an M-Pesa or bank PDF, password and all.", "#import"],
  ["invite", "user", "Invite a friend", "You get a week of Pro for each friend who sets up SyncHela.", "#invite"],
];

/** Pages that tick their step off just by being opened. */
const OPENED = { figure: "figure", bills: "bills", loans: "bills", bill: "bill-page", pulse: "pulse", rewind: "pulse", tax: "tax" };

const localKey = (uid) => `getting_started:${uid}`;
export function readLocal(uid) {
  try { return { snoozedUntil: 0, tried: [], ...JSON.parse(store.get(localKey(uid)) || "{}") }; } catch { return { snoozedUntil: 0, tried: [] }; }
}
const writeLocal = (uid, v) => store.set(localKey(uid), JSON.stringify(v));

export function tried(uid, id) {
  if (!uid) return;
  const v = readLocal(uid);
  if (!v.tried.includes(id)) writeLocal(uid, { ...v, tried: [...v.tried, id] });
}

/** Called on each route change: opening a feature's page is its step. */
export function noteRoute(uid, name, params = {}) {
  if (!uid) return;
  if (name === "figure" && params.id === "fees") tried(uid, "fees");
  else if (OPENED[name]) tried(uid, OPENED[name]);
}

let serverDone = null;
export async function loadGettingStarted({ signal } = {}) {
  serverDone = (await api.get("/getting-started", { signal })).done || {};
  return serverDone;
}

export const isDone = (id, server, local) => Boolean(server?.[id]) || local.tried.includes(id);

/** The card: three steps left at a time (all with "See all"); nothing once all are done or snoozed. */
export function startCard(uid, { all = false, now = Date.now() } = {}) {
  if (!uid || !serverDone) return "";
  const local = readLocal(uid);
  if (local.snoozedUntil > now) return "";
  const finished = TASKS.filter(([id]) => isDone(id, serverDone, local)).length;
  if (finished === TASKS.length) return "";
  const shown = all ? TASKS : TASKS.filter(([id]) => !isDone(id, serverDone, local)).slice(0, 3);
  return html`
    <section class="card stack" aria-labelledby="start-title">
      <div class="card-head">
        <div>
          <h2 id="start-title" class="card-title">Get to know SyncHela</h2>
          <p class="row-meta">${finished} of ${TASKS.length} done · each ticks itself off when you try it</p>
        </div>
        <button type="button" class="icon-btn" data-start-snooze aria-label="Hide Get to know SyncHela until tomorrow">✕</button>
      </div>
      <ul class="rows">${shown.map(([id, glyph, title, why, href]) => {
        const done = isDone(id, serverDone, local);
        return html`<li><a class="row start-row" href="${href}" data-start-task="${id}" data-done="${done}">
          <span class="tile">${done ? html`<span aria-hidden="true">✓</span>` : icon(glyph)}</span>
          <span class="row-main"><span class="row-title">${title}</span>${done ? "" : html`<span class="row-meta">${why}</span>`}</span>
          ${done ? "" : html`<span class="row-action" aria-hidden="true">›</span>`}
        </a></li>`;
      })}</ul>
      <button type="button" class="card-link" data-start-all="${all}">${all ? "Show fewer" : `See all ${TASKS.length}`}</button>
    </section>`;
}

export function snoozeStart(uid, now = Date.now()) {
  writeLocal(uid, { ...readLocal(uid), snoozedUntil: now + 24 * 60 * 60 * 1000 });
}
