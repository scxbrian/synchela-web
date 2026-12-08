const STORAGE_PREFIX = "synchela_avatar_";

function keyFor(user) {
  const id = user?.id || user?.email || "default";
  return `${STORAGE_PREFIX}${id}`;
}

export function getSavedAvatar(user) {
  if (user?.avatar_url) return user.avatar_url;
  try {
    return localStorage.getItem(keyFor(user)) || "";
  } catch {
    return "";
  }
}

export function saveAvatar(user, dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(keyFor(user), dataUrl);
    else localStorage.removeItem(keyFor(user));
  } catch {
    /* ignore quota errors */
  }
  window.dispatchEvent(new CustomEvent("avatar:updated", { detail: { dataUrl } }));
}

export function paintAvatarElement(el, user, fallbackLetter = "S") {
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

/**
 * Center-crops and scales an image File to a 256x256 JPEG data URL (~20 KB).
 */
export function compressAvatarFile(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Please choose a valid image file."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;

        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
