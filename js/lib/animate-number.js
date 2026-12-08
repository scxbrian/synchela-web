export function haptic(ms = 8) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(ms);
    }
  } catch {
    /* ignore unsupported environments */
  }
}

export function providerSlug(name) {
  const s = String(name || "").toLowerCase();
  if (s.includes("m-pesa") || s.includes("mpesa") || s.includes("safaricom") || s.includes("fuliza") || s.includes("m-shwari")) {
    return "mpesa";
  }
  if (s.includes("equity")) return "equity";
  if (s.includes("kcb") || s.includes("vooma")) return "kcb";
  if (s.includes("ncba") || s.includes("loop")) return "ncba";
  if (s.includes("co-op") || s.includes("coop")) return "coop";
  if (s.includes("airtel")) return "airtel";
  return "";
}

export function animateCurrency(el, targetAmount, { prefix = "KES ", duration = 520, decimals = 0 } = {}) {
  if (!el) return;
  const end = Number(targetAmount) || 0;
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  el.style.fontVariantNumeric = "tabular-nums";

  const format = (val) =>
    `${prefix}${val.toLocaleString("en-KE", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;

  if (reducedMotion || duration <= 0) {
    el.textContent = format(end);
    return;
  }

  const t0 = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - progress, 5);
    const current = end * eased;
    el.textContent = format(decimals > 0 ? Number(current.toFixed(decimals)) : Math.round(current));
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = format(end);
    }
  };

  requestAnimationFrame(step);
}