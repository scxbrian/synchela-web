// Runs before the landing page paints (a plain script in <head>, CSP-safe).
//
// 1. Old links into the app (/#login, /#overview ..., from before the app moved to /app/) land on "/" with a
//    hash: send them on to the same screen under /app/.
// 2. Someone already signed in on this browser skips the landing page and goes to the app.
//    The web app sets "synchela:signed-in"; "/?stay" shows the landing page anyway.
(function () {
  var APP_SCREENS = /^#(login|overview|ledger|insights|budgets|categories|scan|account|settings|plans|import)\b/;
  try {
    if (APP_SCREENS.test(location.hash)) {
      location.replace("/app/" + location.hash);
      return;
    }
    var stay = /(^|[?&])stay\b/.test(location.search);
    if (!stay && localStorage.getItem("synchela:signed-in") === "1") {
      location.replace("/app/#overview");
    }
  } catch (e) {
    /* storage blocked: just show the page */
  }
})();
