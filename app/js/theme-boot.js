/* Runs in <head>, before anything is painted.
   Its only job is to set data-theme so the page never flashes the wrong theme. */
(function () {
  var theme = "light";
  try {
    theme =
      // The You page saves the choice as synchela_theme; ft-theme is the old name.
      localStorage.getItem("synchela_theme") ||
      localStorage.getItem("ft-theme") ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  } catch (e) {
    /* Storage can throw in private browsing; fall back to the default. */
  }
  document.documentElement.setAttribute("data-theme", theme);
})();
/* App colour (as on the phone, 1.0.56): SyncHela green, or one of six colours for the accent.
   Saved as synchela_accent (a hue); set from script, so the site's style policy allows it. */
window.synchelaAccent = function (hue) {
  var root = document.documentElement;
  try {
    if (hue === undefined) hue = localStorage.getItem("synchela_accent");
    else if (hue === null) localStorage.removeItem("synchela_accent");
    else localStorage.setItem("synchela_accent", String(hue));
  } catch (e) { /* private browsing: just not kept */ }
  if (hue === null || hue === "" || hue === undefined || isNaN(Number(hue))) {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-wash");
    return;
  }
  var h = Number(hue), dark = root.getAttribute("data-theme") === "dark";
  root.style.setProperty("--accent", dark ? "hsl(" + h + " 62% 52%)" : "hsl(" + h + " 72% 36%)");
  root.style.setProperty("--accent-wash", dark ? "hsl(" + h + " 38% 15%)" : "hsl(" + h + " 60% 91%)");
};
window.synchelaAccent();
