// The link in every optional email: /unsubscribe/?e=<address, base64url>&t=<token>.
// Nothing happens until the button is pressed, so link scanners that open every URL in an
// email can't unsubscribe anyone. (Mail apps' own one-click unsubscribe goes straight to the API.)

const params = new URLSearchParams(location.search);
const e = params.get("e") || "";
const t = params.get("t") || "";
const $ = (sel) => document.querySelector(sel);
const msg = $(".wl-msg");
const go = $("[data-go]");

function decode(value) {
  try {
    return atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return "";
  }
}

const email = decode(e);
if (email.includes("@")) $("[data-who]").textContent = ` to ${email}`;

if (!e || !t) {
  go.hidden = true;
  msg.textContent = "This link is missing a part. Open it again from the email, or reply to the email and we'll take you off.";
  msg.hidden = false;
}

go.addEventListener("click", async () => {
  go.disabled = true;
  go.textContent = "Unsubscribing…";
  msg.hidden = true;
  try {
    const res = await fetch(`/api/email/unsubscribe?e=${encodeURIComponent(e)}&t=${encodeURIComponent(t)}`, {
      method: "POST",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.error?.message || "That didn't work. Try again, or reply to the email and we'll take you off.");
    }
    $("[data-title]").textContent = "You're unsubscribed.";
    $("[data-text]").textContent =
      "You won't get waitlist news, invites, product news or tips from SyncHela any more. Changed your mind? Join the waitlist again, or turn emails back on in Account.";
    go.hidden = true;
    $("[data-home]").textContent = "Back to SyncHela";
  } catch (err) {
    msg.textContent =
      err instanceof TypeError ? "Can't reach SyncHela right now. Check your connection and try again." : err.message;
    msg.hidden = false;
    go.disabled = false;
    go.textContent = "Unsubscribe";
  }
});
