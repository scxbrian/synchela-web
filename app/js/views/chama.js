// Chama tracking (Pro), as on the phone since 1.0.52: a Chamas card on Bills & subs, "Add a chama"
// (a person you've paid, or a paybill or business), and each chama's own page (#chama/<id>):
// this month, payments to check (late, split, another amount), every month, reminders.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES, parseKES } from "../lib/money.js";
import { formatDay, formatDaySmart } from "../lib/dates.js";
import { errorNotice, proLock } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { openPlanSheet } from "../components/plan-sheet.js";

const kes = (minor) => formatKES(minor, { cents: false });
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** What a month's status says, and its tone. */
export function statusOf(m) {
  switch (m.status) {
    case "paid": return [m.more_than_usual ? `Paid, ${kes(m.paid_minor)}` : "Paid on time", "pos"];
    case "paid_late": return [`Paid ${m.days_late} ${m.days_late === 1 ? "day" : "days"} late`, "warn"];
    case "partial": return [`${kes(m.paid_minor)} of ${kes(m.target_minor)}`, "warn"];
    case "not_seen": return ["Not seen yet", "neg"];
    case "missed": return ["Missed", "neg"];
    case "due_today": return ["Due today", "warn"];
    default: return [`Due ${formatDaySmart(m.due_on)}`, ""];
  }
}

const WHY = { late: "It came after the due day.", part: "It looks like part of the month's contribution.", amount: "It's a different amount from usual." };

/** The Chamas card on Bills & subs; with kind "rent", the Rent card (1.0.54 on the phone, 1.0.56 here). */
export function chamasCard(list, kind = "chama") {
  if (!list) return "";
  const rent = kind === "rent";
  // 27 Dec 2026: Free tracks one chama or rent; older servers (no can_add) locked it all.
  const canAdd = list.can_add ?? list.pro;
  if (!list.pro && list.can_add === undefined) {
    return rent
      ? proLock({ title: "Rent", body: "Track rent each month: paid in parts, water and other extras, and a rent rise from the month it starts. Part of Pro.", cta: "See Pro" })
      : proLock({ title: "Chamas", body: "Track what you pay your chama each month: paid on time, late, in parts or missed. Part of Pro.", cta: "See Pro" });
  }
  return html`
    <section class="card" aria-labelledby="${kind}s-title">
      <div class="card-head"><h2 id="${kind}s-title" class="card-title">${rent ? "Rent" : "Chamas"}</h2></div>
      ${list.chamas.length
        ? html`<ul class="rows">${list.chamas.map((c) => {
            const [text, tone] = c.current ? statusOf(c.current) : ["", ""];
            return html`<li class="row row--link" data-chama-id="${c.id}" tabindex="0" role="link">
              <div class="row-main">
                <span class="row-title">${c.name}</span>
                <span class="row-meta">${kes(c.amount_minor)} on the ${ordinal(c.day_of_month)}${c.questions ? ` · ${c.questions} to check` : ""}</span>
              </div>
              <span class="row-meta chama-status" data-tone="${c.paused ? "" : tone}">${c.paused ? "Paused on Free" : text}</span>
            </li>`;
          })}</ul>`
        : html`<p class="field-hint">${rent ? "Track rent: paid on time, late or in parts, with water and other extras paid to the same landlord." : "Track a chama: what you pay each month, on time, late, in parts or missed."}</p>`}
      ${rent && list.chamas.length ? "" : canAdd
        ? html`<button type="button" class="btn btn-soft btn-block" data-chama-add="${kind}">${rent ? "Track rent" : "Add a chama"}</button>`
        : html`<p class="field-hint">Free tracks one chama or rent. Track them all with Pro.</p>
            <button type="button" class="btn btn-soft btn-block" data-chama-pro>See Pro</button>`}
    </section>`;
}

/** Opens a chama's page or the Add sheet from the card. */
export function wireChamasCard(root, onDone) {
  root.querySelectorAll("[data-chama-id]").forEach((row) => {
    const open = () => { location.hash = `#chama/${encodeURIComponent(row.dataset.chamaId)}`; };
    row.addEventListener("click", open);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  });
  root.querySelector("[data-chama-pro]")?.addEventListener("click", () => openPlanSheet({ reason: "Tracking more than one chama or rent is part of SyncHela Pro." }));
  const add = root.querySelector("[data-chama-add]");
  add?.addEventListener("click", () => openAddChama(onDone, add.dataset.chamaAdd || "chama"));
}

