import { $ } from "./lib/dom.js";
import { showToast } from "./components/toast.js";
import { openEntrySheet } from "./components/entry-sheet.js";
import { fetchSession, signOut } from "./api/auth.js";
import { checkConnection } from "./api/health.js";
import { getState, setState, subscribe } from "./state.js";
import { startRouter } from "./router.js";
import { api, clearSavedPages } from "./api/client.js";
import { resumeImportJobs } from "./lib/import-jobs.js";
import { isPro, refreshPlan } from "./lib/plan.js";
import { openPlanSheet } from "./components/plan-sheet.js";
import { haptic } from "./lib/animate-number.js";
import { paintBell, refreshBell } from "./lib/notifications.js";
import { useSavedReferral } from "./lib/referral.js";

const IDLE_LIMIT_MS = 15 * 60 * 1000;
const LAST_ACTIVE_KEY = "synchela_last_active";
const PRIVACY_KEY = "synchela_hide_balances";
const AVATAR_PREFIX = "synchela_avatar_";

const STATUS_LABELS = {
  unknown: "Checking…",
  online: "Connected",
  offline: "Offline",
  unconfigured: "No backend",
  mock: "Mock data",
};

function greetingForHour() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function getSavedAvatar(user) {
  if (user?.avatar_url) return user.avatar_url;
  try {
    return localStorage.getItem(`${AVATAR_PREFIX}${user?.id || user?.email || "default"}`) || "";
  } catch {
    return "";
  }
}

function paintAvatarElement(el, user, fallbackLetter) {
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

function bindConnectionStatus() {
  const el = $("#conn-status");
  if (!el) return;
  let collapseTimer = null;
  let lastPainted = null;

  const showAndCollapse = (connection, forceExpand = false) => {
    const state = connection || "unknown";
    if (!forceExpand && state === lastPainted) return;
    lastPainted = state;

    const label = STATUS_LABELS[state] ?? state;
    el.dataset.state = state;
    el.title = label;
    el.setAttribute("aria-label", `Server status: ${label}`);
    el.innerHTML = `<span class="conn-label">${label}</span>`;
    el.classList.remove("is-collapsed");

    clearTimeout(collapseTimer);
    if (state !== "unknown") {
      collapseTimer = setTimeout(() => {
        el.classList.add("is-collapsed");
      }, 2500);
    }
  };

  el.addEventListener("click", () => {
    haptic(6);
    showAndCollapse(el.dataset.state || "unknown", true);
  });

  showAndCollapse(getState().connection, true);
  subscribe((state, changed) => {
    if (!changed || changed.includes("connection")) {
      showAndCollapse(state.connection, false);
    }
  });
}

function bindProfilePill() {
  const pill = $("#profile-pill");
  if (!pill) return;
  let collapseTimer = null;

  const syncRouteState = () => {
    const view = document.body.dataset.view || "overview";
    clearTimeout(collapseTimer);

    if (view === "overview") {
      pill.classList.remove("is-collapsed");
      collapseTimer = setTimeout(() => {
        pill.classList.add("is-collapsed");
      }, 2500);
    } else {
      pill.classList.add("is-collapsed");
    }
  };

  const observer = new MutationObserver(syncRouteState);
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["data-view"],
  });

  syncRouteState();
}

function bindGlobalHaptics() {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target.closest(".nav-link, .btn, .hub-switch, #add-btn")) {
        haptic(8);
      }
    },
    { passive: true },
  );
}

async function refreshConnection() {
  try {
    const status = await checkConnection();
    setState({ connection: status || "offline" });
  } catch {
    setState({ connection: "offline" });
  }
}

export async function handleSignOut() {
  try {
    await signOut();
    clearSavedPages();
  } catch (err) {
    showToast(err.message);
    return;
  }
  setState({ user: null });
}

