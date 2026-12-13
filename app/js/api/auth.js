import { api } from "./client.js";

// null means "not signed in" (or the server could not be reached; the status pill says which).
export async function fetchSession() {
  try {
    const { user } = await api.get("/auth/me");
    return user;
  } catch {
    return null;
  }
}

export const signIn = (email, password) =>
  api.post("/auth/login", { email, password }).then((r) => r.user);

// `invite` is the token from an invite link (invite-only sign-up); marketingOptIn is the
// optional "product news" box, off unless ticked.
export const signUp = (email, displayName, password, { invite = null, marketingOptIn = false } = {}) =>
  api
    .post("/auth/register", {
      email,
      display_name: displayName,
      password,
      marketing_opt_in: marketingOptIn,
      ...(invite ? { invite } : {}),
    })
    .then((r) => r.user);

// "invite" while sign-up needs a waitlist invite, "open" otherwise.
export const signupMode = () =>
  api.get("/waitlist/info").then((r) => r.signup).catch(() => "open");

export const signOut = () => api.post("/auth/logout");
// Forgot password: the server answers the same whether or not the email has an account.
export const requestPasswordReset = (email) => api.post("/auth/password/forgot", { email });

// Sets the new password and signs out everywhere; the caller signs in again with it.
export const resetPassword = (email, code, newPassword) =>
  api.post("/auth/password/reset", { email, code, new_password: newPassword });

// Email verification for the signed-in person. sendEmailCode resolves to
// { already_verified } so a stale "verify" prompt can simply close.
export const sendEmailCode = () => api.post("/auth/email/send-code");

export const verifyEmail = (code) => api.post("/auth/email/verify", { code }).then((r) => r.user);
