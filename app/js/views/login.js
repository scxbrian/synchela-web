import { rememberReferral } from "../lib/referral.js";
import { html, setHTML } from "../lib/dom.js";
import {
  requestPasswordReset,
  resetPassword,
  sendEmailCode,
  signIn,
  signUp,
  signupMode,
  verifyEmail,
} from "../api/auth.js";
import { setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { openLegalSheet } from "../components/legal-sheet.js";
import { RESEND_SECONDS, cleanCode, codeField, isEmail, startResendCountdown } from "../components/email-code.js";
import { scxTag } from "../components/scx-tag.js";
import { renderIntro } from "./onboarding.js";

const MIN_PASSWORD = 12;
const INVITE_KEY = "synchela_invite";

export function failureMessage(err) {
  if (err?.code === "network") return "Can't reach the server. Check your connection and try again.";
  if (err?.code === "timeout") return "The server took too long to respond. Try again.";
  if (err?.code === "not_configured") return "No backend is configured for this site.";
  return err?.message || "Something went wrong. Try again.";
}

function appName() {
  return window.FINANCE_CONFIG?.appName || "SyncHela";
}

// Reads #login?oauth_error=… and #login?invite=…, then removes them from the address bar
// (an invite token shouldn't linger in history or be shared by copying the URL).
function readHashParams() {
  const hash = window.location.hash || "";
  const qIndex = hash.indexOf("?");
  if (qIndex === -1) return {};
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash.slice(0, qIndex)}`);
  rememberReferral(params.get("ref"));
  const err = params.get("oauth_error");
  return {
    oauthError: err ? decodeURIComponent(err).replace(/\+/g, " ") : null,
    invite: params.get("invite") || null,
  };
}

function savedInvite() {
  try {
    return sessionStorage.getItem(INVITE_KEY);
  } catch {
    return null;
  }
}

function rememberInvite(token) {
  try {
    if (token) sessionStorage.setItem(INVITE_KEY, token);
    else sessionStorage.removeItem(INVITE_KEY);
  } catch {
    /* private mode: the invite still works for this page load */
  }
}

function triggerOAuth(provider) {
  const rawBase = (window.FINANCE_CONFIG?.apiBase || "").trim().replace(/\/+$/, "");
  if (!rawBase) {
    return `${provider[0].toUpperCase()}${provider.slice(1)} sign-in endpoint isn't configured yet.`;
  }
  const apiPrefix = rawBase === "same-origin" ? `${window.location.origin}/api` : rawBase;
  window.location.assign(`${apiPrefix}/auth/oauth/${provider}/start`);
  return null;
}

