/* The only place in the app that calls fetch. Views import `api` from here. */

export class ApiError extends Error {
  constructor(message, { code = "error", status = 0, details = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;       // not_configured | timeout | network | http | bad_response | mock_*
    this.status = status;   // HTTP status, 0 when there was no response
    this.details = details; // parsed error body, if any
  }
}

const config = () => window.FINANCE_CONFIG || {};

// Mock data is for local development only. A deployed site ignores `useMocks`, so a forgotten
// `useMocks: true` can never show fake balances to a real visitor.
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
export function mocksEnabled() {
  return Boolean(config().useMocks) && LOCAL_HOSTS.includes(location.hostname);
}

export const isAbort = (err) => err?.name === "AbortError";

function messageFrom(data) {
  if (!data || typeof data !== "object") return "";
  if (typeof data.error?.message === "string") return data.error.message;
  if (typeof data.error === "string") return data.error;
  if (typeof data.detail === "string") return data.detail; // FastAPI's default shape
  return "";
}

// Pages opened again come from a copy kept in this tab (23 Dec 2026, as the phone does since
// 1.0.49). Every page of a person's own money carries the server's change tag W/"v<n>.<day>.<plan>";
// the copy is sent back with If-None-Match and a 304 means it's still right. A tag seen in the
// last few seconds skips even that. Kept in memory only, never on disk, and dropped on sign-out.
const TAGGED = ["/overview", "/bills", "/wealth", "/insights", "/categories", "/transactions", "/accounts", "/goals",
  "/budgets", "/loans", "/tax/summary", "/wrapped", "/recap", "/payees", "/payroll", "/salary", "/plan"];
const FRESH_MS = 15000;
const MAX_PAGES = 80;
const pages = new Map(); // url → { etag, data }
let stamp = null; // { tag, at }: the newest change tag the server sent

export function clearSavedPages() {
  pages.clear();
  stamp = null;
}
const isTagged = (path) => TAGGED.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));
const copy = (data) => (typeof structuredClone === "function" ? structuredClone(data) : JSON.parse(JSON.stringify(data)));

export async function request(path, { method = "GET", query, body, signal, timeoutMs = 10000, quietPlan = false } = {}) {
  const { apiBase } = config();

  if (mocksEnabled()) {
    // Loaded only on demand, so mock code never runs in a production session.
    const { mockRequest } = await import("./mock.js");
    return mockRequest(method, path);
  }
  if (!apiBase) {
    throw new ApiError("No backend is configured. Set apiBase in js/config.js.", { code: "not_configured" });
  }

  // "same-origin" is the normal deployed setup: the page's own host proxies /api to the server,
  // so the browser only ever talks to one origin and the session cookie is first-party.
  const base = apiBase === "same-origin" ? location.origin : apiBase;
  const url = new URL(`/api${path}`, base);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }

  const tagged = method === "GET" && isTagged(path);
  const key = url.pathname + url.search;
  const saved = tagged ? pages.get(key) : null;
  if (saved && stamp && saved.etag === stamp.tag && Date.now() - stamp.at < FRESH_MS) return copy(saved.data);

  // One controller covers both the timeout and the caller's own cancellation.
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException("Timed out", "TimeoutError")),
    timeoutMs,
  );
  const onCallerAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) onCallerAbort();
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const isForm = typeof FormData !== "undefined" && body instanceof FormData;

  let response;
  try {
    response = await fetch(url, {
      method,
      credentials: "include", // send the session cookie
      headers: {
        Accept: "application/json",
        ...(saved && { "If-None-Match": saved.etag }),
        ...(body !== undefined && !isForm && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err; // the caller navigated away; not a failure
    if (err?.name === "TimeoutError") {
      throw new ApiError("The server took too long to respond.", { code: "timeout" });
    }
    throw new ApiError("Can't reach the server.", { code: "network" });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  }

  // A wrong password is also a 401, but that is an answer to a question, not a lost session.
  if (response.status === 401 && path !== "/auth/login" && path !== "/auth/register") {
    window.dispatchEvent(new CustomEvent("api:unauthorized"));
  }
  const etag = response.headers?.get?.("ETag") || null;
  if (etag && etag.startsWith('W/"v')) stamp = { tag: etag, at: Date.now() };
  if (response.status === 304 && saved) {
    if (etag) saved.etag = etag;
    return copy(saved.data);
  }
  // Anything that changes data makes the next page read ask the server again.
  if (method !== "GET" && response.ok) stamp = null;
  if (response.status === 204) return null;

  let data = null;
  try {
    data = await response.json();
  } catch {
    /* empty or non-JSON body; handled below */
  }

  if (!response.ok) {
    // A 404/405 with no JSON body on "same-origin" means the page's own host has no /api at all
    // (for example a plain local file server). Say so, instead of a bare status code.
    const noApiHere =
      apiBase === "same-origin" && data === null && (response.status === 404 || response.status === 405)
        ? "This address has no API behind it. Deployed, the host forwards /api to the server. Locally, use mock data (see js/config.js)."
        : "";
    // 402: a Pro feature or a used-up Free quota. An action (POST/PUT/...) opens the plan
    // sheet; a page load (GET) does not, because the view shows a Pro card in its place
    // (see errorNotice). quietPlan silences it for background checks.
    if (response.status === 402 && !quietPlan && method !== "GET") {
      window.dispatchEvent(
        new CustomEvent("plan:required", { detail: { message: messageFrom(data), code: data?.error?.code } }),
      );
    }
    throw new ApiError(messageFrom(data) || noApiHere || `Request failed (${response.status}).`, {
      code: response.status === 402 ? data?.error?.code || "plan_required" : "http",
      status: response.status,
      details: data,
    });
  }
  if (data === null) {
    throw new ApiError("The server sent an unreadable response.", { code: "bad_response", status: response.status });
  }
  if (tagged && etag) {
    if (pages.size >= MAX_PAGES) pages.delete(pages.keys().next().value);
    pages.set(key, { etag, data: copy(data) });
  }
  return data;
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: "GET" }),
  post: (path, body, opts) => request(path, { ...opts, method: "POST", body }),
  upload: (path, formData, opts) => request(path, { timeoutMs: 120000, ...opts, method: "POST", body: formData }),
  patch: (path, body, opts) => request(path, { ...opts, method: "PATCH", body }),
  put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
  delete: (path, opts) => request(path, { ...opts, method: "DELETE" }),
  del: (path, opts) => request(path, { ...opts, method: "DELETE" }),
};