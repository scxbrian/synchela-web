import { html, setHTML } from "../lib/dom.js";
import { signIn, signUp } from "../api/auth.js";
import { setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { openLegalSheet } from "../components/legal-sheet.js";

const SLIDES = [
  {
    badge: "Unified Ledger",
    headline: "Your money, perfectly unified.",
    subcopy:
      "Track M-Pesa, Equity, Co-op, Ziidi, and Etica MMF in KES without double-counting internal transfers.",
    visual: "unified",
  },
  {
    badge: "Instant Capture",
    headline: "Auto-parsed from SMS & PDFs.",
    subcopy:
      "Import historical statements and turn incoming alerts into double-entry records with balance checks.",
    visual: "capture",
  },
  {
    badge: "Clarity & Control",
    headline: "Stay ahead of spend & fees.",
    subcopy:
      "See real spending versus transfers, track M-Pesa and bank fees, and keep monthly budgets on track.",
    visual: "clarity",
  },
];

export function failureMessage(err) {
  if (err?.code === "network") return "Can't reach the server. Check your connection and try again.";
  if (err?.code === "timeout") return "The server took too long to respond. Try again.";
  if (err?.code === "not_configured") return "No backend is configured for this site.";
  return err?.message || "Something went wrong. Try again.";
}

function appName() {
  return window.FINANCE_CONFIG?.appName || "SyncHela";
}

function readOAuthErrorFromHash() {
  const hash = window.location.hash || "";
  const qIndex = hash.indexOf("?");
  if (qIndex === -1) return null;
  const params = new URLSearchParams(hash.slice(qIndex + 1));
  const err = params.get("oauth_error");
  if (!err) return null;

  const cleanHash = hash.slice(0, qIndex);
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${cleanHash}`);
  return decodeURIComponent(err).replace(/\+/g, " ");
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

function renderSlideVisual(type) {
  if (type === "unified") {
    return html`
      <div class="slide-collage slide-collage--unified" aria-hidden="true">
        <div class="collage-float collage-float--top">
          <span>Net Liquid</span>
          <strong>KES 148,450</strong>
        </div>
        <div class="collage-main-card">
          <div class="collage-row">
            <span class="dot dot--green"></span>
            <div class="collage-row-meta">
              <strong>M-Pesa Primary</strong>
              <small>Active · Liquid</small>
            </div>
            <span class="collage-amt">KES 42,800</span>
          </div>
          <div class="collage-row">
            <span class="dot dot--blue"></span>
            <div class="collage-row-meta">
              <strong>Equity &amp; Co-op</strong>
              <small>Bank Statements</small>
            </div>
            <span class="collage-amt">KES 74,150</span>
          </div>
          <div class="collage-row">
            <span class="dot dot--amber"></span>
            <div class="collage-row-meta">
              <strong>Ziidi &amp; Etica MMF</strong>
              <small>Internal Transfer Safe</small>
            </div>
            <span class="collage-amt">KES 31,500</span>
          </div>
        </div>
      </div>
    `;
  }

  if (type === "capture") {
    return html`
      <div class="slide-collage slide-collage--capture" aria-hidden="true">
        <div class="capture-pills">
          <span class="capture-chip">M-Pesa SMS</span>
          <span class="capture-chip">Bank PDF</span>
          <span class="capture-chip">Forwarder Key</span>
        </div>
        <div class="capture-result-card">
          <div class="capture-result-head">
            <span class="capture-status-pill">Reconciled · KES 0 drift</span>
          </div>
          <p class="capture-result-title">Double-entry ledger &amp; fees posted</p>
          <p class="capture-result-sub">Deduplicated automatically · Raw SMS purged</p>
        </div>
      </div>
    `;
  }

  return html`
    <div class="slide-collage slide-collage--clarity" aria-hidden="true">
      <div class="clarity-stack">
        <div class="clarity-item">
          <div>
            <strong>Food &amp; Groceries</strong>
            <small>72% of KES 25,000 budget</small>
          </div>
          <span class="clarity-pill">KES 18,000</span>
        </div>
        <div class="clarity-item">
          <div>
            <strong>Transaction &amp; Loan Fees</strong>
            <small>M-Pesa, bank &amp; lending charges</small>
          </div>
          <span class="clarity-pill clarity-pill--warn">KES 640</span>
        </div>
        <div class="clarity-item">
          <div>
            <strong>Month-over-Month</strong>
            <small>Real spend excluding transfers</small>
          </div>
          <span class="clarity-pill clarity-pill--ok">-11.4%</span>
        </div>
      </div>
    </div>
  `;
}

export function render(outlet) {
  const brand = appName();
  let stage = "landing"; // "landing" | "slides" | "auth"
  let slideIndex = 0;
  let authMode = "signup"; // "signup" | "signin"
  let errorMessage = "";

  function draw() {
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
        slideIndex = 0;
        stage = "slides";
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

    if (stage === "slides") {
      const slide = SLIDES[slideIndex];
      const isLast = slideIndex === SLIDES.length - 1;

      setHTML(
        outlet,
        html`
          <div class="welcome-screen">
            <div class="welcome-card tour-card">
              <div class="welcome-top">
                <button type="button" id="tour-back-btn" class="icon-back-btn" aria-label="Back">
                  ←
                </button>
                <div class="welcome-brand">
                  <img src="assets/sentisvg.svg" alt="" width="20" height="20" />
                  <span>${brand}</span>
                </div>
                <button type="button" id="tour-skip-btn" class="tour-skip-btn">Skip</button>
              </div>

              <div class="tour-stage">${renderSlideVisual(slide.visual)}</div>

              <div class="welcome-copy">
                <span class="tour-kicker">${slide.badge}</span>
                <h1 class="welcome-title tour-title">${slide.headline}</h1>
                <p class="welcome-subtitle">${slide.subcopy}</p>
              </div>

              <div class="tour-dots" role="tablist" aria-label="Welcome slides">
                ${SLIDES.map(
                  (_, idx) => html`
                    <button
                      type="button"
                      class="tour-dot ${idx === slideIndex ? "is-active" : ""}"
                      data-slide="${idx}"
                      aria-label="Slide ${idx + 1} of ${SLIDES.length}"
                      aria-selected="${idx === slideIndex ? "true" : "false"}"
                    ></button>
                  `,
                )}
              </div>

              <button type="button" id="tour-next-btn" class="btn btn-primary btn-block entry-pill-btn">
                ${isLast ? "Continue to create account" : "Next"}
              </button>
            </div>
          </div>
        `,
      );

      outlet.querySelector("#tour-back-btn")?.addEventListener("click", () => {
        if (slideIndex > 0) {
          slideIndex -= 1;
          draw();
        } else {
          stage = "landing";
          draw();
        }
      });

      outlet.querySelector("#tour-skip-btn")?.addEventListener("click", () => {
        authMode = "signup";
        errorMessage = "";
        stage = "auth";
        draw();
      });

      outlet.querySelectorAll(".tour-dot").forEach((dot) => {
        dot.addEventListener("click", () => {
          const nextIdx = Number(dot.dataset.slide);
          if (!Number.isNaN(nextIdx)) {
            slideIndex = nextIdx;
            draw();
          }
        });
      });

      outlet.querySelector("#tour-next-btn")?.addEventListener("click", () => {
        if (!isLast) {
          slideIndex += 1;
          draw();
        } else {
          authMode = "signup";
          errorMessage = "";
          stage = "auth";
          draw();
        }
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
              · Raw SMS bodies are parsed and never stored
              (<button type="button" class="ref-inline-link" data-legal="privacy">Privacy Policy</button>).
            </p>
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
        stage = "slides";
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
          ? await signUp(email, displayName, password)
          : await signIn(email, password);
        if (isSignUp && user?.id) {
          try {
            localStorage.setItem(`onboarding_pending:${user.id}`, "1");
          } catch {
            /* ignore storage restrictions */
          }
        }
        setState({ user });
      } catch (err) {
        errorMessage = failureMessage(err);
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

  const oauthError = readOAuthErrorFromHash();
  if (oauthError) {
    showToast(`Sign-in failed: ${oauthError}`);
  }

  draw();
}