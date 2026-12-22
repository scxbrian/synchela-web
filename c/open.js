// /c/<CODE>: a challenge invite. On Android with the app installed, the link opens the app
// straight away (App Links, .well-known/assetlinks.json) and this page is never seen. If it is
// seen (the app is missing, or the browser kept the link), the button asks Android for the app
// by its own address, and falls back to the download.
(function () {
  var raw = decodeURIComponent(location.pathname.replace(/^\/c\/?/, "")).toUpperCase();
  var code = raw.replace(/[^0-9A-Z]/g, "").slice(0, 12);
  var codeEl = document.getElementById("code");
  var open = document.getElementById("open");
  if (!code) { codeEl.textContent = "—"; return; }
  codeEl.textContent = code.length === 8 ? code.slice(0, 4) + " " + code.slice(4) : code;
  if (/Android/i.test(navigator.userAgent)) {
    var fallback = encodeURIComponent(location.origin + "/download/android");
    open.href = "intent://c/" + code + "#Intent;scheme=synchela;package=ke.co.scxlabs.synchela;S.browser_fallback_url=" + fallback + ";end";
  }
})();