function openAddChama(onDone, kind = "chama") {
  const rent = kind === "rent";
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  setHTML(sheet, html`
    <div class="sheet-body">
      <div class="sheet-head"><h2 class="sheet-title">${rent ? "Track rent" : "Add a chama"}</h2><button type="button" class="sheet-close" data-close>Close</button></div>
      <form id="chama-form" class="stack form-stack--mt4" novalidate>
        <p id="chama-err" class="form-error" role="alert" hidden></p>
        <label class="field"><span>Name</span><input class="input" name="name" maxlength="80" placeholder="${rent ? "e.g. Rent, House in Kilimani" : "e.g. Wamama Group, Family chama"}" value="${rent ? "Rent" : ""}" required></label>
        <label class="field"><span>${rent ? "Landlord or agent" : "Paid to"}</span>
          <select class="input" name="paid_via"><option value="person" selected>A person</option><option value="payee">A paybill or business</option></select>
        </label>
        <input type="hidden" name="via_ref"><input type="hidden" name="via_label">
        <div id="chama-via"></div>
        <label class="field"><span>${rent ? "Monthly rent (KES)" : "Contribution (KES)"}</span><input class="input" name="amount" inputmode="decimal" placeholder="0" required></label>
        <label class="field"><span>Day of the month it's due</span><input class="input" name="day" inputmode="numeric" maxlength="2" placeholder="e.g. 3" required></label>
        ${rent ? html`<label class="field"><span>Water each month (KES, optional)</span><input class="input" name="water" inputmode="decimal" placeholder="0"></label>
        <label class="field"><span>Other extras, e.g. garbage or service charge (KES, optional)</span><input class="input" name="other" inputmode="decimal" placeholder="0"></label>` : ""}
        <p class="field-hint">Payments to them each month add up, up to 10 days early. If one comes late, in parts or for another amount, SyncHela asks whether it's ${rent ? "rent" : "your contribution"}.</p>
        <button type="submit" class="btn btn-primary btn-block">${rent ? "Track rent" : "Track chama"}</button>
      </form>
    </div>`);
  const form = sheet.querySelector("#chama-form");
  const err = sheet.querySelector("#chama-err");
  const slot = sheet.querySelector("#chama-via");
  let people = null;
  const via = () => form.paid_via.value;
  const draw = async () => {
    if (via() === "payee") {
      setHTML(slot, html`<input class="input" name="payee" maxlength="120" placeholder="Name as it shows on your messages" aria-label="Paybill or business name">`);
      return;
    }
    if (form.via_ref.value) {
      setHTML(slot, html`<div class="row"><div class="row-main"><span class="row-title">${form.via_label.value}</span>
        <span class="row-meta">${form.via_ref.value}</span></div><button type="button" class="btn btn-soft btn-sm" data-change>Change</button></div>`);
      return;
    }
    if (people == null) {
      setHTML(slot, html`<p class="row-meta">Loading people you've paid…</p>`);
      try { people = (await api.get("/bills/recipients")).people || []; } catch (e) {
        setHTML(slot, html`<p class="row-meta">${e?.message || "Couldn't load that. Check your connection."}</p>`);
        return;
      }
    }
    setHTML(slot, people.length
      ? html`<ul class="rows chama-people">${people.slice(0, 30).map((p) => html`<li><button type="button" class="row row--interactive" data-ref="${p.ref}" data-label="${p.name}">
          <span class="row-main"><span class="row-title">${p.name}</span><span class="row-meta">${p.ref} · paid ${p.times} ${p.times === 1 ? "time" : "times"} · last ${formatDaySmart(p.last_on)}</span></span></button></li>`)}</ul>`
      : html`<p class="row-meta">No one paid by M-Pesa in the last 6 months.</p>`);
  };
  form.addEventListener("change", (e) => { if (e.target.name === "paid_via") { form.via_ref.value = ""; form.via_label.value = ""; draw(); } });
  slot.addEventListener("click", (e) => {
    if (e.target.closest("[data-change]")) { form.via_ref.value = ""; form.via_label.value = ""; draw(); return; }
    const b = e.target.closest("[data-ref]");
    if (b) { form.via_ref.value = b.dataset.ref; form.via_label.value = b.dataset.label; draw(); }
  });
  form.addEventListener("input", () => { err.hidden = true; });
  sheet.querySelector("[data-close]").addEventListener("click", () => sheet.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fail = (m) => { err.textContent = m; err.hidden = false; };
    const name = form.name.value.trim();
    const payee = form.payee?.value.trim() || "";
    const ref = via() === "person" ? form.via_ref.value : payee;
    const amount = parseKES(form.amount.value);
    const day = Number(form.day.value);
    if (!name) return fail(rent ? "Give it a name." : "Give the chama a name.");
    if (!ref || ref.length < 3) return fail(via() === "person" ? "Pick the person you pay." : "Type the paybill or business name.");
    if (!(amount > 0)) return fail(rent ? "Type the monthly rent." : "Type the contribution.");
    const extras = rent ? [["Water", form.water.value], ["Other", form.other.value]]
      .map(([n, v]) => ({ name: n, amount_minor: parseKES(v || "0") || 0 })).filter((x) => x.amount_minor > 0) : [];
    if (!(day >= 1 && day <= 31)) return fail("The due day is a number from 1 to 31.");
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const c = await api.post("/chamas", {
        name, paid_via: via(), via_ref: ref, via_label: via() === "person" ? form.via_label.value : payee, amount_minor: amount, day_of_month: day, kind, extras,
      });
      sheet.close();
      showToast(`Tracking ${c.name}.`);
      onDone?.(c);
    } catch (error) {
      if (error?.status === 402) sheet.close();
      fail(error?.message || (rent ? "Couldn't track rent." : "Couldn't add the chama."));
      btn.disabled = false;
    }
  });
  draw();
  sheet.showModal();
  form.name.focus();
}

