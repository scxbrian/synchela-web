// Savings challenges (#challenges) and one challenge's board (#challenge/<id>). Join by code with
// one account, which stays locked in; amounts come from messages and statements only. Pro.
// Group plans (27 Dec 2026): a trip, a party; costs in the order they get paid for, split between the
// members. Short near its date: its creator puts it on hold or calls it off.
import { api, isAbort } from "../api/client.js";
import { formatDay, todayISO } from "../lib/dates.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { icon } from "../components/icon.js";
import { errorNotice, notice } from "../components/notice.js";
import { openPlanSheet } from "../components/plan-sheet.js";
import { showToast } from "../components/toast.js";

const kes = (minor) => formatKES(minor, { cents: false });
const day = (iso) => `${formatDay(iso)} ${iso.slice(0, 4)}`;
const people = (n) => (n === 1 ? "1 person" : `${n} people`);
const WHAT_SHOWS = "Others see your name, photo, amount saved, last top-up and rank. Never your account or its balance.";

export const spacedCode = (code) => `${code.slice(0, 4)} ${code.slice(4)}`;

export function timeText(c) {
  if (c.disbanded) return "Called off";
  if (c.frozen) return "On hold, no date for now";
  if (c.ended) return `Ended ${day(c.ends_on)}`;
  return c.days_left === 0 ? "Ends today" : `${c.days_left} ${c.days_left === 1 ? "day" : "days"} left, until ${day(c.ends_on)}`;
}

function challengeRow(c) {
  return html`
    <li class="goal row--interactive">
      <a class="challenge-link" href="#challenge/${c.id}">
        <span class="goal-head">
          <span class="row-title">${c.name}</span>
          <span class="num goal-figures"><strong>${kes(c.you.amount_minor)}</strong><span class="goal-of"> of ${isPlan(c) ? `your ${kes(c.target_minor)} share` : kes(c.target_minor)}</span></span>
        </span>
        <progress class="insight-progress goal-bar" data-tone="${c.you.pct >= 100 ? "pos" : ""}" max="100" value="${c.you.pct}" aria-label="${c.name}: ${c.you.pct}%">${c.you.pct}%</progress>
        <span class="row-meta">${isPlan(c) ? `Plan With Me · ${people(c.members_count)}` : `Number ${c.you.rank} of ${c.members_count}`} · ${timeText(c)}</span>
      </a>
    </li>
  `;
}

export const isPlan = (c) => c?.kind === "group" && !!c.plan;

/** Typed cost rows as [{name, amount_minor}] in order, or an Error saying what's missing. */
export function parseCosts(rows) {
  const filled = rows.filter((r) => r.name.trim() || r.amount.trim());
  if (!filled.length) return new Error("Add what it costs: the venue, transport, food.");
  const out = [];
  for (const r of filled) {
    const amount = parseKES(r.amount);
    if (!r.name.trim()) return new Error("Give every cost a name.");
    if (!amount || amount <= 0) return new Error(`${r.name.trim()} needs an amount in KES.`);
    out.push({ name: r.name.trim().slice(0, 60), amount_minor: amount });
  }
  return out.length > 20 ? new Error("A plan can have 20 costs at most.") : out;
}

/** "Your part KES 4,000, KES 1,000 to go" for one cost. */
export function partText(cost) {
  const left = cost.your_part_minor - cost.your_funded_minor;
  return `Your part ${kes(cost.your_part_minor)}${left <= 0 ? ", covered" : cost.your_funded_minor > 0 ? `, ${kes(left)} to go` : ""}`;
}

const costRow = (name = "", amount = "") => html`
  <div class="cost-row" data-cost>
    <input class="input" name="cost_name" type="text" maxlength="60" placeholder="e.g. Airbnb" value="${name}" aria-label="Cost">
    <input class="input num" name="cost_amount" type="text" inputmode="decimal" placeholder="KES" value="${amount}" aria-label="Amount in KES">
    <button type="button" class="btn btn-soft" data-up aria-label="Pay for this sooner">${icon("arrow-up")}</button>
    <button type="button" class="btn btn-soft" data-remove aria-label="Take this cost out">${icon("close")}</button>
  </div>`;

