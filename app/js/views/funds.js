// Wealth › Money market funds you could join (#funds, 27 Dec 2026). Each fund's latest published
// yield after the 15% withholding tax and before it, the day it was published, the minimum, how
// to join and where the figure came from. Funds you already have are marked. Not advice.
import { api, isAbort } from "../api/client.js";
import { formatDay } from "../lib/dates.js";
import { html, setHTML } from "../lib/dom.js";
import { errorNotice } from "../components/notice.js";
import { inCurrency } from "./interest.js";

const day = (iso) => `${formatDay(iso)} ${iso.slice(0, 4)}`;

export function minimumText(f) {
  if (f.minimum_minor == null) return "not published";
  return f.minimum_minor === 0 ? "none" : inCurrency(f.minimum_minor, f.currency).replace(".00", "");
}

export function fundRow(f, exampleMinor) {
  return html`<li><details class="fund">
    <summary class="row">
      <span class="row-main">
        <span class="row-title">${f.name}${f.yours ? html` <span class="pill" data-tone="pos">Yours</span>` : ""}</span>
        <span class="row-meta">${f.manager}</span>
      </span>
      <span class="num"><strong>${f.net_pct != null ? `${f.net_pct}%` : "—"}</strong><span class="row-meta"> ${f.gross_pct != null ? `after tax · ${f.gross_pct}% before` : "no yield yet"}</span></span>
    </summary>
    <div class="stack fund-more">
      ${f.month_on_example_minor != null ? html`<p>${inCurrency(exampleMinor, f.currency).replace(".00", "")} would earn about ${inCurrency(f.month_on_example_minor, f.currency)} a month after tax at this yield.</p>` : ""}
      <p class="row-meta">Minimum to start: ${minimumText(f)}</p>
      <p class="row-meta">How to join: ${f.how_to_join || `ask ${f.manager} or a licensed agent`}</p>
      ${f.website ? html`<p class="row-meta">Website: ${f.website}</p>` : ""}
      <p class="field-hint">${[f.yield_on ? `Yield published ${day(f.yield_on)}` : null, f.source].filter(Boolean).join(" · ")}</p>
    </div>
  </details></li>`;
}

export async function render(outlet, { signal }) {
  let d;
  try {
    d = await api.get("/wealth/funds", { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  const draw = (currency) => setHTML(outlet, html`<div class="stack stack--gap4">
    <a class="card-link" href="#wealth">Wealth</a>
    <p class="row-meta">Yields are what each fund last published. After tax is what you'd keep once the ${d.tax_pct}% withholding tax is taken.</p>
    <div class="chips" role="group" aria-label="Currency">
      <button type="button" class="chip" data-currency="KES" aria-pressed="${currency === "KES"}">Shilling funds</button>
      <button type="button" class="chip" data-currency="USD" aria-pressed="${currency === "USD"}">Dollar funds</button>
    </div>
    <section class="card"><ul class="rows">${d.funds.filter((f) => f.currency === currency).map((f) => fundRow(f, d.example_minor))}</ul></section>
    <p class="field-hint">${d.note}</p>
  </div>`);
  draw("KES");
  outlet.addEventListener("click", (event) => {
    const pick = event.target.closest?.("[data-currency]");
    if (pick) draw(pick.dataset.currency);
  });
}
