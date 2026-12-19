// "Same person under another name? Join them" (the phone's JoinPayeesSheet): tick every name
// that is this person; their payments then show, add up and count for bills as one.
import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatDay } from "../lib/dates.js";
import { showToast } from "./toast.js";

export function openJoinPayees(query, onDone = () => {}) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const picked = new Set();
  let found = [];
  let showAs = query;
  let search = query;
  let timer;

  const list = () => found.length
    ? html`<ul class="rows">${found.map((p) => html`<li><label class="smart-item">
        <input type="checkbox" data-name="${p.name}" ${picked.has(p.name) ? "checked" : ""}>
        <span class="row-main"><span class="row-title">${p.name}</span>
        <span class="row-meta">${p.count} payment${p.count === 1 ? "" : "s"}${p.last_on ? ` · last ${formatDay(p.last_on)}` : ""}</span></span>
      </label></li>`)}</ul>`
    : html`<p class="row-meta">No names match.</p>`;

  const button = () => {
    const b = sheet.querySelector("#join-go");
    if (!b) return;
    b.textContent = `Join ${picked.size} as ${showAs.trim() || "…"}`;
    b.disabled = picked.size < 2 || !showAs.trim();
  };

  const load = async () => {
    try {
      found = (await api.get("/payees", { query: search.trim() ? { q: search.trim() } : {} })).payees || [];
    } catch { found = []; }
    if (!picked.size) found.filter((p) => p.name.toLowerCase() === query.toLowerCase()).forEach((p) => picked.add(p.name));
    const box = sheet.querySelector("#join-list");
    if (box) setHTML(box, list());
    button();
  };

  setHTML(sheet, html`
    <div class="sheet-body stack">
      <div class="sheet-head">
        <h2 class="sheet-title">Join names for one person</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">✕</button>
      </div>
      <p class="eyebrow">Tick every name that is this person. Their payments then show, add up and count for bills as one.</p>
      <label class="field"><span>Show them as</span><input class="input" id="join-as" value="${showAs}"></label>
      <input class="input" id="join-search" type="search" placeholder="Search names" value="${search}" aria-label="Search names">
      <div id="join-list"><div class="skeleton skeleton--card"></div></div>
      <button type="button" class="btn btn-primary btn-block" id="join-go" disabled>Join</button>
    </div>`);
  const close = () => (sheet.open ? sheet.close() : sheet.removeAttribute("open"));
  if (typeof sheet.showModal === "function" && !sheet.open) sheet.showModal(); else sheet.setAttribute("open", "");

  sheet.querySelector("[data-close]").addEventListener("click", close);
  sheet.querySelector("#join-as").addEventListener("input", (e) => { showAs = e.target.value; button(); });
  sheet.querySelector("#join-search").addEventListener("input", (e) => {
    search = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  });
  sheet.querySelector("#join-list").addEventListener("change", (e) => {
    const n = e.target.dataset?.name;
    if (!n) return;
    e.target.checked ? picked.add(n) : picked.delete(n);
    button();
  });
  sheet.querySelector("#join-go").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = "Joining…";
    try {
      const res = await api.post("/payees/merge", { names: [...picked], into: showAs.trim() });
      close();
      showToast(`Joined: ${res.renamed ?? 0} payments now show as ${showAs.trim()}.`);
      onDone(showAs.trim());
    } catch (err) {
      showToast(err?.message || "Couldn't join them.");
      button();
    }
  });
  load();
}
