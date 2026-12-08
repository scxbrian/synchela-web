import { api } from "../api/client.js";
import { showToast } from "../components/toast.js";

const STORAGE_KEY = "synchela_active_import_job";
let pollTimer = null;
let barEl = null;

function ensureBar() {
  if (barEl) return barEl;
  barEl = document.createElement("div");
  barEl.id = "import-job-bar";
  barEl.className = "import-bar";
  barEl.hidden = true;
  document.body.appendChild(barEl);
  return barEl;
}

function saveJob(job) {
  try {
    if (!job) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(job));
  } catch {
    /* ignore storage errors */
  }
}

function loadJob() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function renderBar(job) {
  const el = ensureBar();
  if (!job) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.dataset.status = job.status;

  if (job.status === "processing") {
    const pct = Math.max(5, Math.min(95, Number(job.progress) || 10));
    el.innerHTML = `
      <div class="import-bar-top">
        <span class="import-bar-title">${job.stage || "Processing statement…"}</span>
        <span class="import-bar-pct">${pct}%</span>
      </div>
      <div class="import-bar-track">
        <div class="import-bar-fill"></div>
      </div>
    `;
    const fillEl = el.querySelector(".import-bar-fill");
    if (fillEl) fillEl.style.width = `${pct}%`;
    return;
  }

  if (job.status === "done") {
    const r = job.result || {};
    const summary = `${r.account_name || "Statement"}: ${(r.imported ?? 0).toLocaleString()} imported` +
      (r.overwritten ? ` · ${r.overwritten} updated` : "") +
      " · Ready";
    el.innerHTML = `
      <div class="import-bar-top">
        <span class="import-bar-title">${summary}</span>
        <div class="import-bar-actions">
          <button type="button" class="import-bar-btn" data-action="refresh">Refresh</button>
          <button type="button" class="import-bar-close" data-action="dismiss" aria-label="Dismiss">✕</button>
        </div>
      </div>
    `;
  } else {
    el.innerHTML = `
      <div class="import-bar-top">
        <span class="import-bar-title">${job.error || "Statement import failed."}</span>
        <button type="button" class="import-bar-close" data-action="dismiss" aria-label="Dismiss">✕</button>
      </div>
    `;
  }

  el.querySelector('[data-action="refresh"]')?.addEventListener("click", () => {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    saveJob(null);
    renderBar(null);
  });
  el.querySelector('[data-action="dismiss"]')?.addEventListener("click", () => {
    saveJob(null);
    renderBar(null);
  });
}

async function pollOnce() {
  const current = loadJob();
  if (!current || current.status !== "processing" || !current.job_id) {
    clearInterval(pollTimer);
    pollTimer = null;
    return;
  }

  try {
    const latest = await api.get(`/import/jobs/${current.job_id}`);
    saveJob(latest);
    renderBar(latest);

    if (latest.status === "done") {
      clearInterval(pollTimer);
      pollTimer = null;
      const r = latest.result || {};
      showToast(`${r.account_name || "Statement"} ready (${r.imported ?? 0} imported).`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    } else if (latest.status === "failed") {
      clearInterval(pollTimer);
      pollTimer = null;
      showToast(latest.error || "Statement import failed.");
    }
  } catch (err) {
    if (err?.status === 404) {
      clearInterval(pollTimer);
      pollTimer = null;
      saveJob(null);
      renderBar(null);
    }
  }
}

export function trackImportJob(initialJob) {
  saveJob(initialJob);
  renderBar(initialJob);
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollOnce, 2000);
}

export function resumeImportJobs() {
  const existing = loadJob();
  if (!existing) return;
  renderBar(existing);
  if (existing.status === "processing") {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollOnce, 2000);
    pollOnce();
  }
}