// The landing page's small amount of behaviour: the phone menu, live prices, and videos that
// only play while on screen (saves data and battery on phones).

const KES = (minor) => "KES " + Math.round(minor / 100).toLocaleString("en-KE");

async function loadPrices() {
  try {
    const res = await fetch("/api/billing/prices", { headers: { Accept: "application/json" } });
    if (!res.ok) return;
    const { prices = [], offer = null } = await res.json();
    const by = Object.fromEntries(prices.map((p) => [p.plan, p.amount_minor]));
    for (const el of document.querySelectorAll("[data-price]")) {
      const amount = by[el.dataset.price];
      if (amount != null) el.textContent = KES(amount);
    }
    if (by.weekly && by.yearly) {
      const saved = by.weekly * 52 - by.yearly;
      const note = document.querySelector("[data-yearly-note]");
      if (note && saved > 0) note.textContent = `Saves ${KES(saved)} on 52 weekly payments.`;
    }
    // The one-time plan shows only while an offer runs (started and stopped on the server).
    const card = document.querySelector("[data-offer]");
    if (card && offer && !offer.sold_out && by.lifetime) {
      card.hidden = false;
      document.querySelector("[data-plans]")?.classList.add("four");
      const label = card.querySelector("[data-offer-label]");
      if (label && offer.label) label.textContent = offer.label;
      const note = card.querySelector("[data-offer-note]");
      if (note) {
        const parts = ["Pay once and keep Pro."];
        if (offer.spots_left != null) parts.push(`${offer.spots_left.toLocaleString("en-KE")} spots left.`);
        if (offer.ends_at) {
          const end = new Date(offer.ends_at).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
          parts.push(`Ends ${end}.`);
        }
        note.textContent = parts.join(" ");
      }
    }
  } catch {
    /* offline or API down: the fallback prices in the page stay */
  }
}

function menu() {
  const btn = document.querySelector(".menu");
  const nav = document.getElementById("mnav");
  if (!btn || !nav) return;
  const set = (open) => {
    nav.classList.toggle("open", open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  };
  btn.addEventListener("click", () => set(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
}

function playWhenVisible() {
  const videos = document.querySelectorAll("video.screen");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still) {
    videos.forEach((v) => { v.removeAttribute("autoplay"); v.pause(); });
    return;
  }
  if (!("IntersectionObserver" in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const v = e.target;
        if (e.isIntersecting) {
          if (v.preload === "none") v.preload = "auto";
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      }
    },
    { threshold: 0.25 },
  );
  videos.forEach((v) => io.observe(v));
}

document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });
menu();
playWhenVisible();
loadPrices();
