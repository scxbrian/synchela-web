// Wealth: "Am I getting richer, and why?" (docs/app-layout.md). Net worth with its history,
// what moved it this month, what you own (cash, savings, investments, policies, land) and owe,
// and four health numbers. All of it comes from GET /wealth, which reads the ledger, so past
// months appear from day one. Holdings that send no SMS (SACCO, shares, pension, land…) take a
// typed value: POST /wealth/holdings/{id}/value, the change being growth.
// Free: net worth, 3 months of history, own and owe. Pro adds full history, what moved it and
// the health numbers. The old Insights charts live on as the "Spending breakdown" page.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { todayISO } from "../lib/dates.js";
import { icon } from "../components/icon.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

const kes = (minor) => formatKES(minor, { cents: false });
const signed = (minor) => `${minor > 0 ? "+" : minor < 0 ? "−" : ""}${kes(Math.abs(minor))}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];

// Holding types a person can add here, in the same words as Accounts.
export const HOLDING_TYPES = [
  ["sacco", "SACCO deposits"],
  ["chama", "Chama"],
  ["shares", "Shares (NSE, Ziidi Trader…)"],
  ["bond", "Treasury bill or bond"],
  ["mmf", "Money market fund (MMF)"],
  ["pension", "Pension"],
  ["policy", "Insurance policy with cash value"],
  ["property", "Land or property"],
  ["investment", "Other investment"],
];

function daysAgo(iso) {
  if (!iso) return null;
  return Math.round((new Date(todayISO()) - new Date(iso)) / 86400000);
}

// ---------------------------------------------------------------- the net worth line
function chart(history) {
  if (history.length < 2) return "";
  const W = 320, H = 96, P = 6;
  const vals = history.map((h) => h.net_worth_minor);
  const lo = Math.min(...vals, 0), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (history.length - 1);
  const y = (v) => H - P - ((v - lo) * (H - 2 * P)) / span;
  const line = history.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(h.net_worth_minor).toFixed(1)}`).join(" ");
  const area = `${line} L${x(history.length - 1).toFixed(1)},${H - P} L${x(0).toFixed(1)},${H - P} Z`;
  // Over a year: one label a year (or every few years), with the year on it, so the labels
  // don't step back a month each time and read as reversed.
  const years = history.length > 13;
  const step = years ? 12 * Math.ceil(history.length / 72) : Math.ceil(history.length / 6);
  const last = history.length - 1;
  const label = (h, i) =>
    (i % step === 0 && (!years || last - i >= step / 2)) || i === last
      ? monthLabel(h.month) + (years ? ` '${h.month.slice(2, 4)}` : "")
      : "";
  return html`
    <figure class="wealth-chart" aria-label="Net worth by month">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <path class="wealth-chart-area" d="${area}"></path>
        <path class="wealth-chart-line" d="${line}"></path>
      </svg>
      <figcaption class="wealth-chart-months">
        ${history.map((h, i) => html`<span>${label(h, i)}</span>`)}
      </figcaption>
    </figure>
  `;
}

function hero(d) {
  const tone = d.change_minor > 0 ? "pos" : d.change_minor < 0 ? "neg" : "";
  return html`
    <section class="hero-card wealth-hero" aria-label="Net worth">
      <div class="hero-top">
        <div>
          <span class="hero-label">Net worth</span>
          <a class="hero-value num hero-value-link" href="#figure/net_worth" title="How your net worth moved">${kes(d.net_worth_minor)}</a>
          <span class="wealth-change num" data-tone="${tone}">
            ${signed(d.change_minor)}${d.change_pct != null ? ` (${d.change_pct > 0 ? "+" : ""}${d.change_pct}%)` : ""} this month
          </span>
          ${d.added_minor ? html`<span class="wealth-added">Not counted: ${kes(d.added_minor)} newly added</span>` : ""}
        </div>
      </div>
      ${chart(d.history || [])}
      ${d.history_limited
        ? html`<button type="button" class="hero-foot-link" data-open-plan="See your net worth over every month, not just the last three.">Free shows 3 months · Full history with Pro</button>`
        : ""}
      <div class="hero-foot">
        <a class="hero-foot-link" href="#figure/owned">You own <strong class="num">${kes(d.owned_minor)}</strong></a>
        <a class="hero-foot-link" href="#figure/owed">You owe <strong class="num">${kes(d.owed_minor)}</strong></a>
      </div>
    </section>
  `;
}

