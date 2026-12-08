import { html } from "../lib/dom.js";

export function skeletonRows(count = 5) {
  return html`
    <div class="skel-list" aria-hidden="true">
      ${Array.from({ length: count }).map(
        () => html`
          <div class="skel-row">
            <div class="skeleton skel-avatar"></div>
            <div class="skel-lines">
              <div class="skeleton skel-line" style="width: 56%;"></div>
              <div class="skeleton skel-line" style="width: 34%; height: 10px;"></div>
            </div>
            <div class="skeleton skel-amt"></div>
          </div>
        `
      )}
    </div>
  `;
}

export function skeletonScreen({ hero = true, stats = 2, rows = 5 } = {}) {
  return html`
    <div class="skel-shell" aria-hidden="true">
      ${hero ? html`<div class="skeleton skel-hero"></div>` : ""}
      ${stats > 0
        ? html`
            <div class="skel-grid">
              ${Array.from({ length: stats }).map(() => html`<div class="skeleton skel-stat"></div>`)}
            </div>
          `
        : ""}
      ${rows > 0 ? skeletonRows(rows) : ""}
    </div>
  `;
}