const costEditor = (costs) => html`
  <p class="field-label"><strong>Costs, in the order they get paid for</strong></p>
  <p class="field-hint">Money goes to the first cost until it's covered, then the next. Put what must be paid first, like fuel, at the top.</p>
  <div class="stack" data-costs>${costs.map((c) => costRow(c.name, c.amount))}</div>
  <button type="button" class="btn btn-soft" data-add-cost>${icon("plus")} Add a cost</button>`;

/** The cost rows in a sheet: add, move up, take out; read back with readCosts. */
function wireCosts(sheet) {
  const box = sheet.querySelector("[data-costs]");
  sheet.addEventListener("click", (event) => {
    const row = event.target.closest?.("[data-cost]");
    if (event.target.closest?.("[data-add-cost]")) box.insertAdjacentHTML("beforeend", String(costRow()));
    else if (row && event.target.closest?.("[data-up]") && row.previousElementSibling) box.insertBefore(row, row.previousElementSibling);
    else if (row && event.target.closest?.("[data-remove]") && box.children.length > 1) row.remove();
  });
}
const readCosts = (sheet) => [...sheet.querySelectorAll("[data-cost]")].map((r) => ({
  name: r.querySelector("[name=cost_name]").value, amount: r.querySelector("[name=cost_amount]").value,
}));

const accountPicker = (accounts, plan = false) => html`
  <label class="field">
    <span>Save in</span>
    <select class="input" name="account" required>${accounts.length > 1 ? html`<option value="">Choose an account</option>` : ""}${accounts.map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select>
  </label>
  ${plan ? html`<p class="field-hint"><strong>Pick an account you use only for this, so the money doesn't mix with anything else. It can't be in another challenge.</strong></p>` : ""}
  <p class="field-hint">You can't change this account later, only leave. What's already in it doesn't count: everyone starts from zero.</p>
  <p class="field-hint">${WHAT_SHOWS}</p>
`;

function openSheet(title, body) {
  const sheet = document.getElementById("sheet");
  setHTML(sheet, html`
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">${title}</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form class="stack form-stack--mt4" novalidate>
        <p class="form-error" role="alert" hidden></p>
        ${body}
      </form>
    </div>
  `);
  sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
  if (!sheet.open) sheet.showModal();
  return sheet;
}

/** Runs `work` on submit with the button off, showing what went wrong in the sheet. */
function onSubmit(sheet, work) {
  const form = sheet.querySelector("form");
  const err = sheet.querySelector(".form-error");
  const button = form.querySelector("button[type=submit]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    err.hidden = true;
    button.disabled = true;
    try {
      await work(form);
    } catch (error) {
      if (error?.status === 402) sheet.close(); // the plan sheet opens itself
      err.textContent = error?.message || "That didn't work. Try again.";
      err.hidden = false;
    }
    button.disabled = false;
  });
}

function openCreate(accounts) {
  const sheet = openSheet("New challenge", html`
    <label class="field"><span>Name</span>
      <input class="input" name="name" type="text" maxlength="60" placeholder="e.g. 2027 savings challenge" required></label>
    <label class="field"><span>Each person saves (KES)</span>
      <input class="input num" name="target" type="text" inputmode="decimal" placeholder="100,000" required></label>
    <label class="field"><span>Ends on</span>
      <input class="input" name="ends_on" type="date" min="${todayISO()}" required></label>
    ${accountPicker(accounts)}
    <button type="submit" class="btn btn-primary btn-block">Start challenge</button>
  `);
  onSubmit(sheet, async (form) => {
    const target = parseKES(form.target.value);
    if (!form.name.value.trim()) throw new Error("Give the challenge a name.");
    if (!target || target <= 0) throw new Error("Enter how much each person aims to save.");
    if (!form.ends_on.value || form.ends_on.value <= todayISO()) throw new Error("Pick an end date after today.");
    if (!form.account.value) throw new Error("Choose the account you'll save in.");
    const made = await api.post("/challenges", {
      name: form.name.value.trim(), target_minor: target, ends_on: form.ends_on.value, account_id: form.account.value,
    });
    sheet.close();
    location.hash = `#challenge/${made.id}`;
  });
}

