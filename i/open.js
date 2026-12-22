// /i/<CODE>: a friend's invite. With the app installed, Android opens the app (App Links) and
// this page is never seen. Here: download the app, open it with the code, or use the web app.
(function () {
  var raw = decodeURIComponent(location.pathname.replace(/^\/i\/?/, "")).toUpperCase();
  var code = raw.replace(/[^0-9A-Z]/g, "").slice(0, 12);
  var codeEl = document.getElementById("code");
  if (!code) { codeEl.textContent = "—"; return; }
  codeEl.textContent = code.length === 8 ? code.slice(0, 4) + " " + code.slice(4) : code;
  document.getElementById("web").href = "/app/#login?ref=" + code;
  if (/Android/i.test(navigator.userAgent)) {
    var fallback = encodeURIComponent(location.origin + "/download/android");
    document.getElementById("open").href =
      "intent://i/" + code + "#Intent;scheme=synchela;package=ke.co.scxlabs.synchela;S.browser_fallback_url=" + fallback + ";end";
  }
})();
