// The landing page's small amount of behaviour: the phone menu, live prices, the waitlist form, and videos that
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

// "Banks we read" (25 Dec 2026): the live list, so a newly added bank shows here by itself.
async function loadSupported() {
  const box = document.querySelector("[data-supported]");
  if (!box) return;
  try {
    const res = await fetch("/api/supported", { headers: { Accept: "application/json" } });
    if (!res.ok) return;
    const { groups = [] } = await res.json();
    const cards = groups.filter((g) => g.items && g.items.length).map((g) => {
      const card = document.createElement("div");
      card.className = "card";
      const h = document.createElement("h3");
      h.textContent = g.name;
      const list = document.createElement("ul");
      list.className = "bank-list";
      for (const item of g.items) {
        const li = document.createElement("li");
        li.textContent = item.name;
        if (item.reads && item.reads.includes("statement")) {
          const tag = document.createElement("small");
          tag.textContent = " · statements too";
          li.append(tag);
        }
        list.append(li);
      }
      card.append(h, list);
      return card;
    });
    if (cards.length) box.replaceChildren(...cards);
  } catch {
    /* offline or API down: the fallback list in the page stays */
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

// The waitlist form. Links like /?ref=tiktok (or utm_source=tiktok) pick "where did you hear"
// for the visitor, and the phone type is guessed from the device; both can be changed.
function waitlist() {
  const form = document.getElementById("wl-form");
  if (!form) return;
  const msg = form.querySelector(".wl-msg");
  const btn = form.querySelector("button[type=submit]");
  const say = (text) => { msg.textContent = text; msg.hidden = !text; };

  const params = new URLSearchParams(location.search);
  const ref = (params.get("ref") || params.get("utm_source") || "").toLowerCase();
  const select = form.elements.heard_from;
  if (ref && [...select.options].some((o) => o.value === ref)) select.value = ref;
  const ua = navigator.userAgent;
  const guess = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "iphone" : "";
  if (guess) form.querySelector(`input[name=platform][value=${guess}]`).checked = true;

  form.addEventListener("input", () => say(""));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = form.elements.email.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      say("Enter your email address.");
      form.elements.email.focus();
      return;
    }
    const firstName = form.elements.first_name.value.trim();
    const body = {
      email,
      first_name: firstName || null,
      platform: form.querySelector("input[name=platform]:checked")?.value || null,
      heard_from: select.value || null,
    };
    btn.disabled = true;
    btn.textContent = "Joining…";
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(
          res.status === 429
            ? "Too many tries from this connection. Wait a few minutes, then try again."
            : data?.error?.message || "Something went wrong. Try again in a moment.",
        );
      }
      const done = document.querySelector(".wl-done");
      done.querySelector("[data-wl-name]").textContent = firstName ? `, ${firstName.split(" ")[0]}` : "";
      done.querySelector("[data-wl-email]").textContent = email;
      form.hidden = true;
      done.hidden = false;
    } catch (err) {
      say(err instanceof TypeError ? "Can't reach SyncHela right now. Check your connection and try again." : err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Join the waitlist";
    }
  });
}

document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = String(new Date().getFullYear()); });
menu();
playWhenVisible();
loadPrices();
loadSupported();
waitlist();
