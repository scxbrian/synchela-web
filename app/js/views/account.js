import { getState, setState } from "../state.js";
import { api } from "../api/client.js";
import { handleSignOut } from "../main.js";
import { showToast } from "../components/toast.js";
import { planState, planSummaryLine, pricesLine } from "../lib/plan.js";
import { sendEmailCode, verifyEmail } from "../api/auth.js";
import { RESEND_SECONDS, cleanCode, startResendCountdown } from "../components/email-code.js";
import { icon } from "../components/icon.js";
import { openLegalSheet } from "../components/legal-sheet.js";
import { scxTag } from "../components/scx-tag.js";
import { openWhatsNew } from "../components/whats-new.js";
import { monthName, pulseMonth } from "./wrapped.js";
import { openArrangeSheet, tried } from "../lib/home-layout.js";
import { exportLedger, openResetDataSheet, reconciliationCard, wireReconcile } from "./settings.js";
import { joinTokens, likelyNames, maskSms, smsTokens } from "../lib/formats.js";

const AVATAR_PREFIX = "synchela_avatar_";

// Free-plan quotas, so nobody hits a limit by surprise. Pro shows nothing here.
function usageRows(plan) {
  if (!plan || plan.plan === "pro") return "";
  const rows = [
    ["Statement imports this month", plan.limits?.statements],
    ["Auto-categorisation rules", plan.limits?.rules],
    ["Budgeted categories", plan.limits?.budgets],
    ["Tracked bills", plan.limits?.bills],
    ["Savings goals", plan.limits?.goals],
  ];
  return rows
    .filter(([, u]) => u)
    .map(
      ([label, u]) => `
        <div class="hub-row">
          <span class="row-main">
            <span class="row-title">${esc(label)}</span>
            <span class="row-meta">${esc(u.used)} of ${esc(u.limit)} on Free</span>
          </span>
          <span class="chip" data-tone="${u.at_limit ? "neg" : "flat"}">${esc(u.used)}/${esc(u.limit)}</span>
        </div>`,
    )
    .join("");
}
const PRIVACY_KEY = "synchela_hide_balances";

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function avatarKey(user) {
  return `${AVATAR_PREFIX}${user?.id || user?.email || "default"}`;
}

function getSavedAvatar(user) {
  if (user?.avatar_url) return user.avatar_url;
  try {
    return localStorage.getItem(avatarKey(user)) || "";
  } catch {
    return "";
  }
}

function saveAvatar(user, dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(avatarKey(user), dataUrl);
    else localStorage.removeItem(avatarKey(user));
  } catch {
    /* ignore storage quota issues */
  }
  window.dispatchEvent(new CustomEvent("avatar:updated", { detail: { dataUrl } }));
}

function paintAvatar(el, user, fallbackLetter) {
  if (!el) return;
  const src = getSavedAvatar(user);
  if (src) {
    el.innerHTML = `<img src="${src}" alt="" class="avatar-img">`;
    el.classList.add("has-photo");
  } else {
    el.textContent = fallbackLetter;
    el.classList.remove("has-photo");
  }
}

function compressAvatarFile(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Please select an image file (JPG, PNG, or WebP)."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that photo."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That image format is not supported."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;

        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function getTheme() {
  return document.documentElement.dataset.theme || "light";
}

function setTheme(next) {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("synchela_theme", next);
    localStorage.setItem("ft-theme", next); // the key components/theme.js uses, so both agree
  } catch {
    /* ignore */
  }
  window.synchelaAccent?.(); // the app colour has a light and a dark shade
}

// The app colour (as on the phone, 1.0.56): null is SyncHela green.
const APP_COLOURS = [["Green", null], ["Blue", 212], ["Purple", 268], ["Pink", 330], ["Orange", 24], ["Teal", 184], ["Gold", 44]];

function savedAccent() {
  try { const v = localStorage.getItem("synchela_accent"); return v === null ? null : Number(v); } catch { return null; }
}