function lockedCard(title, body) {
  return html`
    <section class="card wealth-locked">
      <div class="card-head"><h2 class="card-title">${title} <span class="pro-badge pro-badge--sm">PRO</span></h2></div>
      <p class="row-meta wealth-wrap">${body}</p>
      <button type="button" class="btn btn-soft btn-block" data-open-plan="${body}">See Pro</button>
    </section>
  `;
}

function movedCard(d) {
  if (d.locked) return lockedCard("What moved it", "See exactly why your net worth changed: what came in, what you spent, fees, and what your savings earned.");
  const m = d.moved;
  const rows = [
    ["Came in", m.income_minor, "pos"],
    ["Spent", -m.spent_minor, "neg"],
    ["Fees", -m.fees_minor, "neg"],
    ["Growth & interest", m.growth_minor, "pos"],
    ["Other", m.other_minor, ""],
  ].filter(([, v], i) => v !== 0 || i < 3);
  return html`
    <section class="card" aria-labelledby="moved-title">
      <div class="card-head"><h2 id="moved-title" class="card-title">What moved it this month</h2></div>
      <ul class="rows">
        ${rows.map(([label, v]) => html`
          <li class="row">
            <span class="row-main"><span class="row-title">${label}</span></span>
            <strong class="num" data-tone="${v > 0 ? "pos" : v < 0 ? "neg" : ""}">${signed(v)}</strong>
          </li>`)}
        <li class="row wealth-total">
          <span class="row-main"><span class="row-title">Change in net worth</span></span>
          <strong class="num">${signed(m.change_minor)}</strong>
        </li>
      </ul>
      ${d.added_minor ? html`<p class="row-meta wealth-wrap">${d.added_minor > 0
        ? `Leaves out ${kes(d.added_minor)} of balances you added: money you already had, not new`
        : `Leaves out ${kes(-d.added_minor)} of balance fixes: corrections, not money spent`}</p>` : ""}
    </section>
  `;
}

function itemMeta(i) {
  const bits = [];
  if (i.rate_pct != null) bits.push(`about ${i.rate_pct}% a year`);
  if (i.growth_minor && i.put_in_minor > 0 && !i.rate_pct) {
    bits.push(`put in ${kes(i.put_in_minor)} · ${signed(i.growth_minor)}${i.growth_pct != null ? ` (${i.growth_pct}%)` : ""}`);
  } else if (i.growth_minor && i.rate_pct != null) {
    bits.push(`earned ${kes(i.growth_minor)}`);
  }
  if (i.stale) {
    const ago = daysAgo(i.valued_on);
    bits.push(ago == null ? "No value yet · tap to add" : `Value is ${ago} days old · tap to update`);
  }
  return bits.join(" · ");
}

function ownCard(groups) {
  if (!groups.length) {
    return notice({ title: "Nothing here yet", body: "Your wallets, savings and investments appear here as money moves." });
  }
  return html`
    <section class="card" aria-labelledby="own-title">
      <div class="card-head"><h2 id="own-title" class="card-title">What you own</h2></div>
      ${groups.map((g) => html`
        <div class="wealth-group">
          <div class="wealth-group-head">
            <span class="eyebrow">${g.label}</span>
            <span class="num wealth-group-total">${kes(g.total_minor)} · ${g.share_pct}%</span>
          </div>
          <ul class="rows">
            ${g.items.map((i) => html`
              <li class="row${i.can_value ? " row--interactive" : ""}" ${i.can_value ? html`data-holding-id="${i.id}" tabindex="0" role="button"` : ""}>
                <span class="row-main">
                  <span class="row-title">${i.name}</span>
                  ${itemMeta(i) ? html`<span class="row-meta" data-tone="${i.stale ? "warn" : ""}">${itemMeta(i)}</span>` : ""}
                </span>
                <strong class="num">${kes(i.value_minor)}</strong>
              </li>`)}
          </ul>
        </div>`)}
    </section>
  `;
}

