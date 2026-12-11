import { currentMonth } from "./lib/dates.js";

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const state = {
  month: currentMonth(),      // "YYYY-MM"
  granularity: "month",       // "day" | "week" | "month" | "year" | "all"
  anchorDate: todayISO(),     // "YYYY-MM-DD"
  connection: "unknown",      // unknown | online | offline | unconfigured | mock
  user: null,                 // the signed-in person, or null
};

const listeners = new Set();

export const getState = () => ({ ...state });

export function setState(patch) {
  const changed = Object.keys(patch).filter((key) => state[key] !== patch[key]);
  if (changed.length === 0) return;

  Object.assign(state, patch);
  const snapshot = getState();
  listeners.forEach((listener) => listener(snapshot, changed));
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}