function openPlan(accounts) {
  const sheet = openSheet("New group plan", html`
    <label class="field"><span>Name</span>
      <input class="input" name="name" type="text" maxlength="60" placeholder="e.g. Mombasa trip, birthday party" required></label>
    <label class="field"><span>Date</span>
      <input class="input" name="ends_on" type="date" min="${todayISO()}" required></label>
    ${costEditor([{ name: "Venue or stay", amount: "" }, { name: "Transport", amount: "" }, { name: "Food and drinks", amount: "" }])}
    ${accountPicker(accounts, true)}
    <button type="submit" class="btn btn-primary btn-block">Start plan</button>
  `);
  wireCosts(sheet);
  onSubmit(sheet, async (form) => {
    if (!form.name.value.trim()) throw new Error("Give it a name, like Mombasa trip or Wanjiku's birthday.");
    if (!form.ends_on.value || form.ends_on.value <= todayISO()) throw new Error("Pick the date, after today.");
    const costs = parseCosts(readCosts(sheet));
    if (costs instanceof Error) throw costs;
    if (!form.account.value) throw new Error("Choose the account you'll save in.");
    const made = await api.post("/challenges", {
      name: form.name.value.trim(), kind: "group", ends_on: form.ends_on.value, account_id: form.account.value, costs,
    });
    sheet.close();
    location.hash = `#challenge/${made.id}`;
  });
}

function openEditCosts(c, redraw) {
  const sheet = openSheet("Costs", html`
    ${costEditor(c.plan.costs.map((x) => ({ name: x.name, amount: String(x.amount_minor / 100) })))}
    <p class="field-hint">Everyone in it gets a notification with their new share.</p>
    <button type="submit" class="btn btn-primary btn-block">Save costs</button>
  `);
  wireCosts(sheet);
  onSubmit(sheet, async () => {
    const costs = parseCosts(readCosts(sheet));
    if (costs instanceof Error) throw costs;
    redraw(await api.put(`/challenges/${encodeURIComponent(c.id)}/costs`, { costs }));
    sheet.close();
  });
}

function openShares(c, redraw) {
  const sheet = openSheet("Shares", html`
    <p class="field-hint">Everyone pays one share unless you change it. Someone bringing a partner can cover 2.</p>
    ${c.members.map((m) => html`
      <label class="field"><span>${m.name}${m.you ? " (you)" : ""} · ${kes(m.share_minor ?? 0)}</span>
        <select class="input" data-member="${m.id}">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((w) => html`<option value="${w}" ${w === (m.weight ?? 1) ? "selected" : ""}>${w === 1 ? "1 share" : `${w} shares`}</option>`)}</select>
      </label>`)}
    <button type="submit" class="btn btn-primary btn-block">Done</button>
  `);
  sheet.addEventListener("change", async (event) => {
    const pick = event.target.closest?.("[data-member]");
    if (!pick) return;
    try {
      redraw(await api.put(`/challenges/${encodeURIComponent(c.id)}/shares`, { member_id: pick.dataset.member, weight: Number(pick.value) }));
    } catch (error) {
      showToast(error?.message || "That didn't work. Try again.");
    }
  });
  onSubmit(sheet, async () => sheet.close());
}

