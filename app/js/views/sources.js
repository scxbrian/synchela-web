// Account records (the phone's Sources screen): where each account's records come from — the
// statements uploaded and the SMS read — and whether its balance matches the last SMS.
// Reading the phone's messages again is phone-only; here you can upload a newer statement
// or match the balance to the messages already read.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const moment = (iso) => (iso ? new Date(iso).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

function card(a) {
  const s = a.statements || {};
  const m = a.messages || {};
  const c = a.balance_check;
  return html`
    <section class="card stack" data-source="${a.id}">
      <div class="smart-top">
        <span class="row-main"><span class="row-title">${a.name}</span><span class="row-meta">${a.provider || a.subtype || a.kind}</span></span>
        <span class="amount num">${formatKES(a.balance_minor, { cents: false })}</span>
      </div>
      <h3 class="card-title">Statements</h3>
      ${s.lines > 0 && s.from && s.to
        ? html`<p class="row-title">Covers ${formatDay(s.from)} – ${formatDay(s.to)}</p><p class="row-meta">${count(s.lines, "line")}</p>`
        : html`<p class="row-meta">No statement lines yet.</p>`}
      ${s.last_uploaded_at ? html`<p class="row-meta">Last uploaded ${moment(s.last_uploaded_at)}${s.uploads > 1 ? ` · ${s.uploads} uploads` : ""}</p>` : ""}
      <a class="btn btn-soft btn-block" href="#import${s.provider_key ? `?provider=${encodeURIComponent(s.provider_key)}` : ""}">${s.lines > 0 ? "Re-upload statement" : "Upload statement"}</a>
      <h3 class="card-title">Messages</h3>
      ${m.read > 0
        ? html`<p class="row-title">${count(m.read, "message")} read</p><p class="row-meta">Last one ${moment(m.to)}${m.senders?.length ? ` · from ${m.senders.join(", ")}` : ""}</p>`
        : html`<p class="row-meta">No messages read for this account yet.</p>`}
      ${c ? html`
        <p class="row-meta" data-tone="${c.matches ? "pos" : "neg"}">${c.matches
          ? `Matches your last SMS: ${formatKES(c.reported_minor, { cents: false })}${c.reported_at ? ` on ${moment(c.reported_at)}` : ""}`
          : `Your last SMS said ${formatKES(c.reported_minor, { cents: false })}${c.reported_at ? ` on ${moment(c.reported_at)}` : ""}; the ledger had ${formatKES(c.ledger_minor, { cents: false })}.`}</p>
        ${c.matches ? "" : html`<button type="button" class="btn btn-primary btn-block" data-rematch="${a.id}">Match balance to messages</button>`}` : ""}
      <p class="field-hint">Reading the phone's stored messages again is done in the app on your phone.</p>
    </section>`;
}

export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="skeleton skeleton--card"></div>`);
  let data;
  try {
    data = await api.get("/sources", { signal });
  } catch (err) {
    if (isAbort(err)) return;
    setHTML(outlet, errorNotice(err));
    return;
  }
  // Messages read from your phones, counted on the server: a message sent twice counts once.
  let sms = null;
  try { sms = await api.get("/ingest/sms/stats", { signal }); } catch { /* the count is extra */ }
  const draw = () => setHTML(outlet, html`
    <div class="stack">
      <p class="eyebrow">Where each account's records come from. Upload a newer statement, or fix a balance that doesn't match your last SMS.</p>
      ${sms?.read
        ? html`<section class="card stack" aria-label="Messages">
            <span class="eyebrow">Messages from your phones</span>
            <div class="stat-value num">${sms.read.toLocaleString("en-KE")} read</div>
            <p class="row-meta detail-wrap">${sms.added.toLocaleString("en-KE")} became entries in your ledger. The rest were balances, notices or messages we can't read yet. A message sent twice counts once.</p>
          </section>`
        : ""}
      ${data.accounts?.length ? data.accounts.map(card) : notice({ title: "No accounts yet", body: "Upload a statement, or turn on SMS capture in the app on your phone." })}
    </div>`);
  draw();
  outlet.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-rematch]");
    if (!b) return;
    const acct = data.accounts.find((x) => x.id === b.dataset.rematch);
    b.disabled = true;
    b.textContent = "Working…";
    try {
      const res = await api.post(`/sources/${encodeURIComponent(acct.id)}/rematch`, {});
      data.accounts = data.accounts.map((x) => (x.id === acct.id ? res.account : x));
      showToast(`Matched ${acct.name} to its messages again.`);
      draw();
    } catch (err) {
      showToast(err?.message || "That didn't work. Try again.");
      b.disabled = false;
      b.textContent = "Match balance to messages";
    }
  }, { signal });
}
