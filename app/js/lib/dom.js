/* Small DOM helpers. The important one is html``, a tagged template that
   escapes every interpolated value unless it is already marked as safe. */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

// Marks trusted markup (for example an icon you wrote yourself) so html`` leaves it alone.
export const raw = (markup) => new SafeHtml(String(markup));

function renderValue(value) {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(renderValue).join("");
  if (value === null || value === undefined || value === false) return "";
  return esc(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    out += renderValue(values[i]) + strings[i + 1];
  }
  return new SafeHtml(out);
}

// Refuses plain strings, so a forgotten html`` can never inject unescaped text.
export function setHTML(element, markup) {
  if (!(markup instanceof SafeHtml)) {
    throw new TypeError("setHTML expects html`...` output, not a plain string.");
  }
  element.innerHTML = markup.value;
  applyCss(element);
}

/** The site's security policy refuses style="" in markup, so sizes and colours that depend on
 * data are written as data-css="height:40%;order:2" and set here, from script, which it allows. */
export function applyCss(root) {
  if (!root?.querySelectorAll) return;
  const els = [...(root.matches?.("[data-css]") ? [root] : []), ...root.querySelectorAll("[data-css]")];
  for (const el of els) {
    for (const decl of String(el.getAttribute("data-css")).split(";")) {
      const at = decl.indexOf(":");
      if (at > 0) el.style.setProperty(decl.slice(0, at).trim(), decl.slice(at + 1).trim());
    }
  }
}