function openNameSheet(user, onSaved) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const current = user?.display_name || "";

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Edit Display Name</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form id="edit-name-form" class="stack form-stack--mt4">
        <label class="field">
          <span>Display name</span>
          <input class="input" type="text" name="display_name" value="${esc(current)}" maxlength="60" required placeholder="e.g. Brian Kennedy">
        </label>
        <button type="submit" class="btn btn-primary btn-block">Save Name</button>
      </form>
    </div>
  `;

  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  sheet.querySelector("#edit-name-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type='submit']");
    const displayName = e.target.display_name.value.trim();
    if (!displayName) return;

    btn.disabled = true;
    try {
      const updated = await api.patch("/auth/me", { display_name: displayName });
      setState({ user: { ...user, ...(updated || {}), display_name: displayName } });
      showToast("Name updated.");
      sheet.close();
      onSaved?.();
    } catch {
      setState({ user: { ...user, display_name: displayName } });
      showToast("Name updated.");
      sheet.close();
      onSaved?.();
    } finally {
      btn.disabled = false;
    }
  });

  sheet.showModal();
}

function openPasswordSheet() {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Change Password</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form id="change-pw-form" class="stack form-stack--mt4">
        <div id="pw-error" class="form-error" hidden></div>
        <label class="field">
          <span>Current password</span>
          <input class="input" type="password" name="current_password" autocomplete="current-password" required>
        </label>
        <label class="field">
          <span>New password</span>
          <input class="input" type="password" name="new_password" autocomplete="new-password" minlength="12" required>
          <span class="field-hint">At least 12 characters.</span>
        </label>
        <button type="submit" class="btn btn-primary btn-block">Update Password</button>
      </form>
    </div>
  `;

  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  sheet.querySelector("#change-pw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = sheet.querySelector("#pw-error");
    const btn = e.target.querySelector("button[type='submit']");
    errEl.hidden = true;
    btn.disabled = true;

    try {
      await api.post("/auth/change-password", {
        current_password: e.target.current_password.value,
        new_password: e.target.new_password.value,
      });
      showToast("Password updated.");
      sheet.close();
    } catch (err) {
      errEl.textContent = err?.message || "Could not update your password. Please try again.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  sheet.showModal();
}

// Sends a code as it opens (the person asked to verify), then takes the 6 digits.
function openVerifySheet(user, onVerified) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Verify email</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <p class="field-hint">
        Enter the 6-digit code we sent to <strong>${esc(user?.email || "your email")}</strong>. It proves the
        address is yours, so nobody else can claim your account.
      </p>
      <form id="verify-email-form" class="stack form-stack--mt4">
        <div id="verify-error" class="form-error" hidden></div>
        <p id="verify-note" class="auth-note" hidden></p>
        <label class="field">
          <span>6-digit code</span>
          <input class="input ref-input--code" type="text" name="code" inputmode="numeric"
                 autocomplete="one-time-code" maxlength="7" placeholder="6 digits" required>
        </label>
        <button type="submit" class="btn btn-primary btn-block" disabled>Sending a code…</button>
        <p class="field-hint">
          Didn't get it? <button type="button" id="verify-resend" class="ref-inline-link" disabled>Send a new code</button>
          · Check your spam folder too. Codes expire after 15 minutes.
        </p>
      </form>
    </div>
  `;

  const form = sheet.querySelector("#verify-email-form");
  const errEl = sheet.querySelector("#verify-error");
  const submit = form.querySelector("button[type='submit']");
  const resend = sheet.querySelector("#verify-resend");
  const noteEl = sheet.querySelector("#verify-note");
  const showError = (message) => {
    errEl.textContent = message;
    errEl.hidden = !message;
    if (message) noteEl.hidden = true;
  };
  const showNote = (message) => {
    noteEl.textContent = message;
    noteEl.hidden = !message;
  };

  async function send() {
    showError("");
    resend.disabled = true;
    try {
      const res = await sendEmailCode();
      if (res?.already_verified) {
        setState({ user: { ...getState().user, email_verified: true } });
        showToast("Your email is already verified.");
        sheet.close();
        onVerified?.();
        return;
      }
      startResendCountdown(resend, Date.now() + RESEND_SECONDS * 1000);
    } catch (err) {
      // A 4xx here is "a code went out under a minute ago": the earlier code still works, and
      // asking again right away would only be refused again.
      if (err?.status >= 400 && err?.status < 500) {
        showNote(err.message);
        startResendCountdown(resend, Date.now() + RESEND_SECONDS * 1000);
      } else {
        showError(err?.message || "Could not send a code. Try again in a minute.");
        resend.disabled = false;
      }
    } finally {
      submit.disabled = false;
      submit.textContent = "Verify email";
    }
  }

  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  resend.addEventListener("click", send);
  form.addEventListener("input", () => showError(""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = cleanCode(form.code.value);
    if (code.length !== 6) return showError("Enter the 6-digit code from the email.");
    submit.disabled = true;
    submit.textContent = "Checking…";
    try {
      const fresh = await verifyEmail(code);
      setState({ user: fresh });
      showToast("Email verified.");
      sheet.close();
      onVerified?.();
    } catch (err) {
      showError(err?.message || "Could not check the code. Try again.");
      submit.disabled = false;
      submit.textContent = "Verify email";
    }
  });

  sheet.showModal();
  form.code.focus();
  send();
}

// Topics match the API (POST /api/support).
const SUPPORT_TOPICS = [
  ["question", "A question"],
  ["bug", "Something isn't working"],
  ["sms", "SMS or statement import"],
  ["account", "Account and sign-in"],
  ["billing", "Plans and payment"],
  ["idea", "An idea or feedback"],
];

// "Chrome on Android", "Safari on iPhone"… enough to reproduce a problem, nothing identifying.
function deviceSummary() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows"
    : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "unknown OS";
  return `${browser} on ${os}, ${window.innerWidth}×${window.innerHeight}`;
}

// "Help add your bank": paste a message from a sender SyncHela can't read; it is masked here,
// shown word by word (tap to hide), and only what is shown is sent (POST /formats).
function openShareFormatSheet() {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  let tokens = [];
  let hidden = new Set();

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Help add your bank</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <p class="field-hint">SyncHela reads M-PESA, Ziidi, Etica, Co-op Bank and Equity so far. Paste a message from
        another bank, SACCO, lender or MMF and we'll add it. On Android, the app finds these for you
        (You &rsaquo; Help add your bank).</p>
      <form id="share-format-form" class="stack form-stack--mt4">
        <div id="share-format-error" class="form-error" hidden></div>
        <label class="field">
          <span>Who sent it</span>
          <input class="input" name="sender" maxlength="40" required placeholder="e.g. KCB, Stima Sacco, Sanlam">
        </label>
        <label class="field">
          <span>The message</span>
          <textarea class="input" name="body" rows="4" maxlength="1200" required
            placeholder="Paste the whole message"></textarea>
        </label>
        <div class="field" id="share-format-preview-wrap" hidden>
          <span>What we'll receive</span>
          <p class="share-format-preview" id="share-format-preview"></p>
          <span class="field-hint">Numbers are already hidden (#). Tap any word, like a name, to hide it too.</span>
        </div>
        <button type="submit" class="btn btn-primary btn-block">Send to SyncHela</button>
      </form>
    </div>
  `;

  const form = sheet.querySelector("#share-format-form");
  const errEl = sheet.querySelector("#share-format-error");
  const wrap = sheet.querySelector("#share-format-preview-wrap");
  const preview = sheet.querySelector("#share-format-preview");
  const paint = () => {
    wrap.hidden = tokens.length === 0;
    preview.innerHTML = tokens
      .map((t, i) => `<button type="button" class="share-word${hidden.has(i) ? " is-hidden" : ""}" data-word="${i}"
        aria-pressed="${hidden.has(i)}">${esc(hidden.has(i) ? "[hidden]" : t)}</button>`)
      .join(" ");
  };
  sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => sheet.close()));
  form.body.addEventListener("input", () => {
    errEl.hidden = true;
    tokens = smsTokens(maskSms(form.body.value.trim()));
    hidden = likelyNames(tokens);
    paint();
  });
  preview.addEventListener("click", (e) => {
    const word = e.target.closest("[data-word]");
    if (!word) return;
    const i = Number(word.dataset.word);
    if (hidden.has(i)) hidden.delete(i); else hidden.add(i);
    paint();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const sender = form.sender.value.trim();
    if (!sender || tokens.length === 0) {
      errEl.textContent = "Add who sent it and paste the message.";
      errEl.hidden = false;
      return;
    }
    const btn = form.querySelector("button[type='submit']");
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      await api.post("/formats", { samples: [{ sender, body: joinTokens(tokens, hidden) }] });
      sheet.querySelector(".sheet-body").innerHTML = `
        <div class="sheet-head">
          <h2 class="sheet-title">Thank you</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <p class="field-hint">We'll use it to add ${esc(sender)}. A few different messages from them
          (money in, money out, a balance) help most.</p>
        <button type="button" class="btn btn-primary btn-block" data-another>Share another</button>`;
      sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => sheet.close()));
      sheet.querySelector("[data-another]")?.addEventListener("click", openShareFormatSheet);
    } catch (err) {
      errEl.textContent = err?.status === 429
        ? "That's a lot for one hour. Try again a little later."
        : err?.message || "It didn't send. Try again.";
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Send to SyncHela";
    }
  });

  if (!sheet.open) sheet.showModal();
}

