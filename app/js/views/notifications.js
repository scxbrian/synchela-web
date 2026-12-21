// Notifications (#notifications): what needs the person, which stays until it is done, and what
// happened. Each opens the page that deals with it. Being shown here is what marks one as read.
import { isAbort } from "../api/client.js";
import { formatDaySmart } from "../lib/dates.js";
import { html, setHTML } from "../lib/dom.js";
import { hrefFor, loadNotifications, markRead } from "../lib/notifications.js";
import { icon } from "../components/icon.js";
import { errorNotice, notice } from "../components/notice.js";
import { openPlanSheet } from "../components/plan-sheet.js";
import { loadQuestions, openQuestionsSheet } from "./questions.js";

const ICONS = {
  bill: "repeat", loan: "card", pay: "briefcase", question: "cash", category: "tag", plan: "gift",
  account: "user", budget: "gauge", challenge: "trophy", referral: "gift",
};

const nairobiDay = (iso) => new Date(new Date(iso).getTime() + 3 * 3_600_000).toISOString().slice(0, 10);

export function row(n) {
  return html`
    <li>
      <a class="note-row row--interactive" href="${hrefFor(n.link)}" data-link="${n.link}">
        <span class="tile tile--circle" data-cat-tone="${n.needs_you ? "orange" : "green"}">${icon(ICONS[n.kind] || "bell")}</span>
        <span class="row-main">
          <span class="row-title">${n.title}${n.read ? "" : html` <span class="note-new">New</span>`}</span>
          <span class="row-meta">${n.body}</span>
          ${n.needs_you ? "" : html`<span class="row-meta">${formatDaySmart(nairobiDay(n.at))}</span>`}
        </span>
        ${icon("chevron-right")}
      </a>
    </li>
  `;
}

const section = (id, title, items) => items.length
  ? html`
      <section class="card" aria-labelledby="${id}">
        <div class="card-head"><h2 id="${id}" class="card-title">${title}</h2></div>
        <ul class="rows">${items.map(row)}</ul>
      </section>`
  : "";

export async function render(outlet, { signal }) {
  let data;
  try {
    data = await loadNotifications({ signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  const { needs_you: needs = [], earlier = [] } = data;
  setHTML(outlet, html`
    <div class="stack stack--gap4">
      ${needs.length + earlier.length === 0
        ? notice({ title: "You're all caught up", body: "Bills due, budgets, cash to explain and challenge news show here." })
        : ""}
      ${section("notes-needs", "Needs you", needs)}
      ${section("notes-earlier", "Earlier", earlier)}
    </div>
  `);
  markRead([...needs, ...earlier].filter((n) => !n.read).map((n) => n.id)).catch(() => {});

  outlet.addEventListener("click", async (event) => {
    const link = event.target.closest?.("[data-link]")?.dataset.link;
    if (link !== "questions" && link !== "plans") return;
    event.preventDefault();
    if (link === "plans") {
      openPlanSheet({});
      return;
    }
    try {
      openQuestionsSheet(await loadQuestions({ signal }), () => render(outlet, { signal }));
    } catch (error) {
      if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    }
  });
}
