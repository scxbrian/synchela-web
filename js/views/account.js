import { $, html, setHTML } from "../lib/dom.js";
import { api, isAbort } from "../api/client.js";
import { signOut } from "../api/auth.js";
import { getState, setState } from "../state.js";
import { showToast } from "../components/toast.js";
import { icon } from "../components/icon.js";

const AVATAR_KEY_PREFIX = "synchela_avatar_";

function getStoredAvatar(userId) {
  if (!userId) return null;
  try {
    return localStorage.getItem(`${AVATAR_KEY_PREFIX}${userId}`);
  } catch {
    return null;
  }
}

function setStoredAvatar(userId, dataUrl) {
  if (!userId) return;
  try {
    if (dataUrl) localStorage.setItem(`${AVATAR_KEY_PREFIX}${userId}`, dataUrl);
    else localStorage.removeItem(`${AVATAR_KEY_PREFIX}${userId}`);
  } catch {
    /* storage quota or private browsing */
  }
}

function resizeImageToDataUrl(file, maxSize = 256) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/webp", 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function openDeleteAccountSheet({ onConfirm }) {
  const sheet = $("#sheet");
  if (!sheet) return;

  setHTML(
    sheet,
    html`
      <div class="legal-sheet">
        <div class="legal-sheet-head">
          <div>
            <h2 class="legal-sheet-title">Delete account</h2>
            <p class="legal-sheet-meta">Permanent account erasure</p>
          </div>
          <button type="button" id="delete-sheet-cancel" class="sheet-close">Cancel</button>
        </div>

        <div class="legal-sheet-body">
          <p>
            This permanently deletes your <strong>SyncHela</strong> profile, login credentials, SMS forwarder key,
            and all financial records. This action cannot be undone.
          </p>
          <p>
            If you only want to clear your transactions and redo statement uploads, use
            <strong>Reset financial data</strong> inside <a href="#settings" id="switch-to-settings-link">Settings</a> instead.
          </p>

          <label class="ref-field" style="margin-top:12px;">
            <span>Type <strong>DELETE</strong> to confirm</span>
            <input
              id="delete-confirm-input"
              class="ref-input"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              placeholder="DELETE"
            />
          </label>

          <button
            type="button"
            id="delete-confirm-submit"
            class="btn btn-danger btn-block"
            style="margin-top:16px;"
            disabled
          >
            Delete account forever
          </button>
        </div>
      </div>
    `,
  );

  const input = sheet.querySelector("#delete-confirm-input");
  const submit = sheet.querySelector("#delete-confirm-submit");

  sheet.querySelector("#delete-sheet-cancel")?.addEventListener("click", () => sheet.close());
  sheet.querySelector("#switch-to-settings-link")?.addEventListener("click", () => sheet.close());

  input?.addEventListener("input", () => {
    if (submit) submit.disabled = input.value.trim().toUpperCase() !== "DELETE";
  });

  submit?.addEventListener("click", async () => {
    submit.disabled = true;
    submit.textContent = "Deleting account…";
    try {
      await onConfirm();
      sheet.close();
    } catch (err) {
      showToast(err?.message || "Could not delete account.");
      submit.disabled = false;
      submit.textContent = "Delete account forever";
    }
  });

  if (!sheet.open) sheet.showModal();
  input?.focus();
}

