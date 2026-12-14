// "Help add your bank": the same masking as the server's services/formats.py and the app's
// FormatSamples.kt (tests/lib.test.mjs holds the shared cases). Digits become #, long codes
// XX##, emails and links go; any word the person taps becomes [hidden].

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const LINK = /\b(?:https?:\/\/|www\.)\S+/gi;
const CODE = /\b(?=[A-Za-z0-9]*[A-Za-z])(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{8,}\b/g;
const CURRENCY = /^(kshs|ksh|kes|usd)(?=\d)/i;

export const HIDDEN = "[hidden]";

export function maskSms(body) {
  return String(body || "")
    .replace(EMAIL, "[email]")
    .replace(LINK, "[link]")
    .replace(CODE, (w) => (CURRENCY.test(w) ? w : w.replace(/\d/g, "#").replace(/[A-Za-z]/g, "X")))
    .replace(/\d/g, "#");
}

export const smsTokens = (masked) => masked.split(/\s+/).filter(Boolean);

const BEFORE_NAME = new Set(["to", "from", "dear", "by", "for"]);
const NOT_NAMES = new Set([
  "KES", "KSH", "KSHS", "USD", "MPESA", "M-PESA", "A/C", "AC", "ACCOUNT", "ON", "AT", "IS", "THE", "YOUR",
  "CUSTOMER", "MEMBER", "LOAN", "SAVINGS", "BALANCE", "BANK", "SACCO", "FROM", "TO", "VIA", "PAYBILL", "TILL",
]);
const trimPunct = (w) => w.replace(/^[,.:;]+|[,.:;]+$/g, "");

/** Capitalised words straight after to/from/Dear (up to three) start hidden: probably a name. */
export function likelyNames(tokens) {
  const out = new Set();
  tokens.forEach((t, i) => {
    if (!BEFORE_NAME.has(trimPunct(t.toLowerCase()))) return;
    for (let j = i + 1; j < tokens.length && j <= i + 3; j++) {
      const w = trimPunct(tokens[j]);
      if (!w || w[0] !== w[0].toUpperCase() || w[0] === w[0].toLowerCase() || w.includes("#")
        || NOT_NAMES.has(w.toUpperCase()) || w.startsWith("[")) break;
      out.add(j);
    }
  });
  return out;
}

export const joinTokens = (tokens, hidden) => tokens.map((t, i) => (hidden.has(i) ? HIDDEN : t)).join(" ");
