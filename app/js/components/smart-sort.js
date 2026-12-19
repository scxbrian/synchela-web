// Smart Uncategorised (the phone's SmartSuggestions): payments that repeat, grouped by payee or
// habit. Open a group to untick any that don't belong, pick a category (or a new one, or "moved
// to my own account"), then Add; or "Not this". Older payments can be sorted too.
import { api } from "../api/client.js";
import { html, setHTML } from "../lib/dom.js";
import { formatKES } from "../lib/money.js";
import { formatDay } from "../lib/dates.js";
import { showToast } from "./toast.js";

const NEW = "__new__";

export async function mountSmartSort(el, { kind = "expense", onFiled = () => {}, signal } = {}) {
  if (!el) return;
  let older = false;
  let data = null;
  let cats = [];
  const unticked = new Map(); // key -> Set of transaction ids left out
  const open = new Set();

  const load = async () => {
    try {
      const [s, a] = await Promise.all([
        api.get("/categories/suggestions", { query: older ? { older: "true" } : {}, signal }),
        api.get("/accounts", { signal }),
      ]);
      data = s;
      cats = (a.accounts || []).filter((c) => c.kind === kind && !c.archived && !c.name.startsWith("Uncategorised"));
    } catch {
      data = null;
    }
    draw();
  };

  const card = (s) => {
    const left = unticked.get(s.key) || new Set();
    const items = s.items?.length ? s.items : s.examples || [];
    const picked = s.count - left.size;
    const isOpen = open.has(s.key);
    return html`
      <section class="card smart-card" data-key="${s.key}">
        <div class="smart-top">
          <span class="row-main">
            <span class="row-title">${s.label}</span>
            <span class="row-meta">${s.detail}</span>
          </span>
          <span class="amount num">${formatKES(s.total_minor, { cents: false })}</span>
        </div>
        ${s.remembered ? html`<p class="smart-remembered">Like the ones you filed before.</p>` : ""}
        <button type="button" class="card-link smart-toggle" data-open="${s.key}">${left.size ? `${picked} of ${s.count} picked · See all` : `See all ${s.count} payments`}</button>
        ${isOpen ? html`<ul class="rows smart-items">${items.map((e) => html`<li><label class="smart-item">
          <input type="checkbox" data-tick="${s.key}" value="${e.id}" ${left.has(e.id) ? "" : "checked"}>
          <span class="row-main"><span class="row-title">${e.name || s.label}</span><span class="row-meta">${formatDay(e.on)}${e.time ? ` · ${e.time}` : ""}</span></span>
          <span class="amount num">${formatKES(e.amount_minor)}</span></label></li>`)}</ul>
          <p class="field-hint">Untick any payment that doesn't belong. It stays in Uncategorised for you to file on its own.</p>` : ""}
        <div class="smart-form">
          ${kind === "expense" ? html`<select class="input" data-type="${s.key}" aria-label="Spending or moved">
            <option value="expense" ${s.suggested_type !== "transfer" ? "selected" : ""}>Spending</option>
            <option value="transfer" ${s.suggested_type === "transfer" ? "selected" : ""}>Moved to my own account</option></select>` : ""}
          <select class="input" data-cat="${s.key}" aria-label="Category" ${s.suggested_type === "transfer" ? "hidden" : ""}>
            ${cats.map((c) => html`<option value="${c.id}" ${c.id === s.category_id ? "selected" : ""}>${c.name}</option>`)}
            <option value="${NEW}" ${cats.length ? "" : "selected"}>New category…</option>
          </select>
          <input class="input" data-new="${s.key}" placeholder="Name the new category" ${cats.length ? "hidden" : ""}>
          <div class="receipt-actions">
            <button type="button" class="btn btn-primary" data-add="${s.key}" ${picked ? "" : "disabled"}>Add ${picked}</button>
            <button type="button" class="btn btn-soft" data-dismiss="${s.key}">Not this</button>
          </div>
        </div>
      </section>`;
  };

  const draw = () => {
    if (!data || (!data.suggestions?.length && !data.older_count && !older)) { el.replaceChildren(); return; }
    setHTML(el, html`
      <div class="stack smart-sort">
        <h3 class="card-title">${older ? "Sort older payments" : "Sort these in one tap"}</h3>
        <p class="field-hint">Payments that repeat, grouped. Open a group to see every payment in it and untick any that don't belong. Then Add, or Not this.</p>
        ${(data.suggestions || []).map(card)}
        ${!older && data.older_count ? html`<button type="button" class="btn btn-soft btn-block" data-older>Plus ${data.older_count} older payments (${formatKES(data.older_total_minor, { cents: false })}). Sort older ones too</button>` : ""}
        ${older ? html`<button type="button" class="btn btn-ghost btn-block" data-recent>Back to recent payments</button>` : ""}
      </div>`);
  };

  el.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("[data-older]")) { older = true; unticked.clear(); load(); return; }
    if (t.closest("[data-recent]")) { older = false; unticked.clear(); load(); return; }
    const o = t.closest("[data-open]");
    if (o) { const k = o.dataset.open; open.has(k) ? open.delete(k) : open.add(k); draw(); return; }
    const d = t.closest("[data-dismiss]");
    if (d) {
      try { await api.post("/categories/suggestions/dismiss", { key: d.dataset.dismiss }); } catch (err) { showToast(err?.message || "Couldn't do that."); return; }
      data.suggestions = data.suggestions.filter((s) => s.key !== d.dataset.dismiss);
      draw();
      return;
    }
    const a = t.closest("[data-add]");
    if (a) {
      const key = a.dataset.add;
      const s = data.suggestions.find((x) => x.key === key);
      const box = a.closest(".smart-card");
      const asType = box.querySelector(`[data-type]`)?.value || s.suggested_type || kind;
      const catVal = box.querySelector("[data-cat]").value;
      const newName = box.querySelector("[data-new]").value.trim();
      if (asType !== "transfer" && catVal === NEW && !newName) { showToast("Name the new category."); return; }
      const left = unticked.get(key) || new Set();
      const ids = left.size ? (s.items?.length ? s.items : s.transaction_ids.map((id) => ({ id }))).map((x) => x.id).filter((id) => !left.has(id)) : null;
      a.disabled = true; a.textContent = "Adding…";
      try {
        const res = await api.post("/categories/suggestions/apply", {
          key, as_type: asType,
          ...(asType !== "transfer" && catVal !== NEW ? { category_id: catVal } : {}),
          ...(asType !== "transfer" && catVal === NEW ? { new_category: newName } : {}),
          ...(ids ? { transaction_ids: ids } : {}),
          ...(older ? { older: true } : {}),
        });
        const more = res.similar_moved ? ` and ${res.similar_moved} like them` : "";
        showToast(asType === "transfer" ? `${res.moved} moved out of spending${more}.` : `${res.moved} filed under ${res.category_name || "the category"}${more}.`);
        onFiled();
        load();
      } catch (err) {
        showToast(err?.message || "Couldn't file them.");
        a.disabled = false;
      }
    }
  }, { signal });

  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.matches("[data-tick]")) {
      const key = t.dataset.tick;
      const set = unticked.get(key) || new Set();
      t.checked ? set.delete(t.value) : set.add(t.value);
      unticked.set(key, set);
      draw();
      return;
    }
    if (t.matches("[data-type]")) {
      const box = t.closest(".smart-card");
      const transfer = t.value === "transfer";
      box.querySelector("[data-cat]").hidden = transfer;
      box.querySelector("[data-new]").hidden = transfer || box.querySelector("[data-cat]").value !== NEW;
      return;
    }
    if (t.matches("[data-cat]")) {
      t.closest(".smart-card").querySelector("[data-new]").hidden = t.value !== NEW;
    }
  }, { signal });

  await load();
}