/** A group plan's costs in order, each with the group's progress and your part. */
/** A group plan that is short near its date (its creator), or on hold (anyone; the creator can set a date). */
export function shortCard(c) {
  const short = c.plan.short_minor || 0;
  if (c.frozen) {
    return html`<section class="card stack" aria-label="On hold">
      <h2 class="card-title">On hold</h2>
      <p class="row-meta">No date for now. Money keeps counting${short > 0 ? `, and ${kes(short)} is still to go.` : "."}</p>
      ${c.mine ? html`<label class="field"><span>New date</span><input class="input" name="new_date" type="date" min="${todayISO()}"></label>
        <button type="button" class="btn btn-primary btn-block" data-new-date>Set a new date</button>` : ""}
    </section>`;
  }
  const when = c.ended ? "The date has passed without everything covered."
    : c.days_left === 0 ? "The date is today and not everything is covered."
      : `${c.days_left} ${c.days_left === 1 ? "day" : "days"} to go and not everything is covered.`;
  return html`<section class="card stack" aria-label="Short">
    <h2 class="card-title">${kes(short)} short</h2>
    <p class="row-meta">${when} Put it on hold to give everyone more time, or call it off.</p>
    <div class="challenge-code"><button type="button" class="btn btn-primary" data-hold>Put on hold</button><button type="button" class="btn btn-soft" data-call-off>Call it off</button></div>
  </section>`;
}

export function planCard(c) {
  const t = c.plan;
  return html`
    <section class="card stack" aria-labelledby="plan-costs-title">
      <h2 id="plan-costs-title" class="card-title">Costs, paid for in this order</h2>
      <p class="row-meta">${kes(t.total_minor)} in all, split between ${people(c.members_count)}${t.your_weight > 1 ? `. Your share covers ${t.your_weight} people.` : "."}</p>
      <ol class="rows">${t.costs.map((x) => html`
        <li class="goal">
          <span class="goal-head"><span class="row-title">${x.name}</span><span class="num goal-figures">${x.state === "done" ? "✓ " : ""}${kes(x.funded_minor)}<span class="goal-of"> of ${kes(x.amount_minor)}</span></span></span>
          <progress class="insight-progress goal-bar" data-tone="${x.state === "done" ? "pos" : ""}" max="${x.amount_minor}" value="${Math.min(x.funded_minor, x.amount_minor)}" aria-label="${x.name}">${x.funded_minor}</progress>
          <span class="row-meta">${partText(x)}</span>
        </li>`)}</ol>
      <p class="row-meta">${t.your_next_cost ? `What you save next goes to ${t.your_next_cost}.` : "Your share is covered. Thank you."}</p>
      ${c.mine && !c.ended ? html`<div class="challenge-code"><button type="button" class="btn btn-soft" data-edit-costs>Change costs</button><button type="button" class="btn btn-soft" data-shares>Shares</button></div>` : ""}
    </section>`;
}

function openJoin(accounts) {
  const sheet = openSheet("Join a challenge", html`
    <label class="field"><span>Code</span>
      <input class="input num" name="code" type="text" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="ABCD 2345" required></label>
    <button type="submit" class="btn btn-primary btn-block">Find it</button>
  `);
  onSubmit(sheet, async (form) => {
    const code = form.code.value.trim();
    if (code.length < 4) throw new Error("Enter the code you were sent.");
    const found = await api.get("/challenges/preview", { query: { code } });
    if (found.joined) {
      sheet.close();
      location.hash = `#challenge/${found.id}`;
      return;
    }
    openConfirm(found, code, accounts);
  });
}