function oweCard(owe) {
  if (!owe.length) return "";
  return html`
    <section class="card" aria-labelledby="owe-title">
      <div class="card-head">
        <h2 id="owe-title" class="card-title">What you owe</h2>
        <a class="chip-btn" href="#bills">Bills & loans</a>
      </div>
      <ul class="rows">
        ${owe.map((o) => html`
          <li class="row"><span class="row-main"><span class="row-title">${o.name}</span></span>
            <strong class="num" data-tone="neg">${kes(o.owed_minor)}</strong></li>`)}
      </ul>
    </section>
  `;
}

function healthCard(d) {
  if (d.locked) return lockedCard("Health numbers", "Your savings rate, how many months your cash would last, your debt ratio and the fees you've paid this year.");
  const h = d.health;
  const tiles = [
    ["Savings rate", h.savings_rate_pct != null ? `${h.savings_rate_pct}%` : "—", "of this month's income kept"],
    ["Runway", h.runway_months != null ? `${h.runway_months} mo` : "—", "your cash at your usual spending"],
    ["Debt ratio", h.debt_ratio_pct != null ? `${h.debt_ratio_pct}%` : "—", "what you owe ÷ what you own"],
    ["Fees this year", kes(h.fees_year_minor), "M-Pesa, bank and other charges"],
  ];
  return html`
    <section class="summary-grid" aria-label="Health numbers">
      ${tiles.map(([label, value, foot]) => html`
        <div class="card stat">
          <span class="stat-head eyebrow">${label}</span>
          <strong class="stat-value num">${value}</strong>
          <span class="row-meta wealth-wrap">${foot}</span>
        </div>`)}
    </section>
  `;
}

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthYear = (iso) => `${FULL_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

// How quickly you can reach what you own, and the emergency fund against six months of spending.
function reachCard(d) {
  const r = d.reach;
  if (!r || !(r.avg_spend_minor > 0 || d.owned_minor > 0)) return "";
  const pct = r.months_covered != null ? Math.min(100, Math.round((r.months_covered / r.target_months) * 100)) : null;
  return html`
    <section class="card" aria-labelledby="reach-title">
      <div class="card-head"><h2 id="reach-title" class="card-title">How quickly you can reach it</h2></div>
      <ul class="rows">
        <li class="row"><span class="row-main"><span class="row-title">Now</span><span class="row-meta">M-Pesa, bank, cash</span></span><strong class="num">${kes(r.now_minor)}</strong></li>
        <li class="row"><span class="row-main"><span class="row-title">Within days</span><span class="row-meta">Savings, money market funds</span></span><strong class="num">${kes(r.days_minor)}</strong></li>
        <li class="row"><span class="row-main"><span class="row-title">Locked</span><span class="row-meta">SACCO, pension, land</span></span><strong class="num">${kes(r.locked_minor)}</strong></li>
      </ul>
      ${pct != null ? html`
        <div class="wealth-meter">
          <div class="row-between"><strong>Emergency fund</strong><span class="row-meta">${r.months_covered} of ${r.target_months} months</span></div>
          <div class="track"><div class="track-fill" data-tone="${pct >= 100 ? "pos" : ""}" data-css="width:${pct}%"></div></div>
          <p class="row-meta wealth-wrap">${r.to_target_minor > 0
            ? `${kes(r.to_target_minor)} more would cover six months of your usual spending (${kes(r.avg_spend_minor)} a month).`
            : "You could live six months on money you can reach within days."}</p>
        </div>` : ""}
    </section>
  `;
}

// Which loan to pay first and why; on Pro, the repayment pace and the debt-free date.
function debtPlanCard(d) {
  const plan = d.debts;
  if (!plan) return "";
  const foot = plan.locked
    ? html`<div class="row-between wealth-wrap"><span class="row-meta">Your repayment pace and the date you'd be debt-free</span><button type="button" class="chip-btn" data-open-plan="debt plan">See Pro</button></div>`
    : plan.debt_free_on
      ? html`<p class="row-meta wealth-wrap">You've paid about ${kes(plan.pace_minor || 0)} a month into loans lately. At that pace you'd be debt-free by ${monthYear(plan.debt_free_on)}.</p>`
      : plan.pace_minor > 0
        ? html`<p class="row-meta wealth-wrap">You've paid about ${kes(plan.pace_minor)} a month into loans lately, too slow to clear them soon. ${kes(plan.year_plan_minor || 0)} a month would clear everything in a year.</p>`
        : html`<p class="row-meta wealth-wrap">No repayments in the last three months. ${kes(plan.year_plan_minor || 0)} a month, starting with the first one above, would clear everything in a year.</p>`;
  return html`
    <section class="card" aria-labelledby="debt-title">
      <div class="card-head"><h2 id="debt-title" class="card-title">Your debt-free plan</h2><a class="chip-btn" href="#bills">Bills & loans</a></div>
      <ol class="rows">
        ${plan.order.map((s, i) => html`
          <li class="row"><span class="row-main"><span class="row-title">${i + 1}. ${s.name}</span><span class="row-meta">${s.why}</span></span>
            <strong class="num" data-tone="neg">${kes(s.owed_minor)}</strong></li>`)}
        <li class="row wealth-total"><span class="row-main"><span class="row-title">Total owed</span></span><strong class="num" data-tone="neg">${kes(plan.total_minor)}</strong></li>
      </ol>
      ${foot}
    </section>
  `;
}

