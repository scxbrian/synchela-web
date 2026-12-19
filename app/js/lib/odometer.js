// The hero balance rolls digit by digit, like an odometer, when an account is picked or a sync
// changes it (the phone app does the same). Each digit is a strip of 0–9 slid into place; the
// rest ("KES ", commas, a minus) stays still. Reduced motion: no roll.

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function digitStrip(d) {
  const strip = document.createElement("span");
  strip.className = "odo-strip";
  for (let i = 0; i <= 9; i++) {
    const s = document.createElement("span");
    s.textContent = String(i);
    strip.append(s);
  }
  strip.style.transform = `translateY(-${d * 10}%)`;
  const box = document.createElement("span");
  box.className = "odo-digit";
  box.append(strip);
  return box;
}

/** Fill `el` with `text`, rolling each digit from the matching digit of `fromText`. */
export function rollTo(el, fromText, text) {
  if (!el) return;
  if (!fromText || fromText === text || reduced()) {
    el.textContent = text;
    return;
  }
  el.setAttribute("aria-label", text);
  el.textContent = "";
  // Line digits up from the right, so 9,950 → 10,050 rolls the hundreds, not the first digit.
  const from = [...fromText].filter((c) => /\d/.test(c));
  const toDigits = [...text].filter((c) => /\d/.test(c)).length;
  let di = 0;
  const strips = [];
  for (const ch of text) {
    if (/\d/.test(ch)) {
      const old = from[from.length - (toDigits - di)];
      const start = old != null ? Number(old) : 0;
      const box = digitStrip(start);
      box.setAttribute("aria-hidden", "true");
      el.append(box);
      strips.push([box.firstChild, Number(ch), start]);
      di++;
    } else {
      const s = document.createElement("span");
      s.textContent = ch;
      s.setAttribute("aria-hidden", "true");
      el.append(s);
    }
  }
  // Next frame: slide each strip to its new digit (CSS transition does the roll).
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const [strip, d] of strips) strip.style.transform = `translateY(-${d * 10}%)`;
  }));
  // Back to plain text after the roll, so copy and find-in-page see a normal number.
  setTimeout(() => { if (el.isConnected) { el.textContent = text; el.removeAttribute("aria-label"); } }, 520);
}
