(function () {
  try {
    if (window.__gasonorWebTrack) return;
    window.__gasonorWebTrack = true;

    var path = location.pathname || "/";
    if (path.indexOf("/app") === 0 || path.indexOf("/acceso") === 0) return;

    function sid() {
      try {
        var k = "gasonor_web_sid";
        var v = localStorage.getItem(k);
        if (v && v.length > 8) return v;
        v =
          "s" +
          Math.random().toString(36).slice(2) +
          Date.now().toString(36);
        localStorage.setItem(k, v);
        return v;
      } catch (_) {
        return "tmp" + Date.now();
      }
    }

    function seccion(p) {
      p = (p || "/").split("?")[0].replace(/\/+$/, "") || "/";
      if (p === "/") return "inicio";
      if (p.indexOf("/oxigenoterapia") === 0) return "oxigenoterapia";
      if (p.indexOf("/gases") === 0) return "gases";
      if (p.indexOf("/helio") === 0) return "helio";
      if (p.indexOf("/sanatorios") === 0) return "sanatorios";
      if (p.indexOf("/contacto") === 0) return "contacto";
      if (p.indexOf("/trabajar") === 0 || p.indexOf("/empleo") === 0) return "trabajar";
      return "otra";
    }

    function botish(ua) {
      ua = String(ua || "").toLowerCase();
      if (!ua || ua.length < 10) return true;
      return /bot|crawl|spider|slurp|wget|curl|python|headless|lighthouse|pingdom|ahrefs|semrush|gptbot|claude|bytespider|facebookexternalhit|preview/.test(
        ua,
      );
    }

    var sessionId = sid();
    var started = Date.now();
    var lastSent = 0;
    var waMensaje = "";

    function send(payload) {
      var body = JSON.stringify(payload);
      try {
        if (navigator.sendBeacon) {
          var blob = new Blob([body], { type: "application/json" });
          if (navigator.sendBeacon("/api/web/track", blob)) return;
        }
      } catch (_) {}
      fetch("/api/web/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body,
        keepalive: true,
        credentials: "same-origin",
      }).catch(function () {});
    }

    function base(tipo, extra) {
      var o = {
        tipo: tipo,
        path: path,
        seccion: seccion(path),
        session_id: sessionId,
        ua: navigator.userAgent || "",
        referrer: document.referrer || "",
        es_bot: botish(navigator.userAgent),
        segundos: Math.round((Date.now() - started) / 1000),
      };
      if (extra) for (var k in extra) o[k] = extra[k];
      return o;
    }

    send(base("pageview"));

    function heartbeat() {
      var now = Date.now();
      if (now - lastSent < 14000) return;
      lastSent = now;
      send(base("heartbeat"));
    }
    setInterval(heartbeat, 15000);

    function leave() {
      send(base("leave"));
    }
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") leave();
      else heartbeat();
    });

    function appendLead(href, lead) {
      try {
        var u = new URL(href, location.origin);
        if (u.hostname.indexOf("wa.me") < 0 && u.hostname.indexOf("api.whatsapp.com") < 0) return href;
        var text = u.searchParams.get("text") || "";
        if (lead && text.indexOf(lead) < 0) {
          text = (text ? text + " " : "") + lead;
          u.searchParams.set("text", text);
        }
        return u.toString();
      } catch (_) {
        return href;
      }
    }

    function wireWhatsapp() {
      document.querySelectorAll('a[href*="wa.me"], a[href*="api.whatsapp.com"]').forEach(function (a) {
        if (a.dataset.waTracked) return;
        a.dataset.waTracked = "1";
        if (waMensaje) a.href = appendLead(a.href, waMensaje);
        a.addEventListener(
          "click",
          function () {
            if (waMensaje) a.href = appendLead(a.href, waMensaje);
            send(base("whatsapp", { meta: "click" }));
          },
          true,
        );
      });
    }

    fetch("/api/web/config", { credentials: "same-origin" })
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j && j.wa_mensaje) waMensaje = String(j.wa_mensaje);
        wireWhatsapp();
      })
      .catch(function () {
        wireWhatsapp();
      });

    // Por si el DOM carga enlaces tarde
    setTimeout(wireWhatsapp, 800);
  } catch (_) {}
})();