// What savings earn and where the current pace leads (Pro).
function headingCard(d) {
  if (d.locked) return lockedCard("Where you're heading", "What your savings earn and the rate you really get, and when you'd reach your next net worth milestone at your pace.");
  const e = d.earnings, p = d.projection;
  if (!e && !p) return "";
  return html`
    <section class="card" aria-labelledby="heading-title">
      <div class="card-head"><h2 id="heading-title" class="card-title">Where you're heading</h2></div>
      ${e ? html`<ul class="rows">
        <li class="row"><span class="row-main"><span class="row-title">Savings earned this month</span></span><strong class="num" data-tone="pos">${signed(e.month_minor)}</strong></li>
        ${e.year_minor > 0 ? html`<li class="row"><span class="row-main"><span class="row-title">Over the last year</span></span><strong class="num" data-tone="pos">${signed(e.year_minor)}</strong></li>` : ""}
        ${e.accounts.filter((a) => a.rate_pct != null).map((a) => html`<li class="row"><span class="row-main"><span class="row-title">${a.name}</span></span><span class="num">${a.rate_pct}% a year</span></li>`)}
      </ul>` : ""}
      <a class="link" href="#interest">Every rate, before and after tax, beside your loans ›</a>
      ${p ? html`<p class="row-meta wealth-wrap">${p.on
        ? `At ${signed(p.pace_minor)} a month, you'd reach ${kes(p.goal_minor)} by ${monthYear(p.on)}.`
        : `Your net worth went down ${kes(-p.pace_minor)} a month lately. Next milestone: ${kes(p.goal_minor)}.`}</p>` : ""}
    </section>
  `;
}

// ---------------------------------------------------------------- sheets
function sheetEl() {
  return document.getElementById("sheet");
}