function openSupportSheet(user) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;
  const hiddenEmail = (user?.email || "").endsWith("@oauth.synchela.local");

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title">Contact support</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <p class="field-hint">Quick answers on the <a href="/help/" target="_blank" rel="noopener">help page</a>.
        A real person reads every message, usually within a day.
        ${hiddenEmail ? "" : `We'll reply to <strong>${esc(user?.email || "")}</strong>.`}</p>
      <form id="support-form" class="stack form-stack--mt4">
        <div id="support-error" class="form-error" hidden></div>
        <label class="field">
          <span>What's it about?</span>
          <select class="input" name="topic">
            ${SUPPORT_TOPICS.map(([v, label]) => `<option value="${v}">${label}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>Your message</span>
          <textarea class="input" name="message" rows="6" maxlength="4000" required
            placeholder="What happened, and what did you expect? Please don't include PINs or passwords."></textarea>
        </label>
        ${hiddenEmail ? `
        <label class="field">
          <span>Email to reply to</span>
          <input class="input" type="email" name="reply_email" autocomplete="email" required>
          <span class="field-hint">Your account uses a hidden Apple address, so tell us where to answer.</span>
        </label>` : ""}
        <p class="field-hint">We'll see your app version, device and plan, never your transactions or balances.</p>
        <button type="submit" class="btn btn-primary btn-block">Send message</button>
      </form>
    </div>
  `;

  const form = sheet.querySelector("#support-form");
  const errEl = sheet.querySelector("#support-error");
  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  form.addEventListener("input", () => { errEl.hidden = true; });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const message = form.message.value.trim();
    if (message.length < 10) {
      errEl.textContent = "Tell us a little more, so we can help.";
      errEl.hidden = false;
      return;
    }
    const btn = form.querySelector("button[type='submit']");
    btn.disabled = true;
    btn.textContent = "Sending…";
    try {
      const res = await api.post("/support", {
        topic: form.topic.value,
        message,
        client: "web",
        device: deviceSummary(),
        ...(hiddenEmail ? { reply_email: form.reply_email.value.trim() } : {}),
      });
      sheet.querySelector(".sheet-body").innerHTML = `
        <div class="sheet-head">
          <h2 class="sheet-title">Message sent</h2>
          <button type="button" class="sheet-close" data-close>Close</button>
        </div>
        <p class="field-hint">Thanks. We'll reply to <strong>${esc(res?.reply_to || "")}</strong>, usually within a day.
          Check spam if you don't see it.</p>
        <button type="button" class="btn btn-primary btn-block" data-close>Done</button>`;
      sheet.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => sheet.close()));
    } catch (err) {
      errEl.textContent = err?.status === 429
        ? "That's a lot of messages in an hour. Wait a bit, or email support@scxlabs.co.ke."
        : err?.message || "Your message didn't send. Try again.";
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = "Send message";
    }
  });

  sheet.showModal();
  form.message.focus();
}

