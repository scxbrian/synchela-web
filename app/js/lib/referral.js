// A friend's code from an invite link (#login?ref=…), kept until the new account is signed in.
import { api } from "../api/client.js";

const KEY = "synchela_ref";

export function rememberReferral(code) {
  if (!/^[a-z0-9]{8}$/i.test(code || "")) return;
  try {
    localStorage.setItem(KEY, code);
  } catch {
    /* private mode: they can still type it on Invite friends */
  }
}

/** Sends a remembered code once. The API ignores it for accounts that aren't new. */
export async function useSavedReferral() {
  let code = null;
  try {
    code = localStorage.getItem(KEY);
  } catch {
    return;
  }
  if (!code) return;
  try {
    await api.post("/referrals/use", { code });
  } catch (error) {
    if (!error?.status) return; // no connection: try again next time
  }
  localStorage.removeItem(KEY);
}
