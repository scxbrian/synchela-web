// Invite friends (#invite): your code, and the weeks of Pro it earned. Off until launch: the API
// says so, and nothing links here until it is on.
import { api, isAbort } from "../api/client.js";
import { formatDay } from "../lib/dates.js";
import { html, setHTML } from "../lib/dom.js";
import { errorNotice, notice } from "../components/notice.js";
import { showToast } from "../components/toast.js";
import { spacedCode } from "./challenges.js";

export async function render(outlet, { signal }) {
  let data;
  try {
    data = await api.get("/referrals", { signal });
  } catch (error) {
    if (!isAbort(error)) setHTML(outlet, errorNotice(error));
    return;
  }
  if (!data.enabled) {
    setHTML(outlet, notice({ title: "Invites open soon", body: "You'll be able to invite friends and earn weeks of Pro." }));
    return;
  }
  setHTML(outlet, html`
    <div class="stack stack--gap4">
      <section class="card stack" aria-labelledby="invite-title">
        <h2 id="invite-title" class="card-title">Invite a friend, get a week of Pro</h2>
        <p>You get ${data.reward_days} days of Pro once your friend verifies their email and turns on automatic scanning, or imports a statement. Up to ${data.monthly_cap} friends a month.</p>
        <div class="challenge-code">
          <span><span class="eyebrow">Your code</span><strong class="num">${spacedCode(data.code)}</strong></span>
          <button type="button" class="btn btn-primary" data-share>Share</button>
        </div>
      </section>
      ${data.can_enter_code ? html`
        <form class="card stack" novalidate>
          <label class="field"><span>Did a friend invite you? Enter their code</span>
            <input class="input num" name="code" type="text" autocomplete="off" maxlength="12"></label>
          <button type="submit" class="btn btn-soft">Save</button>
        </form>` : ""}
      ${data.friends.length ? html`
        <section class="card" aria-labelledby="friends-title">
          <div class="card-head"><h2 id="friends-title" class="card-title">Your friends</h2><span class="eyebrow">${data.earned_days} days earned</span></div>
          <ul class="rows">${data.friends.map((f) => html`
            <li class="member-row"><span class="row-main"><span class="row-title">${f.name}</span>
              <span class="row-meta">Joined ${formatDay(f.joined_on)}</span></span>
              <span class="row-meta">${f.rewarded ? "Week earned" : "Setting up"}</span></li>`)}</ul>
        </section>` : ""}
    </div>
  `);
  outlet.querySelector("[data-share]")?.addEventListener("click", async () => {
    const text = `I use SyncHela to see where my money goes. Join with my code ${spacedCode(data.code)}: ${data.link}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        showToast("Invite copied.");
      }
    } catch (error) {
      if (!isAbort(error)) showToast(`Your code is ${spacedCode(data.code)}`);
    }
  });
  outlet.querySelector("form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api.post("/referrals/use", { code: event.target.code.value.trim() });
      showToast("Saved. Thank you.");
      render(outlet, { signal });
    } catch (error) {
      showToast(error?.message || "That didn't work. Try again.");
    }
  });
}