function openValueSheet(item, onDone) {
  const sheet = sheetEl();
  if (!sheet) return;
  setHTML(sheet, html`
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">${item.name}</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <p class="field-hint">SyncHela has it at ${kes(item.value_minor)}${item.valued_on ? `, last set on ${item.valued_on}` : ""}.
        Enter what it's worth now, from your statement or app. The difference counts as growth.</p>
      <form id="value-form" class="stack form-stack--mt4" novalidate>
        <p id="value-err" class="form-error" role="alert" hidden></p>
        <label class="field"><span>Worth now (KES)</span>
          <input class="input num" name="value" type="text" inputmode="decimal" placeholder="0" required></label>
        <label class="field"><span>As of</span>
          <input class="input" name="on" type="date" max="${todayISO()}" value="${todayISO()}"></label>
        <button type="submit" class="btn btn-primary btn-block">Save value</button>
      </form>
    </div>
  `);
  const form = sheet.querySelector("#value-form");
  const err = sheet.querySelector("#value-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const minor = parseKES(form.value.value);
    if (minor == null || minor < 0) {
      err.textContent = "Enter an amount in shillings.";
      err.hidden = false;
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const out = await api.post(`/wealth/holdings/${encodeURIComponent(item.id)}/value`, { value_minor: minor, on: form.on.value || undefined });
      sheet.close();
      showToast(out.change_minor ? `${item.name}: ${signed(out.change_minor)}` : "Value saved.");
      onDone?.();
    } catch (error) {
      err.textContent = error?.message || "Couldn't save the value.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.showModal();
  form.value.focus();
}

function openAddSheet(onDone) {
  const sheet = sheetEl();
  if (!sheet) return;
  setHTML(sheet, html`
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Add an investment</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form id="holding-form" class="stack form-stack--mt4" novalidate>
        <p id="holding-err" class="form-error" role="alert" hidden></p>
        <label class="field"><span>Name</span>
          <input class="input" name="name" type="text" maxlength="60" placeholder="e.g. Stima Sacco, Safaricom shares, Kitengela plot" required></label>
        <label class="field"><span>Type</span>
          <select class="input" name="subtype">${HOLDING_TYPES.map(([s, label]) => html`<option value="${s}">${label}</option>`)}</select></label>
        <label class="field"><span>Worth now (KES)</span>
          <input class="input num" name="value" type="text" inputmode="decimal" placeholder="0"></label>
        <p class="field-hint">This first amount counts as what you already had. Later updates show as growth.</p>
        <button type="submit" class="btn btn-primary btn-block">Add</button>
      </form>
    </div>
  `);
  const form = sheet.querySelector("#holding-form");
  const err = sheet.querySelector("#holding-err");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    const minor = form.value.value.trim() ? parseKES(form.value.value) : 0;
    if (!name) { err.textContent = "Give it a name."; err.hidden = false; return; }
    if (minor == null || minor < 0) { err.textContent = "Enter an amount in shillings."; err.hidden = false; return; }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const made = await api.post("/accounts", { name, kind: "asset", subtype: form.subtype.value });
      const id = made?.account?.id;
      if (minor > 0 && id) await api.post(`/accounts/${encodeURIComponent(id)}/balance`, { balance_minor: minor });
      sheet.close();
      showToast(`${name} added.`);
      onDone?.();
    } catch (error) {
      err.textContent = error?.message || "Couldn't add it.";
      err.hidden = false;
      btn.disabled = false;
    }
  });
  sheet.showModal();
  form.name.focus();
}

// ---------------------------------------------------------------- the screen
export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--hero"></div><div class="skeleton skeleton--card"></div></div>`);
  let d;
  try {
    d = await api.get("/wealth", { signal });
  } catch (error) {
    if (isAbort(error)) return;
    setHTML(outlet, errorNotice(error));
    return;
  }
  const reload = () => render(outlet, { signal });
  const items = (d.groups || []).flatMap((g) => g.items);

  setHTML(outlet, html`
    <div class="stack stack--gap4">
      ${hero(d)}
      ${d.milestone ? notice({ title: d.milestone }) : ""}
      ${reachCard(d)}
      ${debtPlanCard(d)}
      ${movedCard(d)}
      ${ownCard(d.groups || [])}
      ${headingCard(d)}
      <section class="card" aria-labelledby="investing-title">
        <div class="card-head"><h2 id="investing-title" class="card-title">Investing</h2></div>
        <ul class="rows">
          <li><a class="row" href="#funds"><span class="row-main"><span class="row-title">Money market funds you could join</span><span class="row-meta">Latest published yields, before and after tax</span></span></a></li>
          <li><a class="row" href="#holdings"><span class="row-main"><span class="row-title">Shares, T-bills and bonds</span><span class="row-meta">Type in what you own; see coupons and maturities</span></span></a></li>
        </ul>
      </section>
      ${oweCard(d.owe || [])}
      ${healthCard(d)}
      <button type="button" id="holding-add-btn" class="btn btn-soft btn-block">${icon("plus")} Add an investment</button>
      <a class="card row row--interactive wealth-breakdown" href="#insights">
        <span class="tile" data-tone="pos">${icon("chart")}</span>
        <span class="row-main">
          <span class="row-title">Spending breakdown</span>
          <span class="row-meta">Categories, daily pace, who you paid and where money moved</span>
        </span>
        ${icon("chevron-right")}
      </a>
    </div>
  `);

  outlet.querySelector("#holding-add-btn")?.addEventListener("click", () => openAddSheet(reload));
  outlet.querySelectorAll("[data-holding-id]").forEach((row) => {
    const open = () => openValueSheet(items.find((i) => i.id === row.dataset.holdingId), reload);
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
}
