// The notifications list, and the bell that counts what is new (the API's services/notifications.py).
import { api } from "../api/client.js";

const FRESH_MS = 60_000;
let last = 0;

/** Where a notification leads. The two that are sheets, not pages, are handled by the caller. */
export function hrefFor(link) {
  if (link === "questions" || link === "plans") return "#notifications";
  return `#${String(link).replace(/[^a-z0-9/-]/gi, "")}`;
}

export function paintBell(unread) {
  const bell = document.getElementById("topbar-bell");
  if (!bell) return;
  const badge = bell.querySelector(".bell-count");
  badge.textContent = unread > 9 ? "9+" : String(unread || "");
  badge.hidden = !unread;
  bell.setAttribute("aria-label", unread ? `Notifications, ${unread} new` : "Notifications");
}

export async function loadNotifications({ signal } = {}) {
  const data = await api.get("/notifications", { signal });
  last = Date.now();
  paintBell(data.unread);
  return data;
}

/** Keeps the bell right while moving about, at most once a minute. A failure leaves it as it was. */
export async function refreshBell({ force = false } = {}) {
  if (!force && Date.now() - last < FRESH_MS) return;
  last = Date.now();
  try {
    await loadNotifications();
  } catch {
    /* offline or an older API: the bell just doesn't count */
  }
}

export async function markRead(ids) {
  if (!ids.length) return;
  await api.post("/notifications/read", { ids });
  paintBell(0);
}