function openConfirm(c, code, accounts) {
  const sheet = openSheet(c.name, html`
    <p>${c.kind === "group"
      ? `A group plan on ${day(c.ends_on)}: ${kes(c.target_minor)} in all, split between everyone. ${c.share_if_joined_minor ? `With you in it, your share is about ${kes(c.share_if_joined_minor)}. ` : ""}`
      : `Save ${kes(c.target_minor)} each by ${day(c.ends_on)}. `}${c.created_by ? `Started by ${c.created_by}. ` : ""}${people(c.members)} in it.</p>
    ${accountPicker(accounts, c.kind === "group")}
    <button type="submit" class="btn btn-primary btn-block">Join</button>
  `);
  onSubmit(sheet, async (form) => {
    if (!form.account.value) throw new Error("Choose the account you'll save in.");
    const joined = await api.post("/challenges/join", { code, account_id: form.account.value });
    sheet.close();
    location.hash = `#challenge/${joined.id}`;
  });
}

function avatar(member, photos) {
  const src = photos[member.avatar_key];
  return src?.startsWith("data:image/")
    ? html`<img class="member-photo" src="${src}" alt="">`
    : html`<span class="member-photo member-photo--letter" aria-hidden="true">${(member.name.trim()[0] || "?").toUpperCase()}</span>`;
}

// Rises green, drops red (25 Dec 2026): the server keeps them for 2 hours from when you open the board.
function rankMove(move) {
  if (!move) return "";
  const up = move > 0;
  return html`<span class="rank-move ${up ? "up" : "down"}" aria-label="${up ? "Up" : "Down"} ${Math.abs(move)}">${up ? "▲" : "▼"}${Math.abs(move)}</span>`;
}

export function memberRow(m, photos = {}, plan = false) {
  return html`
    <li class="member-row" ${m.you ? html`data-you` : ""}>
      <span class="member-rank num">${m.rank}${rankMove(m.move)}</span>
      ${avatar(m, photos)}
      <span class="row-main">
        <span class="member-head"><span class="row-title">${m.name}${m.you ? " (you)" : ""}</span><strong class="num">${kes(m.amount_minor)}${plan && m.share_minor != null ? html`<span class="goal-of"> of ${kes(m.share_minor)}${m.weight > 1 ? ` (×${m.weight})` : ""}</span>` : ""}</strong></span>
        <span class="row-meta">${m.last_top_up_on ? `Last top-up ${kes(m.last_top_up_minor)}, ${formatDay(m.last_top_up_on)}` : "No top-up yet"}</span>
      </span>
    </li>
  `;
}

function shareText(c) {
  if (isPlan(c)) {
    return `Join "${c.name}" on SyncHela: ${kes(c.plan.total_minor)} in all, split between us, by ${day(c.ends_on)}. Tap to join and see your share: ${location.origin}/c/${c.code} (or enter the code ${spacedCode(c.code)} under Goals, Plan With Me).`;
  }
  return `Join my SyncHela challenge "${c.name}": save ${kes(c.target_minor)} by ${day(c.ends_on)}. Tap to join: ${location.origin}/c/${c.code} (or enter the code ${spacedCode(c.code)} under Goals, Challenges).`;
}

async function share(c) {
  try {
    if (navigator.share) await navigator.share({ text: shareText(c) });
    else {
      await navigator.clipboard.writeText(shareText(c));
      showToast("Invite copied.");
    }
  } catch (error) {
    if (!isAbort(error)) showToast(`The code is ${spacedCode(c.code)}`);
  }
}

