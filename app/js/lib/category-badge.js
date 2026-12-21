import { html } from "./dom.js";
import { icon } from "../components/icon.js";

const RULES = [
  { test: /food|dining|restaurant|cafe|coffee|lunch|dinner|breakfast|snack/i, glyph: "utensils", tone: "olive" },
  { test: /grocer|supermarket|naivas|quickmart|carrefour|market/i, glyph: "cart", tone: "green" },
  { test: /motor ?bike|motor ?cycle|boda|piki ?piki|nduthi|scooter/i, glyph: "motorbike", tone: "emerald" },
  { test: /transport|uber|bolt|matatu|fuel|petrol|parking|fare|travel|trip/i, glyph: "car", tone: "emerald" },
  { test: /bill|utilit|power|kplc|water|electricity|internet|wifi|fiber/i, glyph: "bolt", tone: "amber" },
  { test: /airtime|data|safaricom|airtel|telkom|bundles|telecom/i, glyph: "sim", tone: "teal" },
  { test: /rent|housing|house|mortgage|home/i, glyph: "home", tone: "emerald" },
  { test: /saving|mmf|etica|ziidi|m-?shwari|lock|invest|chama/i, glyph: "piggy", tone: "green" },
  { test: /debt|loan|fuliza|repay|credit|fee|charge|tariff/i, glyph: "card", tone: "brown" },
  { test: /transfer/i, glyph: "transfer", tone: "emerald" },
  { test: /shop|cloth|fashion|electronics|personal care/i, glyph: "cart", tone: "olive" },
  { test: /health|hospital|clinic|pharmacy|chemist|medical|doctor/i, glyph: "health", tone: "coral" },
  { test: /entertain|movie|cinema|netflix|game|fun/i, glyph: "film", tone: "cyan" },
  { test: /subscri|spotify|software|cloud|apple|google/i, glyph: "repeat", tone: "purple" },
  { test: /salary|wage|payroll|client|freelance|business|consult|retainer|side hustle/i, glyph: "briefcase", tone: "green" },
  { test: /gift|family|mom|dad|sister|brother|charity|giving|allowance|grant/i, glyph: "gift", tone: "coral" },
  { test: /educat|school|tuition|book|course/i, glyph: "education", tone: "cyan" },
  { test: /dividend|interest|refund|reversal/i, glyph: "piggy", tone: "teal" },
];

const FALLBACK_TONES = ["olive", "emerald", "amber", "teal", "brown", "coral", "cyan", "purple", "green"];

function hashTone(name) {
  let h = 0;
  const str = String(name || "");
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TONES[h % FALLBACK_TONES.length];
}

export function resolveCategoryBadge(name, kind = "expense") {
  const label = String(name || "").trim();
  for (const rule of RULES) {
    if (rule.test.test(label)) {
      return { glyph: rule.glyph, tone: rule.tone };
    }
  }
  const fallbackGlyph = kind === "income" ? "income" : kind === "transfer" ? "transfer" : "tag";
  return { glyph: fallbackGlyph, tone: hashTone(label || kind) };
}

export function categoryTile(name, kind = "expense") {
  const { glyph, tone } = resolveCategoryBadge(name, kind);
  return html`<span class="tile tile--circle" data-cat-tone="${tone}">${icon(glyph)}</span>`;
}