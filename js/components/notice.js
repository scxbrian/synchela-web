import { html } from "../lib/dom.js";

export function notice({ title, body, tone = "info" }) {
  return html`
    <section class="notice" data-tone="${tone}" role="${tone === "error" ? "alert" : "status"}">
      <h2 class="notice-title">${title}</h2>
      <p class="notice-body">${body}</p>
    </section>
  `;
}

// Turns any thrown value into a message a person can act on.
export function errorNotice(err) {
  if (err?.code === "not_configured") {
    return notice({
      tone: "warn",
      title: "App connection not set up",
      body: "SyncHela isn’t connected to a server yet. Please finish setup or try again shortly.",
    });
  }

  if (err?.name === "ApiError") {
    return notice({
      tone: "error",
      title: "We couldn’t complete that request",
      body: err.message || "Something didn’t go through. Please try again.",
    });
  }

  console.error(err);

  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  return notice({
    tone: "error",
    title: isOffline ? "You’re offline" : "We couldn’t load this page",
    body: isOffline
      ? "Check your internet connection and try again."
      : "Something went wrong while loading this screen. Refresh the page or try again in a moment.",
  });
}