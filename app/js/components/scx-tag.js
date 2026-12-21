/* Who makes SyncHela: SCX Labs' mark (the scxlabs site's assets/logo.svg) and name, under the
   sign-in pages and at the end of You. */
import { html } from "../lib/dom.js";

export const scxTag = (text = "by SCX Labs") => html`
  <p class="scx-tag">
    <svg viewBox="0 0 100 140" width="13" height="18" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M78 8 L33 21 L24 72 L47 78 L36 132 L73 72 L49 65 L52 38 L64 56 L68 56 L73 20 L78 8 Z M63 29.5 A2.5 2.5 0 1 1 58 29.5 A2.5 2.5 0 1 1 63 29.5 Z"/></svg>
    ${text}
  </p>`;