function questionRow(q) {
  return html`<li class="row chama-q">
    <div class="row-main">
      <span class="row-title">${kes(q.amount_minor)} to ${q.receiver} · ${formatDaySmart(q.on)}</span>
      <span class="row-meta">${q.month_label}: ${WHY[q.why] || WHY.amount}</span>
      <span class="bill-suggestion-actions">
        <button type="button" class="btn btn-primary btn-sm" data-answer="contribution" data-tx="${q.transaction_id}">Yes</button>
        <button type="button" class="btn btn-soft btn-sm" data-answer="other" data-tx="${q.transaction_id}">No, something else</button>
      </span>
    </div>
  </li>`;
}

function monthBlock(m) {
  const [text, tone] = statusOf(m);
  return html`<li class="chama-month">
    <div class="row"><div class="row-main"><span class="row-title">${m.label}</span><span class="row-meta">due ${formatDay(m.due_on)}</span></div>
      <span class="row-meta chama-status" data-tone="${tone}">${text}</span></div>
    ${m.payments.map((p) => html`<div class="row bill-sub">
      <span class="row-meta">${formatDaySmart(p.on)}${p.answer === "other" ? " · not a contribution" : p.late ? " · late" : ""}</span>
      <span class="row-meta num">${kes(p.amount_minor)}
        ${p.answer && p.transaction_id ? html` <button type="button" class="chip-btn" data-answer="" data-tx="${p.transaction_id}">Undo</button>` : ""}</span>
    </div>`)}
  </li>`;
}

