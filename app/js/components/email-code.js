/* The 6-digit email code: the input, and the "Resend in 42s" countdown.
   Shared by forgot-password and email verification. The server allows one new code a minute,
   so the resend link waits that long instead of letting people click into an error. */

import { html } from "../lib/dom.js";

export const RESEND_SECONDS = 60;

export function codeField(label = "6-digit code") {
  return html`
    <label class="ref-field">
      <span>${label}</span>
      <input
        class="ref-input ref-input--code"
        name="code"
        type="text"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="7"
        placeholder="6 digits"
        required
      />
    </label>
  `;
}

// "123 456", "123-456" and pasted text with spaces all count as the same code.
export const cleanCode = (value) => String(value || "").replace(/\D/g, "");

export const isEmail = (value) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(value || "").trim());

// Counts down on `button` until `until` (a Date.now() timestamp), then re-enables it.
// Safe to call again after a redraw: it stops by itself once the button leaves the page.
export function startResendCountdown(button, until, label = "Send a new code") {
  if (!button) return;
  const tick = () => {
    if (!button.isConnected) return clearInterval(timer);
    const left = Math.ceil((until - Date.now()) / 1000);
    if (left <= 0) {
      button.disabled = false;
      button.textContent = label;
      clearInterval(timer);
      return;
    }
    button.disabled = true;
    button.textContent = `Resend in ${left}s`;
  };
  const timer = setInterval(tick, 1000);
  tick();
}