function setupIdleAutoLogout() {
  let timer = null;
  let lastRecorded = Date.now();

  const stampActivity = () => {
    const now = Date.now();
    if (now - lastRecorded < 5000) return;
    lastRecorded = now;
    try {
      localStorage.setItem(LAST_ACTIVE_KEY, String(now));
    } catch {
      /* ignore storage errors */
    }
    resetTimer();
  };

  const expireSession = async () => {
    if (!getState().user) return;
    try {
      await signOut();
    } catch {
      /* session may already have expired server-side */
    }
    setState({ user: null });
    showToast("Signed out after 15 minutes of inactivity.");
  };

  const resetTimer = () => {
    clearTimeout(timer);
    if (!getState().user) return;
    timer = setTimeout(expireSession, IDLE_LIMIT_MS);
  };

  for (const evt of ["pointerdown", "keydown", "touchstart", "scroll"]) {
    window.addEventListener(evt, stampActivity, { passive: true });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !getState().user) return;
    let last = lastRecorded;
    try {
      const stored = Number(localStorage.getItem(LAST_ACTIVE_KEY));
      if (stored > last) last = stored;
    } catch {
      /* ignore */
    }
    if (Date.now() - last >= IDLE_LIMIT_MS) expireSession();
    else resetTimer();
  });

  window.addEventListener("storage", (e) => {
    if (e.key === LAST_ACTIVE_KEY && e.newValue) {
      lastRecorded = Number(e.newValue) || Date.now();
      resetTimer();
    }
  });

  subscribe(({ user }) => {
    if (user) {
      lastRecorded = Date.now();
      try {
        localStorage.setItem(LAST_ACTIVE_KEY, String(lastRecorded));
      } catch {
        /* ignore */
      }
      resetTimer();
    } else {
      clearTimeout(timer);
    }
  });
}

function paintProfile(user) {
  const nameEl = $("#profile-name");
  const greetEl = $("#profile-greeting");
  const avatarEl = $("#profile-avatar");
  if (!nameEl || !avatarEl) return;

  const fullName = (user?.display_name || user?.email || "Account").trim();
  const firstName = fullName.split(/\s+/)[0];
  nameEl.textContent = firstName;
  if (greetEl) greetEl.textContent = greetingForHour();

  const initial = (firstName[0] || "S").toUpperCase();
  paintAvatarElement(avatarEl, user, initial);
}

async function refreshReconcileDot() {
  const dot = $("#reconcile-dot");
  if (!dot) return;
  if (!getState().user || !isPro()) {
    dot.hidden = true; // reconciliation is a Pro feature
    return;
  }
  try {
    const data = await api.get("/reconcile", { quietPlan: true });
    const hasMismatch = (data?.providers || []).some(
      (p) => Array.isArray(p.mismatches) && p.mismatches.length > 0,
    );
    dot.hidden = !hasMismatch;
  } catch {
    dot.hidden = true;
  }
}

function setupNavScrollBehavior() {
  const sidebar = document.querySelector(".sidebar");
  if (!sidebar) return;

  const FADE_DISTANCE = 140;
  const START_THRESHOLD = 24;
  let progress = 0;
  let lastY = Math.max(0, window.scrollY || window.pageYOffset || 0);
  let ticking = false;

  const setProgress = (next) => {
    const clamped = Math.max(0, Math.min(1, next));
    if (Math.abs(clamped - progress) < 0.005 && clamped !== 0 && clamped !== 1) return;
    progress = clamped;
    sidebar.style.setProperty("--nav-progress", progress.toFixed(3));
    sidebar.style.pointerEvents = progress > 0.85 ? "none" : "auto";
  };

  const isZoomed = () => Boolean(window.visualViewport && window.visualViewport.scale > 1.05);

  const onScroll = () => {
    ticking = false;
    if (window.innerWidth >= 900) {
      setProgress(0);
      lastY = Math.max(0, window.scrollY || window.pageYOffset || 0);
      return;
    }

    if (isZoomed()) return;

    const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);
    const delta = currentY - lastY;
    lastY = currentY;

    if (currentY <= START_THRESHOLD && delta < 0) {
      setProgress(0);
      return;
    }

    if (delta > 0 && currentY > START_THRESHOLD) {
      setProgress(progress + delta / FADE_DISTANCE);
    } else if (delta < 0) {
      setProgress(progress + delta / FADE_DISTANCE);
    }
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(onScroll);
      }
    },
    { passive: true },
  );

  window.visualViewport?.addEventListener("resize", () => {
    if (isZoomed()) setProgress(0);
  });
}