async function renderOne(outlet, { signal, id }) {
  let c;
  try {
    c = await api.get(`/challenges/${encodeURIComponent(id)}`, { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  const draw = (photos) => setHTML(outlet, html`
    <div class="stack stack--gap4">
      <a class="card-link" href="#challenges">All challenges</a>
      <section class="card stack challenge-card" aria-labelledby="challenge-title">
        <h2 id="challenge-title" class="card-title">${c.name}</h2>
        <p class="num goal-figures"><strong>${kes(c.you.amount_minor)}</strong><span class="goal-of"> of ${isPlan(c) ? `your ${kes(c.target_minor)} share` : kes(c.target_minor)}</span></p>
        <progress class="insight-progress goal-bar" data-tone="${c.you.pct >= 100 ? "pos" : ""}" max="100" value="${c.you.pct}" aria-label="Your progress">${c.you.pct}%</progress>
        <span class="row-meta">${timeText(c)} · saving in ${c.account_name}</span>
        ${c.ended ? "" : html`
          <div class="challenge-code">
            <span><span class="eyebrow">Code</span><strong class="num">${spacedCode(c.code)}</strong></span>
            <button type="button" class="btn btn-soft" data-share>Invite</button>
          </div>`}
      </section>
      ${isPlan(c) && (c.decide || c.frozen) ? shortCard(c) : ""}
      ${isPlan(c) ? planCard(c) : ""}
      <section class="card" aria-labelledby="board-title">
        <div class="card-head"><h2 id="board-title" class="card-title">${isPlan(c) ? "Who's in" : c.ended ? "Final board" : "Board"}</h2><span class="eyebrow">${people(c.members_count)}</span></div>
        <ul class="rows">${c.members.map((m) => memberRow(m, photos, isPlan(c)))}</ul>
      </section>
      <p class="field-hint">${isPlan(c) ? "When someone joins or leaves, the shares are worked out again and everyone is told. " : ""}Counts money in minus money out since each person joined, from messages and statements only. Entries typed in by hand don't count.</p>
      <button type="button" class="btn btn-soft btn-block" data-leave>Leave challenge</button>
    </div>
  `);
  let photos = {};
  draw(photos);
  const redraw = (fresh) => { c = fresh; draw(photos); };
  outlet.addEventListener("click", async (event) => {
    if (event.target.closest?.("[data-share]")) share(c);
    if (event.target.closest?.("[data-edit-costs]")) openEditCosts(c, redraw);
    const change = async (path, body, method, done) => {
      try {
        redraw(await api[method](`/challenges/${encodeURIComponent(c.id)}/${path}`, body));
        showToast(done);
      } catch (error) {
        showToast(error?.message || "That didn't work. Try again.");
      }
    };
    if (event.target.closest?.("[data-hold]")) change("freeze", {}, "post", `${c.name} is on hold. Everyone was told.`);
    if (event.target.closest?.("[data-call-off]")
      && confirm(`Call off ${c.name}? It ends now for everyone, and they'll be told. The money each person saved stays in their own account.`)) {
      change("disband", {}, "post", `${c.name} was called off. Everyone was told.`);
    }
    if (event.target.closest?.("[data-new-date]")) {
      const picked = outlet.querySelector("[name=new_date]")?.value;
      if (!picked || picked <= todayISO()) showToast("Pick a date after today.");
      else change("date", { ends_on: picked }, "put", "New date saved. Everyone was told.");
    }
    if (event.target.closest?.("[data-shares]")) openShares(c, redraw);
    if (event.target.closest?.("[data-leave]")) {
      const words = isPlan(c)
        ? `Leave ${c.name}? The others' shares go up to cover yours, and they'll be told.`
        : `Leave ${c.name}? Your place goes, and joining again starts from zero.`;
      if (!confirm(words)) return;
      try {
        await api.post(`/challenges/${encodeURIComponent(c.id)}/leave`);
        showToast(`You left ${c.name}.`);
        location.hash = "#challenges";
      } catch (error) {
        showToast(error?.message || "That didn't work. Try again.");
      }
    }
  });
  if (c.members.some((m) => m.avatar_key)) {
    api.get(`/challenges/${encodeURIComponent(id)}/avatars`, { signal })
      .then((found) => { if (!signal?.aborted) { photos = found.avatars || {}; draw(photos); } })
      .catch(() => {}); // letters stay
  }
}

/** Plan With Me (#plans, 27 Dec 2026): group plans on their own page under Goals, apart from
 * challenges: a commitment, not a race. Joining one is free; starting one is Pro. */
export function plansPage(plans, accounts, pro) {
  return html`
    <div class="stack stack--gap4">
      <a class="card-link" href="#goals">Goals</a>
      ${plans.length
        ? html`<section class="card" aria-labelledby="plans-title">
            <div class="card-head"><h2 id="plans-title" class="card-title">Your plans</h2></div>
            <ul class="rows goals">${plans.map(challengeRow)}</ul>
          </section>`
        : notice({
            title: "Plan with friends",
            body: "Plan a trip, a party or anything else together. List what it costs, in the order it gets paid for, and SyncHela splits it: everyone sees their share and which cost their money goes to next.",
          })}
      ${!accounts.length
        ? notice({ title: "Add an account first", body: "A plan needs an account SyncHela reads from messages or a statement, such as M-Shwari, Ziidi or a bank." })
        : html`
            <button type="button" class="btn btn-primary btn-block" data-plan>${icon("plus")} Start a plan</button>
            <button type="button" class="btn btn-soft btn-block" data-join>Join with a code</button>`}
      ${pro ? "" : html`<p class="field-hint">Joining a plan is free. Starting one is part of SyncHela Pro.</p>`}
    </div>`;
}

export async function render(outlet, { signal, params, plans: plansOnly = false }) {
  if (params?.id) return renderOne(outlet, { signal, id: params.id });
  let data;
  try {
    data = await api.get("/challenges", { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return undefined;
  }
  const { accounts = [], pro } = data;
  const challenges = (data.challenges || []).filter((c) => !isPlan(c));
  // 27 Dec 2026: Free joins one challenge at a time; starting one is Pro. Older servers: Pro only.
  const canJoin = data.can_join ?? pro;
  const canCreate = data.can_create ?? pro;
  if (plansOnly) {
    setHTML(outlet, plansPage((data.challenges || []).filter(isPlan), accounts, pro));
    outlet.addEventListener("click", (event) => {
      if (event.target.closest?.("[data-plan]")) {
        if (!canCreate) openPlanSheet({ reason: "Starting a plan is part of SyncHela Pro. Joining one is free." });
        else openPlan(accounts);
      } else if (event.target.closest?.("[data-join]")) openJoin(accounts);
    });
    return undefined;
  }
  setHTML(outlet, html`
    <div class="stack stack--gap4">
      <a class="card-link" href="#goals">Goals</a>
      ${challenges.length
        ? html`<section class="card" aria-labelledby="challenges-title">
            <div class="card-head"><h2 id="challenges-title" class="card-title">Your challenges</h2></div>
            <ul class="rows goals">${challenges.map(challengeRow)}</ul>
          </section>`
        : notice({
            title: "Save together",
            body: "Set a goal like KES 100,000 by July, share the code, and see who is ahead. The amounts come from messages and statements, so nobody can type their way up.",
          })}
      ${(canJoin || canCreate) && !accounts.length
        ? notice({ title: "Add an account first", body: "A challenge needs an account SyncHela reads from messages or a statement, such as M-Shwari, Ziidi or a bank." })
        : html`
            <button type="button" class="btn btn-primary btn-block" data-new>${icon("plus")} New challenge</button>
            <button type="button" class="btn btn-soft btn-block" data-join>Join with a code</button>`}
      ${pro ? "" : html`<p class="field-hint">${canJoin
        ? "On Free you can join one challenge at a time. Starting your own is part of SyncHela Pro."
        : "On Free you can be in one challenge at a time. Join another when this one ends, or go Pro."}</p>`}
    </div>
  `);
  outlet.addEventListener("click", (event) => {
    const start = event.target.closest?.("[data-new]");
    if (!start && !event.target.closest?.("[data-join]")) return;
    if (start && !canCreate) openPlanSheet({ reason: "Starting a challenge is part of SyncHela Pro." });
    else if (!start && !canJoin) openPlanSheet({ reason: "Being in more than one challenge at a time is part of SyncHela Pro." });
    else (start ? openCreate : openJoin)(accounts);
  });
  return undefined;
}