function openDeleteAccountSheet(user) {
  const sheet = document.getElementById("sheet");
  if (!sheet) return;

  sheet.innerHTML = `
    <div class="sheet-body">
      <div class="sheet-head">
        <h2 class="sheet-title sheet-title--danger">Delete Account</h2>
        <button type="button" class="sheet-close" data-close>Close</button>
      </div>
      <form id="delete-account-form" class="stack form-stack--mt4">
        <div id="del-acc-error" class="form-error" hidden></div>
        <p class="row-meta row-meta--loose">
          This permanently deletes your SyncHela profile, connected wallets, transactions, budgets, and uploaded statements. This action cannot be undone.
        </p>
        <label class="field">
          <span>Type <strong>DELETE</strong> to confirm</span>
          <input class="input" type="text" name="confirm_text" autocomplete="off" placeholder="DELETE" required>
        </label>
        ${user?.has_password === false ? `
        <label class="field">
          <span>Type your email address</span>
          <input class="input" type="email" name="confirm_email" autocomplete="off" placeholder="${user?.email || "you@example.com"}" required>
        </label>` : `
        <label class="field">
          <span>Current password</span>
          <input class="input" type="password" name="password" autocomplete="current-password" required>
        </label>`}
        <button type="submit" class="btn btn-block btn--danger-solid">
          Permanently Delete Account
        </button>
      </form>
    </div>
  `;

  sheet.querySelector("[data-close]")?.addEventListener("click", () => sheet.close());
  sheet.querySelector("#delete-account-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errEl = sheet.querySelector("#del-acc-error");
    const btn = e.target.querySelector("button[type='submit']");
    const typed = e.target.confirm_text.value.trim();
    // Password accounts confirm with the password; Google-only accounts type their email.
    const confirmation = e.target.password
      ? { password: e.target.password.value }
      : { confirm_email: e.target.confirm_email?.value.trim() || "" };

    errEl.hidden = true;
    if (typed !== "DELETE") {
      errEl.textContent = "Please type DELETE in all caps to confirm.";
      errEl.hidden = false;
      return;
    }

    btn.disabled = true;
    try {
      // POST, not DELETE: api.delete() sends no body, and the server needs the confirmation.
      await api.post("/auth/delete-account", confirmation);
      saveAvatar(user, "");
      sheet.close();
      setState({ user: null });
      showToast("Your account has been deleted.");
    } catch (err) {
      errEl.textContent = err?.message || "Could not delete your account right now. Please try again.";
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  sheet.showModal();
}

export async function renderAccount(target) {
  const root = target?.nodeType ? target : target?.root || document.getElementById("view");
  if (!root) return;

  const user = getState().user || {};
  const fullName = (user.display_name || user.email || "Account").trim();
  const initial = (fullName[0] || "S").toUpperCase();
  const hasPhoto = Boolean(getSavedAvatar(user));
  const isDark = getTheme() === "dark";

  let hideBalances = false;
  try {
    hideBalances = localStorage.getItem(PRIVACY_KEY) === "1";
  } catch {
    hideBalances = false;
  }

  root.innerHTML = `
    <div class="stack">
      <div id="reconcile-slot"></div>
      <section class="card hub-profile">
        <div class="hub-profile-head">
          <div class="hub-avatar-wrap">
            <div id="hub-avatar" class="hub-avatar" aria-hidden="true">${esc(initial)}</div>
            <label class="hub-avatar-edit" title="Upload profile photo" aria-label="Upload profile photo">
              <svg class="icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
              <input id="avatar-file-input" type="file" accept="image/*" hidden>
            </label>
          </div>

          <div class="row-main">
            <div class="hub-name" id="hub-display-name">${esc(fullName)}</div>
            <div class="row-meta">${esc(user.email || "Signed in")}</div>
            ${user.member_number ? `<div class="member-badge" data-first="${user.first_members ? "true" : "false"}">Member #${Number(user.member_number)}${user.first_members ? " · ★ First 20" : ""}</div>` : ""}
            ${user.email_verified === false ? `<div class="row-meta hub-unverified">Email not verified</div>` : ""}
          </div>

          <button type="button" id="edit-name-btn" class="btn btn-soft btn--compact-sm">
            Edit
          </button>
        </div>

        <div class="hub-avatar-actions">
          ${user.email_verified === false ? `<button type="button" id="verify-email-btn" class="hub-pill-action">Verify email</button>` : ""}
          <label for="avatar-file-input" class="hub-pill-action">Change photo</label>
          <button type="button" id="remove-avatar-btn" class="hub-pill-action hub-pill-action--danger" ${hasPhoto ? "" : "hidden"}>
            Remove photo
          </button>
        </div>
      </section>

      <div class="stack stack--gap2">
        <span class="eyebrow eyebrow--pad-x4">Plan & Billing</span>
        <section class="card hub-menu">
          <button type="button" class="hub-row hub-row--btn" data-open-plan>
            <span class="tile"><span class="pro-badge pro-badge--sm">${planState()?.plan === "pro" ? "PRO" : "FREE"}</span></span>
            <span class="row-main">
              <span class="row-title">${esc(planSummaryLine(planState()) || "Your plan")}</span>
              <span class="row-meta">${
                planState()?.gift
                  ? "A gift from SyncHela. Nothing to pay"
                  : planState()?.status === "active"
                  ? "Thank you for supporting SyncHela"
                  : esc(pricesLine(planState()) || "See plans")
              }</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
          <a href="#billing" class="hub-row">
            <span class="tile">${icon("wallet")}</span>
            <span class="row-main">
              <span class="row-title">Billing and receipts</span>
              <span class="row-meta">Your plan, when it ends, and every payment</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          ${usageRows(planState())}
        </section>
      </div>

      <div class="stack stack--gap2">
        <span id="you-settings" class="eyebrow eyebrow--pad-x4">Money Setup</span>
        <section class="card hub-menu">
          <a href="#wallets" class="hub-row">
            <span class="tile">${icon("wallet")}</span>
            <span class="row-main">
              <span class="row-title">Accounts</span>
              <span class="row-meta">Choose which wallets are tracked, or add one</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <a href="#sources" class="hub-row">
            <span class="tile">${icon("receipt")}</span>
            <span class="row-main">
              <span class="row-title">Account records</span>
              <span class="row-meta">Statements and messages behind each account, and balance checks</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <a href="#phones" class="hub-row">
            <span class="tile">${icon("phone")}</span>
            <span class="row-main">
              <span class="row-title">Phones and numbers</span>
              <span class="row-meta">Phones that read messages into this account; stop one</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <a href="#import" class="hub-row">
            <span class="tile">${icon("plus")}</span>
            <span class="row-main">
              <span class="row-title">Import Data</span>
              <span class="row-meta">M-Pesa or bank PDF statements, and receipts</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <button type="button" id="share-formats-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("message")}</span>
            <span class="row-main">
              <span class="row-title">Help add your bank</span>
              <span class="row-meta">Share a masked message from a bank, SACCO or MMF we can't read yet</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
          <a href="#onboarding" class="hub-row">
            <span class="tile">${icon("settings")}</span>
            <span class="row-main">
              <span class="row-title">SMS Token &amp; Forwarder</span>
              <span class="row-meta">Set up automatic M-Pesa and bank SMS capture</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <button type="button" id="export-ledger-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("list")}</span>
            <span class="row-main">
              <span class="row-title" id="export-ledger-title">Export ledger backup</span>
              <span class="row-meta">Download your accounts and transactions (JSON)</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
        </section>
      </div>

      <div class="stack stack--gap2">
        <span class="eyebrow eyebrow--pad-x4">Account & Preferences</span>
        <section class="card hub-menu">
          <div class="hub-row">
            <span class="tile"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#wallet"></use></svg></span>
            <span class="row-main">
              <span class="row-title">Primary Currency</span>
              <span class="row-meta">Kenyan Shilling (KES)</span>
            </span>
            <span class="chip" data-tone="flat">KES</span>
          </div>

          <label class="hub-row hub-row--pointer">
            <span class="tile">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2"/>
                <path d="m22 7-10 6L2 7"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Product News by Email</span>
              <span class="row-meta">New features and tips, now and then</span>
            </span>
            <input id="toggle-marketing" type="checkbox" class="hub-switch" ${user.marketing_opt_in ? "checked" : ""}>
          </label>

          <label class="hub-row hub-row--pointer">
            <span class="tile">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                <line x1="1" y1="1" x2="23" y2="23"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Hide Balances on Home</span>
              <span class="row-meta">Mask net worth and wallet totals in public</span>
            </span>
            <input id="toggle-privacy" type="checkbox" class="hub-switch" ${hideBalances ? "checked" : ""}>
          </label>

          <button type="button" id="arrange-home-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("home")}</span>
            <span class="row-main">
              <span class="row-title">Arrange Home</span>
              <span class="row-meta">Move sections up or down, or hide the ones you don't use</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>

          <label class="hub-row hub-row--pointer">
            <span class="tile"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#settings"></use></svg></span>
            <span class="row-main">
              <span class="row-title">Dark Appearance</span>
              <span class="row-meta">Switch between light and dark mode</span>
            </span>
            <input id="toggle-theme" type="checkbox" class="hub-switch" ${isDark ? "checked" : ""}>
          </label>

          <div class="hub-row">
            <span class="tile"><svg class="icon" aria-hidden="true"><use href="assets/icons.svg#settings"></use></svg></span>
            <span class="row-main">
              <span class="row-title">App colour</span>
              <span class="app-colours" role="radiogroup" aria-label="App colour">${APP_COLOURS.map(([label, hue]) => html`
                <button type="button" class="app-colour" role="radio" aria-checked="${savedAccent() === hue}" aria-label="${label}" title="${label}" data-hue="${hue === null ? "" : hue}"></button>`)}</span>
            </span>
          </div>
        </section>
      </div>

      <div class="stack stack--gap2">
        <span class="eyebrow eyebrow--pad-x4">Help</span>
        <section class="card hub-menu">
          <button type="button" id="support-btn" class="hub-row hub-row--btn">
            <span class="tile">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Contact Support</span>
              <span class="row-meta">Questions, problems or ideas. A real person replies</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
          <a href="#pulse" class="hub-row">
            <span class="tile">${icon("bolt")}</span>
            <span class="row-main">
              <span class="row-title">Hela Pulse · ${monthName(pulseMonth()[1])}</span>
              <span class="row-meta">Your month in money, slide by slide</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <a href="#rewind" class="hub-row">
            <span class="tile">${icon("gift")}</span>
            <span class="row-main">
              <span class="row-title">Hela Rewind ${new Date().getFullYear()}</span>
              <span class="row-meta">Your year in money, slide by slide</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </a>
          <button type="button" id="whats-new-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("gift")}</span>
            <span class="row-main">
              <span class="row-title">What's new</span>
              <span class="row-meta">Every update: new things, improvements and fixes</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
          <button type="button" id="privacy-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("user")}</span>
            <span class="row-main">
              <span class="row-title">Privacy Policy</span>
              <span class="row-meta">Zero-retention SMS guarantee &amp; Kenya DPA rights</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
          <button type="button" id="terms-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("list")}</span>
            <span class="row-main">
              <span class="row-title">Terms of Service</span>
              <span class="row-meta">Usage terms, disclaimers, and governing law</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>
        </section>
      </div>

      <div class="stack stack--gap2">
        <span class="eyebrow eyebrow--pad-x4">Security & Account</span>
        <section class="card hub-menu">
          <button type="button" id="change-password-btn" class="hub-row hub-row--btn">
            <span class="tile">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Change Password</span>
              <span class="row-meta">Update your SyncHela login password</span>
            </span>
            <span class="row-action" aria-hidden="true">›</span>
          </button>

          <div class="hub-row">
            <span class="tile">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Auto-Lock Timeout</span>
              <span class="row-meta">Automatically signs out after 15 mins idle</span>
            </span>
            <span class="chip" data-tone="pos">Active</span>
          </div>

          <button type="button" id="hub-signout-btn" class="hub-row hub-row--btn">
            <span class="tile">
              <svg class="icon" aria-hidden="true"><use href="assets/icons.svg#logout"></use></svg>
            </span>
            <span class="row-main">
              <span class="row-title">Sign Out</span>
              <span class="row-meta">End your current session on this device</span>
            </span>
          </button>

          <button type="button" id="ledger-reset-btn" class="hub-row hub-row--btn">
            <span class="tile">${icon("settings")}</span>
            <span class="row-main">
              <span class="row-title row-title--danger">Reset Financial Data</span>
              <span class="row-meta">Delete all transactions &amp; uploads without deleting your account</span>
            </span>
          </button>

          <button type="button" id="delete-account-btn" class="hub-row hub-row--btn hub-row--inset hub-row--danger">
            <span class="tile tile--danger">
              <svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                <line x1="10" y1="11" x2="10" y2="17"/>
                <line x1="14" y1="11" x2="14" y2="17"/>
              </svg>
            </span>
            <span class="row-main">
              <span class="row-title">Delete Account</span>
              <span class="row-meta">Permanently erase your profile and financial data</span>
            </span>
            <span class="row-action row-action--danger" aria-hidden="true">›</span>
          </button>
        </section>
      </div>
      ${scxTag("SyncHela by SCX Labs · Made in Kenya")}
    </div>
  `;

  // The top bar's gear opens #settings: the same page, scrolled to Money Setup and App.
  if (location.hash.replace(/^#/, "").split("?")[0] === "settings") {
    requestAnimationFrame(() => root.querySelector("#you-settings")?.scrollIntoView({ block: "start" }));
  }

  const avatarBox = root.querySelector("#hub-avatar");
  const removeBtn = root.querySelector("#remove-avatar-btn");
  paintAvatar(avatarBox, user, initial);

  root.querySelector("#avatar-file-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressAvatarFile(file, 256);
      saveAvatar(user, dataUrl);
      paintAvatar(avatarBox, user, initial);
      if (removeBtn) removeBtn.hidden = false;
      showToast("Profile picture updated.");
      api.patch("/auth/me", { avatar_url: dataUrl }).catch(() => {});
    } catch (err) {
      showToast(err.message || "Could not upload photo.");
    }
    e.target.value = "";
  });

  removeBtn?.addEventListener("click", () => {
    saveAvatar(user, "");
    paintAvatar(avatarBox, user, initial);
    removeBtn.hidden = true;
    showToast("Profile picture removed.");
    api.patch("/auth/me", { avatar_url: null }).catch(() => {});
  });

  root.querySelector("#support-btn")?.addEventListener("click", () => openSupportSheet(getState().user));
  root.querySelector("#share-formats-btn")?.addEventListener("click", openShareFormatSheet);

  root.querySelector("#verify-email-btn")?.addEventListener("click", () => {
    openVerifySheet(getState().user, () => renderAccount(root));
  });

  root.querySelector("#edit-name-btn")?.addEventListener("click", () => {
    openNameSheet(getState().user, () => renderAccount(root));
  });

  root.querySelector("#toggle-marketing")?.addEventListener("change", async (e) => {
    const box = e.target;
    const want = box.checked;
    box.disabled = true;
    try {
      const { user: fresh } = await api.patch("/auth/me", { marketing_opt_in: want });
      setState({ user: fresh });
      showToast(want ? "You'll get product news by email." : "No more product news emails.");
    } catch (err) {
      box.checked = !want;
      showToast(err?.message || "Couldn't save that. Try again.");
    } finally {
      box.disabled = false;
    }
  });

  root.querySelector("#toggle-privacy")?.addEventListener("change", (e) => {
    try {
      localStorage.setItem(PRIVACY_KEY, e.target.checked ? "1" : "0");
    } catch {
      /* ignore */
    }
    document.body.classList.toggle("hide-balances", e.target.checked);
    showToast(e.target.checked ? "Balances hidden." : "Balances visible.");
  });

  root.querySelector("#toggle-theme")?.addEventListener("change", (e) => {
    setTheme(e.target.checked ? "dark" : "light");
  });

  root.querySelectorAll(".app-colour").forEach((b) => {
    const hue = b.dataset.hue === "" ? null : Number(b.dataset.hue);
    b.style.setProperty("--swatch", hue === null ? "#139f72" : `hsl(${hue} 72% 40%)`);
    b.addEventListener("click", () => {
      window.synchelaAccent?.(hue);
      root.querySelectorAll(".app-colour").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    });
  });

  root.querySelector("#change-password-btn")?.addEventListener("click", openPasswordSheet);
  root.querySelector("#whats-new-btn")?.addEventListener("click", () => openWhatsNew());
  root.querySelector("#arrange-home-btn")?.addEventListener("click", () => {
    const uid = getState().user?.id;
    tried(uid, "arrange");
    openArrangeSheet(uid, () => showToast("Home is arranged."));
  });
  root.querySelector("#privacy-btn")?.addEventListener("click", () => openLegalSheet("privacy"));
  root.querySelector("#terms-btn")?.addEventListener("click", () => openLegalSheet("terms"));
  const exportBtn = root.querySelector("#export-ledger-btn");
  exportBtn?.addEventListener("click", () => exportLedger(exportBtn, root.querySelector("#export-ledger-title")));
  root.querySelector("#ledger-reset-btn")?.addEventListener("click", () => {
    openResetDataSheet({
      onConfirm: async ({ keepStructure }) => {
        await api.post("/ledger/reset", { keep_structure: keepStructure });
        window.dispatchEvent(new Event("reconcile:updated"));
        showToast("Financial data cleared. Ready for fresh uploads.");
        location.hash = "#import";
      },
    });
  });
  // Balance mismatches (what Settings used to show first): after the screen draws, so a slow
  // read never holds it up.
  api.get("/reconcile").then((data) => {
    const slot = root.querySelector("#reconcile-slot");
    if (!slot || !root.isConnected) return;
    slot.innerHTML = String(reconciliationCard(data));
    wireReconcile(slot, () => renderAccount(root));
    window.dispatchEvent(new Event("reconcile:updated"));
  }).catch(() => {});
  root.querySelector("#hub-signout-btn")?.addEventListener("click", handleSignOut);
  root.querySelector("#delete-account-btn")?.addEventListener("click", () => {
    openDeleteAccountSheet(getState().user);
  });
}

export const render = renderAccount;