export async function render(outlet, { signal } = {}) {
  const user = getState().user;
  const fullName = (user?.display_name || user?.email || "Account").trim();
  const initial = (fullName[0] || "B").toUpperCase();
  const email = user?.email || "";
  const avatarUrl = user?.avatar_url || getStoredAvatar(user?.id);

  let mismatchCount = 0;
  try {
    const reconcileData = await api.get("/reconcile", { signal });
    for (const p of reconcileData?.providers || []) {
      if (Array.isArray(p.mismatches)) mismatchCount += p.mismatches.length;
    }
  } catch (err) {
    if (isAbort(err)) return;
  }
  if (signal?.aborted) return;

  window.dispatchEvent(new Event("reconcile:updated"));

  setHTML(
    outlet,
    html`
      <div class="stack">
        <header class="tx-topbar">
          <div class="tx-topbar-left">
            <div>
              <h1 class="tx-topbar-title">Account</h1>
              <p class="eyebrow">Profile identity, photo, and account lifecycle</p>
            </div>
          </div>
        </header>

        <section class="card hub-profile" aria-label="Profile">
          <div class="hub-profile-head">
            <label
              for="avatar-file-input"
              class="hub-avatar"
              title="Change profile photo"
              style="cursor:pointer;overflow:hidden;position:relative;"
            >
              ${avatarUrl
                ? html`<img src="${avatarUrl}" alt="${fullName}" style="width:100%;height:100%;object-fit:cover;" />`
                : initial}
            </label>
            <input type="file" id="avatar-file-input" accept="image/*" hidden />

            <div class="row-main">
              <h2 class="hub-name">${fullName}</h2>
              <p class="row-meta">${email || "Personal ledger"}</p>
              <div style="display:flex;gap:12px;margin-top:4px;">
                <label for="avatar-file-input" class="ref-inline-link" style="font-size:12px;">
                  ${avatarUrl ? "Change photo" : "Upload photo"}
                </label>
                ${avatarUrl
                  ? html`<button type="button" id="avatar-remove-btn" class="ref-inline-link" style="font-size:12px;color:var(--ink-3);">Remove</button>`
                  : ""}
              </div>
            </div>
          </div>

          <a href="#settings" class="hub-row hub-row--inset">
            <span class="tile tile--circle" data-cat-tone="purple">${icon("settings")}</span>
            <div class="row-main">
              <span class="row-title">App settings</span>
              <span class="row-meta">
                ${mismatchCount > 0
                  ? `${mismatchCount} balance ${mismatchCount === 1 ? "discrepancy" : "discrepancies"} · Theme, import & data reset`
                  : "Theme, import data, SMS token, policies & data reset"}
              </span>
            </div>
            ${mismatchCount > 0 ? html`<span class="hub-badge">${mismatchCount}</span>` : ""}
            <span class="row-action" aria-hidden="true">${icon("chevron-right")}</span>
          </a>
        </section>

        <section class="card hub-menu" aria-label="Account session and deletion">
          <button type="button" id="hub-logout-btn" class="hub-row hub-row--btn">
            <span class="tile tile--circle" data-cat-tone="brown">${icon("logout")}</span>
            <span class="row-main">
              <span class="row-title">Log out</span>
              <span class="row-meta">End current session on this device</span>
            </span>
          </button>

          <button type="button" id="account-delete-btn" class="hub-row hub-row--btn">
            <span class="tile tile--circle" data-cat-tone="coral">${icon("logout")}</span>
            <span class="row-main">
              <span class="row-title" style="color:var(--neg-ink);">Delete account</span>
              <span class="row-meta">Permanently erase your profile, login, and all records</span>
            </span>
          </button>
        </section>
      </div>
    `,
  );

  const fileInput = outlet.querySelector("#avatar-file-input");
  const removeAvatarBtn = outlet.querySelector("#avatar-remove-btn");
  const logoutBtn = outlet.querySelector("#hub-logout-btn");
  const deleteBtn = outlet.querySelector("#account-delete-btn");

  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256);
      setStoredAvatar(user?.id, dataUrl);
      showToast("Profile photo updated.");
      await render(outlet, { signal });
    } catch (err) {
      showToast(err?.message || "Could not update profile photo.");
    }
  });

  removeAvatarBtn?.addEventListener("click", async () => {
    setStoredAvatar(user?.id, null);
    showToast("Profile photo removed.");
    await render(outlet, { signal });
  });

  logoutBtn?.addEventListener("click", async () => {
    logoutBtn.disabled = true;
    try {
      await signOut();
      setState({ user: null });
    } catch (err) {
      showToast(err?.message || "Could not log out.");
      logoutBtn.disabled = false;
    }
  });

  deleteBtn?.addEventListener("click", () => {
    openDeleteAccountSheet({
      onConfirm: async () => {
        await api.delete("/auth/me");
        setStoredAvatar(user?.id, null);
        showToast("Account deleted.");
        setState({ user: null });
      },
    });
  });
}