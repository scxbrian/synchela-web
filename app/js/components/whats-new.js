/* Settings → What's new: every update, what's new, what got better and what was fixed. The
   notes come from the server (GET /changelog), so they read the same in the app and here. */
import { $, html, setHTML } from "../lib/dom.js";
import { api } from "../api/client.js";
import { formatDayLong } from "../lib/dates.js";

const SECTIONS = [["new", "New"], ["improved", "Better"], ["fixed", "Fixed"]];

function release(r) {
  return html`
    <section class="whats-new-release">
      <div class="row-between">
        <h3 class="whats-new-version">Version ${r.version}</h3>
        <span class="row-meta">${r.date ? formatDayLong(r.date) : ""}</span>
      </div>
      ${SECTIONS.filter(([key]) => r[key]?.length).map(([key, label]) => html`
        <span class="eyebrow">${label}</span>
        <ul class="whats-new-list">${r[key].map((line) => html`<li>${line}</li>`)}</ul>
      `)}
    </section>
  `;
}

export async function openWhatsNew() {
  const sheet = $("#sheet");
  if (!sheet) return;
  const draw = (body) => {
    setHTML(sheet, html`
      <div class="legal-sheet">
        <div class="legal-sheet-head">
          <div><h2 class="legal-sheet-title">What's new</h2><p class="legal-sheet-meta">Every update, newest first</p></div>
          <button type="button" id="whats-new-close" class="sheet-close" aria-label="Close">Done</button>
        </div>
        <div class="legal-sheet-body">${body}</div>
      </div>
    `);
    sheet.querySelector("#whats-new-close")?.addEventListener("click", () => sheet.close());
  };
  draw(html`<p class="row-meta">Loading…</p>`);
  if (!sheet.open) sheet.showModal();
  try {
    const { releases = [] } = await api.get("/changelog");
    draw(releases.map(release));
  } catch {
    draw(html`<p class="row-meta">Couldn't load what's new. Check your connection and try again.</p>`);
  }
}
