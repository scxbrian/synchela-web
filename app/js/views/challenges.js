// Savings challenges (#challenges) and one challenge's board (#challenge/<id>). Join by code with
// one account, which stays locked in; amounts come from messages and statements only. Pro.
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
  if (c.ended) return `Ended ${day(c.ends_on)}`;
  return c.days_left === 0 ? "Ends today" : `${c.days_left} ${c.days_left === 1 ? "day" : "days"} left, until ${day(c.ends_on)}`;
}

function challengeRow(c) {
  return html`
    <li class="goal row--interactive">
      <a class="challenge-link" href="#challenge/${c.id}">
        <span class="goal-head">
          <span class="row-title">${c.name}</span>
          <span class="num goal-figures"><strong>${kes(c.you.amount_minor)}</strong><span class="goal-of"> of ${kes(c.target_minor)}</span></span>
        </span>
        <progress class="insight-progress goal-bar" data-tone="${c.you.pct >= 100 ? "pos" : ""}" max="100" value="${c.you.pct}" aria-label="${c.name}: ${c.you.pct}%">${c.you.pct}%</progress>
        <span class="row-meta">Number ${c.you.rank} of ${c.members_count} · ${timeText(c)}</span>
      </a>
    </li>
  `;
}

const accountPicker = (accounts) => html`
  <label class="field">
    <span>Save in</span>
    <select class="input" name="account" required>${accounts.length > 1 ? html`<option value="">Choose an account</option>` : ""}${accounts.map((a) => html`<option value="${a.id}">${a.name}</option>`)}</select>
  </label>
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
    <p>Save ${kes(c.target_minor)} each by ${day(c.ends_on)}. ${c.created_by ? `Started by ${c.created_by}. ` : ""}${people(c.members)} in it.</p>
    ${accountPicker(accounts)}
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

export function memberRow(m, photos = {}) {
  return html`
    <li class="member-row" ${m.you ? html`data-you` : ""}>
      <span class="member-rank num">${m.rank}${rankMove(m.move)}</span>
      ${avatar(m, photos)}
      <span class="row-main">
        <span class="member-head"><span class="row-title">${m.name}${m.you ? " (you)" : ""}</span><strong class="num">${kes(m.amount_minor)}</strong></span>
        <span class="row-meta">${m.last_top_up_on ? `Last top-up ${kes(m.last_top_up_minor)}, ${formatDay(m.last_top_up_on)}` : "No top-up yet"}</span>
      </span>
    </li>
  `;
}

function shareText(c) {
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
        <p class="num goal-figures"><strong>${kes(c.you.amount_minor)}</strong><span class="goal-of"> of ${kes(c.target_minor)}</span></p>
        <progress class="insight-progress goal-bar" data-tone="${c.you.pct >= 100 ? "pos" : ""}" max="100" value="${c.you.pct}" aria-label="Your progress">${c.you.pct}%</progress>
        <span class="row-meta">${timeText(c)} · saving in ${c.account_name}</span>
        ${c.ended ? "" : html`
          <div class="challenge-code">
            <span><span class="eyebrow">Code</span><strong class="num">${spacedCode(c.code)}</strong></span>
            <button type="button" class="btn btn-soft" data-share>Invite</button>
          </div>`}
      </section>
      <section class="card" aria-labelledby="board-title">
        <div class="card-head"><h2 id="board-title" class="card-title">${c.ended ? "Final board" : "Board"}</h2><span class="eyebrow">${people(c.members_count)}</span></div>
        <ul class="rows">${c.members.map((m) => memberRow(m, photos))}</ul>
      </section>
      <p class="field-hint">Counts money in minus money out since each person joined, from messages and statements only. Entries typed in by hand don't count.</p>
      <button type="button" class="btn btn-soft btn-block" data-leave>Leave challenge</button>
    </div>
  `);
  draw({});
  outlet.addEventListener("click", async (event) => {
    if (event.target.closest?.("[data-share]")) share(c);
    if (event.target.closest?.("[data-leave]")) {
      if (!confirm(`Leave ${c.name}? Your place goes, and joining again starts from zero.`)) return;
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
      .then((found) => { if (!signal?.aborted) draw(found.avatars || {}); })
      .catch(() => {}); // letters stay
  }
}

export async function render(outlet, { signal, params }) {
  if (params?.id) return renderOne(outlet, { signal, id: params.id });
  let data;
  try {
    data = await api.get("/challenges", { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return undefined;
  }
  const { challenges = [], accounts = [], pro } = data;
  // 27 Dec 2026: Free joins one challenge at a time; starting one is Pro. Older servers: Pro only.
  const canJoin = data.can_join ?? pro;
  const canCreate = data.can_create ?? pro;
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
