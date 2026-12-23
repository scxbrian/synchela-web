// Phones and numbers (#phones), as on the phone since 1.0.51: each phone that reads messages into
// this account, its SIM lines and their wallets, and "Stop reading from this phone". From a
// laptop this is how to stop a lost phone, or one added by mistake.
import { api, isAbort } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatDaySmart } from "../lib/dates.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";

/** The lines grouped by phone, in the order they were added. */
export function byPhone(lines) {
  const phones = new Map();
  for (const l of lines) {
    if (!phones.has(l.phone)) phones.set(l.phone, { key: l.phone, name: l.device_name || "A phone", lines: [], stopped: false, seen: "" });
    const p = phones.get(l.phone);
    p.lines.push(l);
    p.stopped = p.stopped || l.stopped;
    if (l.seen_at > p.seen) p.seen = l.seen_at;
  }
  return [...phones.values()];
}

function phoneCard(p) {
  return html`
    <section class="card stack" aria-label="${p.name}">
      <div class="card-head">
        <h2 class="card-title">${p.name}${p.stopped ? " · stopped" : ""}</h2>
        ${p.seen ? html`<span class="eyebrow">last seen ${formatDaySmart(p.seen.slice(0, 10))}</span>` : ""}
      </div>
      <ul class="rows">${p.lines.map((l) => html`
        <li class="row">
          <div class="row-main">
            <span class="row-title">${l.name || l.wallet_name || `SIM ${l.slot + 1}`}</span>
            <span class="row-meta">${l.wallet_name ? `Wallet: ${l.wallet_name}` : "No M-Pesa wallet"}${l.shared ? " · shared with another line" : ""}</span>
          </div>
        </li>`)}</ul>
      ${p.stopped
        ? html`<p class="field-hint">SyncHela doesn't add messages from this phone. What it sent before stays in your ledger.</p>
            <button type="button" class="btn btn-soft btn-block" data-resume="${p.lines[0].id}">Start reading from this phone again</button>`
        : html`<button type="button" class="btn btn-soft btn-block" data-stop="${p.lines[0].id}" data-name="${p.name}">Stop reading from this phone</button>`}
    </section>`;
}

export async function render(outlet, { signal }) {
  setHTML(outlet, html`<div class="skeleton skeleton--card" aria-hidden="true"></div>`);
  const load = async () => {
    let data;
    try {
      data = await api.get("/phone-lines", { signal });
    } catch (err) {
      if (isAbort(err)) return;
      setHTML(outlet, errorNotice(err));
      return;
    }
    const phones = byPhone(data.lines || []);
    setHTML(outlet, html`
      <div class="stack">
        <p class="eyebrow">Each SIM with M-Pesa has its own wallet, named after the phone. Names and joining lines are set in the app on the phone.</p>
        ${phones.length
          ? phones.map(phoneCard)
          : notice({ title: "No phones yet", body: "Turn on SMS capture in the SyncHela app on your Android phone and it shows here." })}
      </div>`);
  };
  outlet.addEventListener("click", async (e) => {
    const stop = e.target.closest("[data-stop]");
    const resume = e.target.closest("[data-resume]");
    const btn = stop || resume;
    if (!btn) return;
    if (stop && !confirm(`Stop reading from ${stop.dataset.name}? Messages it sends from now on are not added. What it already sent stays in your ledger; to clear that, reset your data in You. You can start it again here.`)) return;
    btn.disabled = true;
    try {
      await api.post(`/phone-lines/${encodeURIComponent(stop ? stop.dataset.stop : resume.dataset.resume)}/${stop ? "stop" : "resume"}`);
      showToast(stop ? `SyncHela no longer reads messages from ${stop.dataset.name}.` : "SyncHela reads this phone's messages again.");
      await load();
    } catch (err) {
      btn.disabled = false;
      showToast(err?.message || "Couldn't do that.");
    }
  }, { signal });
  await load();
}