async function boot() {
  const appName = window.FINANCE_CONFIG?.appName || "SyncHela";
  const brandEl = document.querySelector(".brand-name");
  if (brandEl) brandEl.textContent = appName;

  try {
    if (localStorage.getItem(PRIVACY_KEY) === "1") {
      document.body.classList.add("hide-balances");
    }
  } catch {
    /* ignore */
  }

  bindConnectionStatus();
  bindProfilePill();
  bindGlobalHaptics();
  setupIdleAutoLogout();
  setupNavScrollBehavior();

  window.addEventListener("api:unauthorized", () => { clearSavedPages(); setState({ user: null }); });
  const paintAuth = ({ user }) => {
    document.body.dataset.auth = user ? "in" : "out";
    // The landing page at "/" reads this to send a signed-in visitor straight to the app.
    // Only a yes/no lives here; the session itself stays in the HttpOnly cookie.
    try {
      if (user) localStorage.setItem("synchela:signed-in", "1");
      else localStorage.removeItem("synchela:signed-in");
    } catch {
      /* private mode: the landing page just shows itself */
    }
    paintProfile(user);
  };
  subscribe(paintAuth);
  window.addEventListener("avatar:updated", () => paintProfile(getState().user));

  let sessionUser = null;
  try {
    sessionUser = await Promise.race([
      fetchSession(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Session check timed out")), 5000),
      ),
    ]);
  } catch (err) {
    console.error("Session check failed:", err);
  }
  setState({ user: sessionUser });
  paintAuth(getState());
  bindPlan();
  await refreshPlan();
  paintPlanBanner(getState().plan);
  refreshReconcileDot();

  subscribe((state, changed) => {
    if (changed.includes("user")) {
      if (state.user) {
        refreshPlan();
        useSavedReferral();
        refreshBell({ force: true });
      } else {
        setState({ plan: null });
        paintBell(0);
      }
    }
    if (changed.includes("plan")) {
      paintPlanBanner(state.plan);
      refreshReconcileDot();
    }
  });
  window.addEventListener("reconcile:updated", refreshReconcileDot);

  $("#add-btn")?.addEventListener("click", () => {
    haptic(10);
    openEntrySheet();
  });

  startRouter({
    outlet: $("#view"),
    titleEl: $("#page-title"),
    announcer: $("#route-announcer"),
    controlsEl: $("#topbar-controls"),
  });

  resumeImportJobs();
  if (getState().user) {
    useSavedReferral(); // signing in with Google or Apple comes back to a fresh page
    refreshBell({ force: true });
  }
  window.addEventListener("hashchange", () => { if (getState().user) refreshBell(); });

  refreshConnection();
  window.addEventListener("online", refreshConnection);
  window.addEventListener("offline", refreshConnection);
}

// ---- plans -----------------------------------------------------------------------------
function bindPlan() {
  // Any element with data-open-plan opens the plan sheet: Pro cards, locked pills, banners.
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest?.("[data-open-plan]");
    if (!trigger) return;
    e.preventDefault();
    openPlanSheet({ reason: trigger.dataset.openPlan || "" });
  });
  // A write that hit a Pro gate or a Free quota (see api/client.js).
  window.addEventListener("plan:required", (e) => {
    openPlanSheet({ reason: e.detail?.message || "" });
  });
}

const BANNER_SEEN_KEY = "plan_banner_seen";

// A quiet line under the top bar near the end of the trial, and once it has ended.
function paintPlanBanner(plan) {
  const banner = $("#plan-banner");
  if (!banner) return;
  let text = "";
  let tone = "info";
  if (plan?.status === "trialing" && plan.trial_days_left != null && plan.trial_days_left <= 7) {
    const d = plan.trial_days_left;
    text = d <= 1 ? "Your Pro trial ends today." : `Your Pro trial ends in ${d} days.`;
    tone = d <= 2 ? "warn" : "info";
  } else if (plan?.status === "free" && plan.trial_ends_at && new Date(plan.trial_ends_at) < new Date()) {
    text = "Your Pro trial has ended. Your data is all still here.";
  }
  const key = `${BANNER_SEEN_KEY}:${text}:${new Date().toISOString().slice(0, 10)}`;
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(key) === "1";
  } catch {
    /* ignore */
  }
  if (!text || dismissed) {
    banner.hidden = true;
    return;
  }
  banner.dataset.tone = tone;
  banner.replaceChildren();
  const label = document.createElement("span");
  label.textContent = text;
  const cta = document.createElement("button");
  cta.type = "button";
  cta.className = "plan-banner-cta";
  cta.dataset.openPlan = "";
  cta.textContent = "See plans";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "plan-banner-close";
  close.setAttribute("aria-label", "Dismiss");
  close.textContent = "×";
  close.addEventListener("click", () => {
    banner.hidden = true;
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* ignore */
    }
  });
  banner.append(label, cta, close);
  banner.hidden = false;
}


boot();