export function render(outlet) {
  const brand = appName();
  let stage = "landing"; // "landing" | "intro" | "auth" | "forgot" | "reset" | "verify"
  let authMode = "signup"; // "signup" | "signin"
  let errorMessage = "";
  let resetEmail = ""; // the address a reset code went to
  let resendAt = 0; // when a new code may be asked for (Date.now() ms)
  let pendingUser = null; // signed up but not verified yet; entered on "Verify" or "Do it later"
  const hashParams = readHashParams();
  let invite = hashParams.invite || savedInvite(); // token from an invite link, kept for this tab
  if (hashParams.invite) rememberInvite(hashParams.invite);
  let mode = null; // "invite" | "open" once known; sign-up shows how to get in while invite-only
  if (invite) stage = "intro"; // an invite link goes straight to getting set up

  function errorBlock() {
    return html`<p id="auth-error" class="form-error" role="alert" ${errorMessage ? "" : "hidden"}>${errorMessage}</p>`;
  }

  function showError(message) {
    errorMessage = message;
    const el = outlet.querySelector("#auth-error");
    if (el) {
      el.textContent = message;
      el.hidden = !message;
    }
  }

  function drawForgot() {
    setHTML(
      outlet,
      html`
        <div class="welcome-screen">
          <div class="welcome-card auth-screen-card">
            <div class="auth-topbar">
              <button type="button" id="auth-back-btn" class="icon-back-btn" aria-label="Back">←</button>
            </div>
            <div class="auth-hero">
              <h1 class="auth-heading">Reset password</h1>
              <p class="auth-legal">Enter your account's email and we'll send a code to set a new password.</p>
            </div>
            ${errorBlock()}
            <form id="forgot-form" class="auth-ref-form" novalidate>
              <label class="ref-field">
                <span>Email</span>
                <input
                  class="ref-input"
                  name="email"
                  type="email"
                  autocomplete="username"
                  inputmode="email"
                  autocapitalize="none"
                  spellcheck="false"
                  placeholder="you@example.com"
                  value="${resetEmail}"
                  required
                />
              </label>
              <button type="submit" id="forgot-submit" class="ref-primary-btn">Send code</button>
            </form>
          </div>
        </div>
      `,
    );

    outlet.querySelector("#auth-back-btn")?.addEventListener("click", () => {
      errorMessage = "";
      stage = "auth";
      authMode = "signin";
      draw();
    });

    const form = outlet.querySelector("#forgot-form");
    form.addEventListener("input", () => showError(""));
    form.elements.email.focus();
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      if (!isEmail(email)) {
        showError("Enter the email address you signed up with.");
        return;
      }
      const btn = outlet.querySelector("#forgot-submit");
      btn.disabled = true;
      btn.textContent = "Sending…";
      try {
        await requestPasswordReset(email);
        resetEmail = email;
        resendAt = Date.now() + RESEND_SECONDS * 1000;
        errorMessage = "";
        stage = "reset";
        draw();
        showToast(`If ${email} has an account, a code is on its way.`);
      } catch (err) {
        showError(failureMessage(err));
        btn.disabled = false;
        btn.textContent = "Send code";
      }
    });
  }

  function drawReset() {
    setHTML(
      outlet,
      html`
        <div class="welcome-screen">
          <div class="welcome-card auth-screen-card">
            <div class="auth-topbar">
              <button type="button" id="auth-back-btn" class="icon-back-btn" aria-label="Back">←</button>
            </div>
            <div class="auth-hero">
              <h1 class="auth-heading">Check your email</h1>
              <p class="auth-legal">
                If <strong>${resetEmail}</strong> has a ${brand} account, we sent it a 6-digit code. Enter it with
                your new password. You'll be signed out everywhere else.
              </p>
            </div>
            ${errorBlock()}
            <form id="reset-form" class="auth-ref-form" novalidate>
              ${codeField()}
              <label class="ref-field">
                <span>New password</span>
                <input
                  class="ref-input"
                  name="new_password"
                  type="password"
                  autocomplete="new-password"
                  placeholder="At least ${MIN_PASSWORD} characters"
                  required
                />
              </label>
              <label class="ref-field">
                <span>Confirm new password</span>
                <input
                  class="ref-input"
                  name="confirm_password"
                  type="password"
                  autocomplete="new-password"
                  placeholder="Type it again"
                  required
                />
                <span id="pw-match" class="field-hint" aria-live="polite"></span>
              </label>
              <button type="submit" id="reset-submit" class="ref-primary-btn">Set new password</button>
            </form>
            <p class="ref-privacy-note">
              No email?
              <button type="button" id="resend-btn" class="ref-inline-link">Send a new code</button>
              · Check spam too. Codes expire after 15 minutes.
            </p>
          </div>
        </div>
      `,
    );

    const form = outlet.querySelector("#reset-form");
    form.addEventListener("input", () => showError(""));
    const matchHint = outlet.querySelector("#pw-match");
    const resendBtn = outlet.querySelector("#resend-btn");
    startResendCountdown(resendBtn, resendAt);
    form.elements.code.focus();

    outlet.querySelector("#auth-back-btn")?.addEventListener("click", () => {
      errorMessage = "";
      stage = "forgot";
      draw();
    });

    const updateMatch = () => {
      const a = form.elements.new_password.value;
      const b = form.elements.confirm_password.value;
      matchHint.textContent = b ? (a === b ? "Passwords match" : "Passwords don't match yet") : "";
    };
    form.elements.new_password.addEventListener("input", updateMatch);
    form.elements.confirm_password.addEventListener("input", updateMatch);

    resendBtn.addEventListener("click", async () => {
      resendBtn.disabled = true;
      try {
        await requestPasswordReset(resetEmail);
        resendAt = Date.now() + RESEND_SECONDS * 1000;
        startResendCountdown(resendBtn, resendAt);
        showToast(`If ${resetEmail} has an account, a new code is on its way.`);
      } catch (err) {
        resendBtn.disabled = false;
        showError(failureMessage(err));
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = cleanCode(form.elements.code.value);
      const password = form.elements.new_password.value;
      if (code.length !== 6) return showError("Enter the 6-digit code from the email.");
      if (password.length < MIN_PASSWORD) return showError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      if (password !== form.elements.confirm_password.value) return showError("The two passwords don't match.");

      const btn = outlet.querySelector("#reset-submit");
      btn.disabled = true;
      btn.textContent = "Changing password…";
      try {
        await resetPassword(resetEmail, code, password);
      } catch (err) {
        showError(failureMessage(err));
        btn.disabled = false;
        btn.textContent = "Set new password";
        return;
      }
      // The reset signed this person out everywhere; sign them back in here with the new one.
      try {
        const user = await signIn(resetEmail, password);
        showToast("Password changed. You're signed in.");
        setState({ user });
      } catch {
        errorMessage = "";
        stage = "auth";
        authMode = "signin";
        draw();
        showToast("Password changed. Log in with your new password.");
      }
    });
  }

  function drawVerify() {
    const email = pendingUser?.email || "";
    setHTML(
      outlet,
      html`
        <div class="welcome-screen">
          <div class="welcome-card auth-screen-card">
            <div class="auth-hero">
              <h1 class="auth-heading">Check your email</h1>
              <p class="auth-legal">
                Enter the 6-digit code we sent to <strong>${email}</strong>. It proves the address is yours, so
                nobody else can claim your account.
              </p>
            </div>
            ${errorBlock()}
            <form id="verify-form" class="auth-ref-form" novalidate>
              ${codeField()}
              <button type="submit" id="verify-submit" class="ref-primary-btn">Verify email</button>
            </form>
            <button type="button" id="verify-later" class="btn btn-soft btn-block entry-pill-btn">Do it later</button>
            <p class="ref-privacy-note">
              Didn't get it?
              <button type="button" id="resend-btn" class="ref-inline-link">Send a new code</button>
              · Check your spam folder too. Codes expire after 15 minutes.
            </p>
          </div>
        </div>
      `,
    );

    const form = outlet.querySelector("#verify-form");
    form.addEventListener("input", () => showError(""));
    const resendBtn = outlet.querySelector("#resend-btn");
    startResendCountdown(resendBtn, resendAt);
    form.elements.code.focus();

    outlet.querySelector("#verify-later")?.addEventListener("click", () => setState({ user: pendingUser }));

    resendBtn.addEventListener("click", async () => {
      resendBtn.disabled = true;
      try {
        const res = await sendEmailCode();
        if (res?.already_verified) {
          setState({ user: { ...pendingUser, email_verified: true } });
          return;
        }
        resendAt = Date.now() + RESEND_SECONDS * 1000;
        startResendCountdown(resendBtn, resendAt);
        showToast(`Code sent to ${email}.`);
      } catch (err) {
        resendBtn.disabled = false;
        showError(failureMessage(err));
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const code = cleanCode(form.elements.code.value);
      if (code.length !== 6) return showError("Enter the 6-digit code from the email.");
      const btn = outlet.querySelector("#verify-submit");
      btn.disabled = true;
      btn.textContent = "Checking…";
      try {
        const user = await verifyEmail(code);
        showToast("Email verified.");
        setState({ user });
      } catch (err) {
        showError(failureMessage(err));
        btn.disabled = false;
        btn.textContent = "Verify email";
      }
    });
  }

  function draw() {
    if (stage === "forgot") return drawForgot();
    if (stage === "reset") return drawReset();
    if (stage === "verify") return drawVerify();

    if (stage === "landing") {
      setHTML(
        outlet,
        html`
          <div class="welcome-screen">
            <div class="welcome-card">
              <div class="welcome-top">
                <div class="welcome-brand">
                  <img src="assets/sentisvg.svg" alt="" width="20" height="20" />
                  <span>${brand}</span>
                </div>
                <span class="welcome-tag">KES · Nairobi</span>
              </div>

              <div class="cascade-stage" aria-hidden="true">
                <div class="cascade-card cascade-card--1">
                  <div class="cascade-card-top">
                    <span>Ziidi MMF</span>
                    <span class="cascade-badge">Savings</span>
                  </div>
                  <div class="cascade-card-bottom">
                    <span>KES</span>
                    <span>MMF Yield</span>
                  </div>
                </div>

                <div class="cascade-card cascade-card--2">
                  <div class="cascade-card-top">
                    <span>Bank &amp; Cash</span>
                    <span class="cascade-badge">Liquid</span>
                  </div>
                  <div class="cascade-card-bottom">
                    <span>KES</span>
                    <span>Everyday</span>
                  </div>
                </div>

                <div class="cascade-card cascade-card--3">
                  <div class="cascade-card-top">
                    <span>M-Pesa Primary</span>
                    <span class="cascade-badge">Active</span>
                  </div>
                  <div class="cascade-card-bottom">
                    <span>KES</span>
                    <span>Double-Entry</span>
                  </div>
                </div>
              </div>

              <div class="welcome-copy">
                <h1 class="welcome-title">Your money, all in one calm place.</h1>
                <p class="welcome-subtitle">
                  Track liquid cash, MMF savings, and M-Pesa/bank activity in Kenyan shillings without noise.
                </p>
              </div>

              <div class="entry-actions">
                <button type="button" id="get-started-btn" class="btn btn-primary btn-block entry-pill-btn">
                  Get started
                </button>
                <button type="button" id="open-login-btn" class="btn btn-soft btn-block entry-pill-btn">
                  Log in
                </button>
              </div>
            </div>
          </div>
        `,
      );

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          outlet.querySelector(".cascade-stage")?.classList.add("is-entered");
        });
      });

      outlet.querySelector("#get-started-btn")?.addEventListener("click", () => {
        stage = "intro";
        draw();
      });

      outlet.querySelector("#open-login-btn")?.addEventListener("click", () => {
        authMode = "signin";
        errorMessage = "";
        stage = "auth";
        draw();
      });
      return;
    }

    if (stage === "intro") {
      // The onboarding questions come first; their answers are applied once the account exists.
      renderIntro(outlet, {
        onExit: () => {
          stage = "landing";
          draw();
        },
        onFinish: () => {
          authMode = "signup";
          errorMessage = "";
          stage = "auth";
          draw();
        },
      });
      return;
    }

    // stage === "auth"
    const isSignUp = authMode === "signup";
    setHTML(
      outlet,
      html`
        <div class="welcome-screen">
          <div class="welcome-card auth-screen-card">
            <div class="auth-topbar">
              <button type="button" id="auth-back-btn" class="icon-back-btn" aria-label="Back">
                ←
              </button>
              <button type="button" id="mode-switch-top" class="tour-skip-btn">
                ${isSignUp ? "Log in" : "Create account"}
              </button>
            </div>

            <div class="auth-hero">
              <h1 class="auth-heading">${isSignUp ? "Create account" : "Log in"}</h1>
              <p class="auth-legal">
                ${isSignUp
                  ? "Review our policies below before creating your account."
                  : html`By logging in, you agree to ${brand}'s
                      <button type="button" class="ref-inline-link" data-legal="terms">Terms of Service</button>
                      and
                      <button type="button" class="ref-inline-link" data-legal="privacy">Privacy Policy</button>.`}
              </p>
            </div>

            ${
              isSignUp && invite
                ? html`<p class="auth-invite-note auth-invite-note--ok">You’re signing up with an invite. Welcome in.</p>`
                : isSignUp && mode === "invite"
                  ? html`<p class="auth-invite-note">
                      ${brand} is invite-only for now. Sign up with the email address your invite went to.
                      No invite yet? <a href="/#waitlist">Join the waitlist</a>.
                    </p>`
                  : ""
            }

            <p id="auth-error" class="form-error" role="alert" ${errorMessage ? "" : "hidden"}>
              ${errorMessage}
            </p>

            <form id="auth-form" class="auth-ref-form" novalidate>
              ${
                isSignUp
                  ? html`
                      <label class="ref-field">
                        <span>Full name</span>
                        <input
                          class="ref-input"
                          name="display_name"
                          type="text"
                          autocomplete="name"
                          placeholder="Your name"
                          maxlength="120"
                        />
                      </label>
                    `
                  : ""
              }

              <label class="ref-field">
                <span>Email</span>
                <input
                  class="ref-input"
                  name="email"
                  type="email"
                  autocomplete="username"
                  inputmode="email"
                  autocapitalize="none"
                  spellcheck="false"
                  placeholder="Your email"
                  required
                />
              </label>

              <label class="ref-field">
                <span>Password</span>
                <div class="ref-password-wrap">
                  <input
                    class="ref-input ref-input--password"
                    name="password"
                    type="password"
                    autocomplete="${isSignUp ? "new-password" : "current-password"}"
                    placeholder="${isSignUp ? "At least 12 characters" : "Your password"}"
                    required
                  />
                  <button type="button" id="toggle-password" class="ref-eye-btn" aria-label="Show password">
                    <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                </div>
              </label>

              ${
                isSignUp
                  ? ""
                  : html`
                      <div class="ref-forgot-row">
                        <button type="button" id="forgot-link" class="ref-inline-link">Forgot password?</button>
                      </div>
                    `
              }

              ${
                isSignUp
                  ? html`
                      <label class="ref-consent-row">
                        <input type="checkbox" id="legal-consent" name="legal_consent" required />
                        <span>
                          I have read and agree to ${brand}'s
                          <button type="button" class="ref-inline-link" data-legal="terms">Terms of Service</button>
                          and
                          <button type="button" class="ref-inline-link" data-legal="privacy">Privacy Policy</button>.
                        </span>
                      </label>
                      <label class="ref-consent-row">
                        <input type="checkbox" id="marketing-consent" name="marketing_opt_in" />
                        <span>Email me product news and tips now and then (optional). Unsubscribe any time.</span>
                      </label>
                    `
                  : ""
              }

              <button
                type="submit"
                id="auth-submit"
                class="ref-primary-btn"
                ${isSignUp ? "disabled" : ""}
              >
                ${isSignUp ? "Create account" : "Continue"}
              </button>
            </form>

            <div class="ref-divider"><span>Or</span></div>

            <div class="ref-social-stack">
              <button type="button" id="oauth-google" class="ref-social-btn">
                <span class="ref-social-badge ref-social-badge--google" aria-hidden="true">G</span>
                <span>${isSignUp ? "Sign up with Google" : "Sign in with Google"}</span>
              </button>
              <button type="button" id="oauth-apple" class="ref-social-btn">
                <span class="ref-social-badge ref-social-badge--apple" aria-hidden="true"></span>
                <span>${isSignUp ? "Sign up with Apple" : "Sign in with Apple"}</span>
              </button>
            </div>

            <p class="ref-privacy-note">
              ${isSignUp ? "Already have an account? " : "New to " + brand + "? "}
              <button type="button" id="auth-switch-inline" class="ref-inline-link">
                ${isSignUp ? "Log in" : "Create an account"}
              </button>
              · We keep the transaction, not the message
              (<button type="button" class="ref-inline-link" data-legal="privacy">Privacy Policy</button>).
            </p>
            ${scxTag()}
          </div>
        </div>
      `,
    );

    const form = outlet.querySelector("#auth-form");
    const submitBtn = outlet.querySelector("#auth-submit");
    const passwordInput = form.elements.password;
    const togglePwdBtn = outlet.querySelector("#toggle-password");
    const consentBox = outlet.querySelector("#legal-consent");

    const goBack = () => {
      errorMessage = "";
      if (isSignUp) {
        stage = "intro"; // back to the last intro step
      } else {
        stage = "landing";
      }
      draw();
    };

    outlet.querySelector("#auth-back-btn")?.addEventListener("click", goBack);

    const toggleAuthMode = () => {
      authMode = authMode === "signup" ? "signin" : "signup";
      errorMessage = "";
      draw();
    };
    outlet.querySelector("#mode-switch-top")?.addEventListener("click", toggleAuthMode);
    outlet.querySelector("#auth-switch-inline")?.addEventListener("click", toggleAuthMode);

    outlet.querySelector("#forgot-link")?.addEventListener("click", () => {
      resetEmail = form.elements.email.value.trim() || resetEmail; // carry over what was typed
      errorMessage = "";
      stage = "forgot";
      draw();
    });

    outlet.querySelectorAll("[data-legal]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        openLegalSheet(btn.dataset.legal);
      });
    });

    if (consentBox && submitBtn) {
      consentBox.addEventListener("change", () => {
        submitBtn.disabled = !consentBox.checked;
      });
    }

    togglePwdBtn?.addEventListener("click", () => {
      const show = passwordInput.type === "password";
      passwordInput.type = show ? "text" : "password";
      togglePwdBtn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });

    for (const [id, provider] of [
      ["#oauth-google", "google"],
      ["#oauth-apple", "apple"],
    ]) {
      const btn = outlet.querySelector(id);
      btn?.addEventListener("click", () => {
        const labelSpan = btn.lastElementChild;
        const originalText = labelSpan?.textContent || "";
        btn.disabled = true;
        if (labelSpan) labelSpan.textContent = "Redirecting…";

        const msg = triggerOAuth(provider);
        if (msg) {
          btn.disabled = false;
          if (labelSpan) labelSpan.textContent = originalText;
          showToast(msg);
        }
      });
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = form.elements.email.value.trim();
      const password = passwordInput.value;
      const displayName = form.elements.display_name?.value.trim() || "";

      if (isSignUp && !displayName) {
        errorMessage = "Enter your name.";
        draw();
        outlet.querySelector('input[name="display_name"]')?.focus();
        return;
      }
      if (!email || !password) {
        errorMessage = "Enter your email and password.";
        draw();
        return;
      }
      if (isSignUp && password.length < 12) {
        errorMessage = "Use at least 12 characters for your password.";
        draw();
        outlet.querySelector('input[name="password"]')?.focus();
        return;
      }
      if (isSignUp && !consentBox?.checked) {
        errorMessage = "Please agree to the Terms of Service and Privacy Policy.";
        draw();
        return;
      }

      errorMessage = "";
      submitBtn.disabled = true;
      submitBtn.textContent = isSignUp ? "Creating account…" : "Signing in…";

      try {
        const user = isSignUp
          ? await signUp(email, displayName, password, {
              invite,
              marketingOptIn: Boolean(outlet.querySelector("#marketing-consent")?.checked),
            })
          : await signIn(email, password);
        if (isSignUp) {
          invite = null;
          rememberInvite(null); // used up
        }
        if (isSignUp && user?.id) {
          try {
            localStorage.setItem(`onboarding_pending:${user.id}`, "1");
          } catch {
            /* ignore storage restrictions */
          }
        }
        if (isSignUp && user && user.email_verified === false) {
          // Sign-up already emailed a code; ask for it now, with "Do it later" as the way past.
          pendingUser = user;
          resendAt = Date.now() + RESEND_SECONDS * 1000;
          errorMessage = "";
          stage = "verify";
          draw();
          return;
        }
        setState({ user });
      } catch (err) {
        // Invite-only refusal: the note above already explains how to get in; say what's new.
        const notInvited = isSignUp && err?.status === 403 && /invite-only/i.test(err?.message || "");
        if (notInvited) mode = "invite";
        errorMessage = notInvited ? `${email} hasn't been invited yet.` : failureMessage(err);
        draw();
      } finally {
        const activeBtn = outlet.querySelector("#auth-submit");
        const activeConsent = outlet.querySelector("#legal-consent");
        if (activeBtn) {
          activeBtn.disabled = isSignUp ? !activeConsent?.checked : false;
          activeBtn.textContent = isSignUp ? "Create account" : "Continue";
        }
      }
    });
  }

  if (hashParams.oauthError) {
    showToast(`Sign-in failed: ${hashParams.oauthError}`);
  }
  if (hashParams.invite) {
    showToast("You're invited! A few quick questions, then create your account.");
  }

  draw();
  signupMode().then((m) => {
    mode = m;
    // Show the invite-only note, unless the person has started typing (a redraw would clear it).
    const typed = [...outlet.querySelectorAll("#auth-form input:not([type=checkbox])")].some((i) => i.value);
    if (stage === "auth" && authMode === "signup" && !typed) draw();
  });
}