export async function render(outlet, { signal, params }) {
  if (!params?.id) { location.hash = "#bills"; return; }
  setHTML(outlet, html`<div class="stack" aria-hidden="true"><div class="skeleton skeleton--card"></div></div>`);
  const load = () => api.get(`/chamas/${encodeURIComponent(params.id)}`, { signal });
  let c;
  try { c = await load(); } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  let editing = false, confirmDelete = false, busy = false;
  const paint = () => {
    const title = document.getElementById("page-title");
    if (title) title.textContent = c.name;
    const rent = c.kind === "rent";
    const cur = c.current;
    const [curText, curTone] = cur ? statusOf(cur) : ["", ""];
    setHTML(outlet, html`
      <div class="stack">
        <header class="tx-topbar"><div class="tx-topbar-left">
          <button type="button" class="tx-ghost-btn" data-back aria-label="Back">←</button>
          <div><h2 class="tx-topbar-title">${c.name}</h2><p class="eyebrow">Chama</p></div>
        </div></header>
        <section class="card stack" aria-label="${c.name}">
          <p class="row-meta">${kes(c.amount_minor)} to ${c.via_label} on the ${ordinal(c.day_of_month)}</p>
          ${cur ? html`<div class="bill-rate"><span class="eyebrow">${cur.label}</span>
            <div class="bill-rate-value chama-status" data-tone="${curTone}">${curText}</div>
            <span class="row-meta">${cur.status === "partial" ? "" : `${kes(cur.paid_minor)} of ${kes(cur.target_minor)} · `}due ${formatDay(cur.due_on)}</span></div>` : ""}
          <div class="bill-figs">
            <div class="stat"><span class="eyebrow">Contributed</span><div class="stat-value num">${kes(c.total_contributed_minor)}</div></div>
            <div class="stat"><span class="eyebrow">Months paid</span><div class="stat-value num">${c.months_paid} of ${c.months_counted}</div></div>
            <div class="stat"><span class="eyebrow">On time in a row</span><div class="stat-value num">${c.streak}</div></div>
          </div>
        </section>
        ${c.questions_list?.length ? html`<section class="card"><div class="card-head"><h3 class="card-title">${rent ? "Is this rent?" : "Is this your contribution?"}</h3></div>
          <ul class="rows">${c.questions_list.map(questionRow)}</ul></section>` : ""}
        <section class="card"><div class="card-head"><h3 class="card-title">Every month</h3></div>
          ${c.months?.length ? html`<ul class="rows chama-months">${c.months.map(monthBlock)}</ul>` : html`<p class="row-meta">No months yet.</p>`}</section>
        <section class="card stack"><div class="card-head"><h3 class="card-title">Settings</h3></div>
          <label class="row chama-remind"><span class="row-main"><span class="row-title">Remind me</span>
            <span class="row-meta">When a contribution isn't in the day after it's due, or a payment needs a check.</span></span>
            <input type="checkbox" class="hub-switch" data-remind ${c.remind ? "checked" : ""}></label>
          ${editing
            ? html`<form class="stack" data-edit-form>
                <label class="field"><span>${rent ? "Monthly rent (KES)" : "Contribution (KES)"}</span><input class="input" name="amount" inputmode="decimal" value="${String(c.amount_minor / 100)}"></label>
                <label class="field"><span>Day of the month it's due</span><input class="input" name="day" inputmode="numeric" maxlength="2" value="${String(c.day_of_month)}"></label>
                <div class="bill-actions"><button type="button" class="btn btn-soft" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
              </form>`
            : html`<button type="button" class="btn btn-soft btn-block" data-editing>Change amount or day</button>`}
          ${confirmDelete
            ? html`<p class="row-meta">Stop tracking ${c.name}? Your payments stay in your ledger.</p>
                <div class="bill-actions"><button type="button" class="btn btn-soft" data-keep>Keep it</button><button type="button" class="btn btn-danger" data-delete>Stop tracking</button></div>`
            : html`<button type="button" class="btn btn-danger btn-block" data-confirm-delete>Stop tracking</button>`}
        </section>
      </div>`);
  };
  const save = async (fn, ok) => {
    if (busy) return;
    busy = true;
    try { c = await fn(); if (ok) showToast(ok); } catch (e) { showToast(e?.message || "Couldn't do that."); }
    busy = false;
    paint();
  };
  paint();
  outlet.addEventListener("click", async (e) => {
    if (e.target.closest("[data-back]")) { if (window.history.length > 1) window.history.back(); else location.hash = "#bills"; return; }
    const ans = e.target.closest("[data-answer]");
    if (ans) {
      await save(() => api.post(`/chamas/${encodeURIComponent(c.id)}/answers`, { transaction_id: ans.dataset.tx, answer: ans.dataset.answer || null }));
      return;
    }
    if (e.target.closest("[data-editing]")) { editing = true; paint(); return; }
    if (e.target.closest("[data-cancel]")) { editing = false; paint(); return; }
    if (e.target.closest("[data-confirm-delete]")) { confirmDelete = true; paint(); return; }
    if (e.target.closest("[data-keep]")) { confirmDelete = false; paint(); return; }
    if (e.target.closest("[data-delete]")) {
      try { await api.del(`/chamas/${encodeURIComponent(c.id)}`); showToast(`Stopped tracking ${c.name}.`); location.hash = "#bills"; } catch (err) { showToast(err?.message || "Couldn't do that."); }
    }
  }, { signal });
  outlet.addEventListener("change", async (e) => {
    const sw = e.target.closest("[data-remind]");
    if (sw) await save(() => api.patch(`/chamas/${encodeURIComponent(c.id)}`, { remind: sw.checked }), sw.checked ? "Reminders on." : "Reminders off.");
  }, { signal });
  outlet.addEventListener("submit", async (e) => {
    const form = e.target.closest("[data-edit-form]");
    if (!form) return;
    e.preventDefault();
    const amount = parseKES(form.amount.value);
    const day = Number(form.day.value);
    if (!(amount > 0) || !(day >= 1 && day <= 31)) { showToast("Type an amount, and a day from 1 to 31."); return; }
    editing = false;
    await save(() => api.patch(`/chamas/${encodeURIComponent(c.id)}`, { amount_minor: amount, day_of_month: day }), "Saved.");
  }, { signal });
}
