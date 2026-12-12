import type { APIContext } from "astro";
import { all, one, run } from "./db";
import { puede, puedePermiso, type Usuario } from "./auth";
import { mensajeLead } from "../data/site";

const WA_CLAVE = "web_wa_mensaje";

function ahoraIso() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function hoyFecha() {
  return ahoraIso().slice(0, 10);
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function err(mensaje: string, codigo = 400) {
  return json({ ok: false, error: mensaje }, codigo);
}

function headerGeo(ctx: APIContext, name: string) {
  const raw = ctx.request.headers.get(name) || "";
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

export function detectarBot(ua: string) {
  const s = String(ua || "").toLowerCase();
  if (!s || s.length < 10) return true;
  return /bot|crawl|spider|slurp|scrapy|wget|curl|python|java\/|httpclient|headless|phantom|selenium|lighthouse|pingdom|uptimerobot|ahrefs|semrush|yandex|baidu|bytespider|gptbot|claude|anthropic|openai|facebookexternalhit|preview|monitor|checker|validator|archive\.org|ia_archiver|petalbot|duckduck|bingpreview|google-inspection|chrome-lighthouse/.test(
    s,
  );
}

export function seccionDesdePath(path: string) {
  const p = String(path || "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (p === "/" || p === "") return "inicio";
  if (p.startsWith("/oxigenoterapia")) return "oxigenoterapia";
  if (p.startsWith("/gases")) return "gases";
  if (p.startsWith("/helio")) return "helio";
  if (p.startsWith("/sanatorios")) return "sanatorios";
  if (p.startsWith("/contacto")) return "contacto";
  if (p.startsWith("/trabajar") || p.startsWith("/empleo")) return "trabajar";
  if (p.startsWith("/app") || p.startsWith("/acceso")) return "interno";
  return "otra";
}

let webReady = false;

export async function ensureWebAnalytics() {
  if (webReady) return;
  await run(`CREATE TABLE IF NOT EXISTS web_eventos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creado_en TEXT NOT NULL,
    tipo TEXT NOT NULL,
    path TEXT,
    seccion TEXT,
    session_id TEXT,
    es_bot INTEGER NOT NULL DEFAULT 0,
    ua TEXT,
    referrer TEXT,
    segundos INTEGER,
    meta TEXT
  )`);
  for (const sql of [
    "ALTER TABLE web_eventos ADD COLUMN pais TEXT",
    "ALTER TABLE web_eventos ADD COLUMN region TEXT",
    "ALTER TABLE web_eventos ADD COLUMN ciudad TEXT",
    "ALTER TABLE web_eventos ADD COLUMN lat REAL",
    "ALTER TABLE web_eventos ADD COLUMN lng REAL",
    "CREATE INDEX IF NOT EXISTS idx_web_ev_fecha ON web_eventos(creado_en)",
    "CREATE INDEX IF NOT EXISTS idx_web_ev_tipo ON web_eventos(tipo)",
    "CREATE INDEX IF NOT EXISTS idx_web_ev_seccion ON web_eventos(seccion)",
    "CREATE INDEX IF NOT EXISTS idx_web_ev_pais ON web_eventos(pais)",
  ]) {
    try {
      await run(sql);
    } catch {
      /* ok */
    }
  }
  await run(
    "INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO NOTHING",
    [WA_CLAVE, mensajeLead],
  );
  webReady = true;
}

export async function mensajeWhatsAppLead() {
  await ensureWebAnalytics();
  const row = await one("SELECT valor FROM config WHERE clave=?", [WA_CLAVE]);
  const v = String(row?.valor || "").trim();
  return v || mensajeLead;
}

function bumpCount(
  map: Record<string, { personas: number; bots: number; total: number }>,
  key: string,
  bot: boolean,
) {
  const k = key || "—";
  if (!map[k]) map[k] = { personas: 0, bots: 0, total: 0 };
  map[k].total += 1;
  if (bot) map[k].bots += 1;
  else map[k].personas += 1;
}

function topEntries(
  map: Record<string, { personas: number; bots: number; total: number }>,
  limit = 40,
) {
  return Object.entries(map)
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => b.personas - a.personas || b.total - a.total)
    .slice(0, limit);
}

export async function handleWebAnalytics(
  ctx: APIContext,
  u: Usuario | null,
  method: string,
  path: string,
): Promise<Response | null> {
  await ensureWebAnalytics();
  const key = `${method} ${path}`;
  const q = ctx.url.searchParams;

  if (key === "GET /api/web/config") {
    const mensaje = await mensajeWhatsAppLead();
    return json({ ok: true, wa_mensaje: mensaje });
  }

  if (key === "POST /api/web/track") {
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const tipo = String(data.tipo || "pageview").trim().toLowerCase();
    if (!["pageview", "whatsapp", "leave", "heartbeat"].includes(tipo)) {
      return err("Tipo de evento inválido.");
    }
    const ua = String(data.ua || ctx.request.headers.get("user-agent") || "").slice(0, 400);
    const pathHit = String(data.path || "/").slice(0, 200);
    const seccion = String(data.seccion || seccionDesdePath(pathHit)).slice(0, 40);
    const sessionId = String(data.session_id || "").slice(0, 64);
    const referrer = String(data.referrer || "").slice(0, 300);
    const segundos = Math.max(0, Math.min(86400, Number(data.segundos) || 0));
    const esBot = data.es_bot === true || data.es_bot === 1 || detectarBot(ua) ? 1 : 0;
    const pais = headerGeo(ctx, "x-vercel-ip-country").slice(0, 8).toUpperCase();
    const region = headerGeo(ctx, "x-vercel-ip-country-region").slice(0, 40);
    const ciudad = headerGeo(ctx, "x-vercel-ip-city").slice(0, 80);
    const latRaw = headerGeo(ctx, "x-vercel-ip-latitude");
    const lngRaw = headerGeo(ctx, "x-vercel-ip-longitude");
    const lat = latRaw && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const lng = lngRaw && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
    await run(
      `INSERT INTO web_eventos (
        creado_en, tipo, path, seccion, session_id, es_bot, ua, referrer, segundos, meta,
        pais, region, ciudad, lat, lng
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ahoraIso(),
        tipo === "heartbeat" ? "heartbeat" : tipo,
        pathHit,
        seccion,
        sessionId,
        esBot,
        ua,
        referrer,
        segundos || null,
        String(data.meta || "").slice(0, 200),
        pais || null,
        region || null,
        ciudad || null,
        lat,
        lng,
      ],
    );
    return json({ ok: true });
  }

  if (key === "GET /api/web/stats") {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.web", "administracion.empresa")) {
      return err("No tiene permiso para esta acción.", 403);
    }

    const extremos = await one(
      `SELECT MIN(substr(creado_en,1,10)) AS primer, MAX(substr(creado_en,1,10)) AS ultimo,
              COUNT(*) AS n
       FROM web_eventos WHERE tipo='pageview'`,
    );
    const primerRegistro = String(extremos?.primer || "") || null;
    const ultimoRegistro = String(extremos?.ultimo || "") || null;

    let desde = String(q.get("desde") || "").slice(0, 10);
    let hasta = String(q.get("hasta") || "").slice(0, 10);
    const todo = q.get("todo") === "1" || q.get("historico") === "1";
    if (todo && primerRegistro) {
      desde = primerRegistro;
      hasta = hoyFecha();
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
        if (primerRegistro) desde = primerRegistro;
        else {
          const d = new Date();
          d.setDate(d.getDate() - 29);
          desde = d.toISOString().slice(0, 10);
        }
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) hasta = hoyFecha();
    }
    if (hasta < desde) [desde, hasta] = [hasta, desde];

    const rows = await all(
      `SELECT creado_en, tipo, path, seccion, session_id, es_bot, segundos,
              pais, region, ciudad, lat, lng
       FROM web_eventos
       WHERE substr(creado_en,1,10)>=? AND substr(creado_en,1,10)<=?
       ORDER BY creado_en`,
      [desde, hasta],
    );

    const porDia: Record<string, { personas: number; bots: number; total: number; whatsapp: number }> = {};
    const porSeccion: Record<string, { personas: number; bots: number }> = {};
    const porPais: Record<string, { personas: number; bots: number; total: number }> = {};
    const porRegion: Record<string, { personas: number; bots: number; total: number }> = {};
    const porCiudad: Record<string, { personas: number; bots: number; total: number; lat?: number; lng?: number; pais?: string }> = {};
    const sesionesPersona = new Set<string>();
    const sesionesBot = new Set<string>();
    let pageviewsPersona = 0;
    let pageviewsBot = 0;
    let whatsappPersona = 0;
    let whatsappBot = 0;

    for (const r of rows) {
      const dia = String(r.creado_en || "").slice(0, 10);
      if (!porDia[dia]) porDia[dia] = { personas: 0, bots: 0, total: 0, whatsapp: 0 };
      const bot = Number(r.es_bot) === 1;
      const tipo = String(r.tipo || "");
      const sid = String(r.session_id || "") || `anon-${r.creado_en}`;
      const seccion = String(r.seccion || "otra");
      const pais = String(r.pais || "").toUpperCase();
      const region = String(r.region || "");
      const ciudad = String(r.ciudad || "");

      if (tipo === "pageview") {
        porDia[dia].total += 1;
        if (bot) {
          porDia[dia].bots += 1;
          pageviewsBot += 1;
          sesionesBot.add(sid);
        } else {
          porDia[dia].personas += 1;
          pageviewsPersona += 1;
          sesionesPersona.add(sid);
        }
        if (!porSeccion[seccion]) porSeccion[seccion] = { personas: 0, bots: 0 };
        if (bot) porSeccion[seccion].bots += 1;
        else porSeccion[seccion].personas += 1;

        if (pais) bumpCount(porPais, pais, bot);
        if (pais && region) bumpCount(porRegion, `${pais}-${region}`, bot);
        if (ciudad) {
          const ck = `${ciudad}|${pais || "XX"}`;
          bumpCount(porCiudad, ck, bot);
          const lat = Number(r.lat);
          const lng = Number(r.lng);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            porCiudad[ck].lat = lat;
            porCiudad[ck].lng = lng;
          }
          porCiudad[ck].pais = pais || "";
        }
      }
      if (tipo === "whatsapp") {
        if (bot) whatsappBot += 1;
        else {
          whatsappPersona += 1;
          porDia[dia].whatsapp += 1;
        }
      }
    }

    const maxPorSesion = new Map<string, number>();
    for (const r of rows) {
      if (Number(r.es_bot) === 1) continue;
      if (String(r.tipo) !== "leave" && String(r.tipo) !== "heartbeat") continue;
      const sid = String(r.session_id || "");
      if (!sid) continue;
      const seg = Number(r.segundos || 0);
      if (seg <= 0) continue;
      maxPorSesion.set(sid, Math.max(maxPorSesion.get(sid) || 0, seg));
    }
    const tiempos = [...maxPorSesion.values()].filter((n) => n > 0 && n < 7200);
    const tiempoPromedio = tiempos.length
      ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length)
      : 0;

    const dias = [];
    const cursor = new Date(desde + "T12:00:00");
    const fin = new Date(hasta + "T12:00:00");
    while (cursor <= fin) {
      const keyDia = cursor.toISOString().slice(0, 10);
      dias.push({
        fecha: keyDia,
        ...(porDia[keyDia] || { personas: 0, bots: 0, total: 0, whatsapp: 0 }),
      });
      cursor.setDate(cursor.getDate() + 1);
    }

    const hoy = hoyFecha();
    const inicioSemana = (() => {
      const d = new Date(hoy + "T12:00:00");
      const day = d.getDay();
      const diff = day === 0 ? 6 : day - 1;
      d.setDate(d.getDate() - diff);
      return d.toISOString().slice(0, 10);
    })();
    const inicioMes = hoy.slice(0, 8) + "01";

    const sumRango = (from: string, to: string) => {
      let personas = 0;
      let bots = 0;
      let total = 0;
      let wa = 0;
      for (const d of dias) {
        if (d.fecha < from || d.fecha > to) continue;
        personas += d.personas;
        bots += d.bots;
        total += d.total;
        wa += d.whatsapp;
      }
      return { personas, bots, total, whatsapp: wa };
    };

    // Totales históricos globales (desde el primer pageview), fuera del filtro de fechas.
    const hist = await one(
      `SELECT
         SUM(CASE WHEN es_bot=0 THEN 1 ELSE 0 END) AS personas,
         SUM(CASE WHEN es_bot=1 THEN 1 ELSE 0 END) AS bots,
         COUNT(*) AS total
       FROM web_eventos WHERE tipo='pageview'`,
    );
    const histWa = await one(
      `SELECT SUM(CASE WHEN es_bot=0 THEN 1 ELSE 0 END) AS n
       FROM web_eventos WHERE tipo='whatsapp'`,
    );

    const secciones = Object.entries(porSeccion)
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.personas - a.personas);

    const ciudades = topEntries(porCiudad, 50).map((c) => {
      const [ciudadNom] = String(c.id).split("|");
      return {
        ...c,
        ciudad: ciudadNom,
        pais: (c as { pais?: string }).pais || String(c.id).split("|")[1] || "",
        lat: (c as { lat?: number }).lat ?? null,
        lng: (c as { lng?: number }).lng ?? null,
      };
    });

    const mensaje = await mensajeWhatsAppLead();

    return json({
      ok: true,
      desde,
      hasta,
      historico: {
        primer_registro: primerRegistro,
        ultimo_registro: ultimoRegistro,
        pageviews_personas: Number(hist?.personas || 0),
        pageviews_bots: Number(hist?.bots || 0),
        pageviews_total: Number(hist?.total || 0),
        whatsapp_personas: Number(histWa?.n || 0),
        disponible_desde: primerRegistro,
        nota: primerRegistro
          ? "El conteo propio del sitio arranca desde esta fecha. No hay registros anteriores en la base."
          : "Todavía no hay visitas registradas. El histórico se irá construyendo desde ahora.",
      },
      resumen: {
        pageviews_personas: pageviewsPersona,
        pageviews_bots: pageviewsBot,
        pageviews_total: pageviewsPersona + pageviewsBot,
        sesiones_personas: sesionesPersona.size,
        sesiones_bots: sesionesBot.size,
        whatsapp_personas: whatsappPersona,
        whatsapp_bots: whatsappBot,
        tiempo_promedio_seg: tiempoPromedio,
        hoy: sumRango(hoy, hoy),
        semana: sumRango(inicioSemana, hoy),
        mes: sumRango(inicioMes, hoy),
      },
      por_dia: dias,
      por_seccion: secciones,
      por_pais: topEntries(porPais, 80),
      por_region: topEntries(porRegion, 80),
      por_ciudad: ciudades,
      wa_mensaje: mensaje,
    });
  }

  if (key === "PUT /api/web/config") {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.web", "administracion.empresa")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const mensaje = String(data.wa_mensaje ?? data.mensaje ?? "").trim();
    if (!mensaje || mensaje.length < 8) return err("Escribí un mensaje de lead más completo.");
    if (mensaje.length > 280) return err("El mensaje es demasiado largo (máx. 280).");
    await run(
      "INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
      [WA_CLAVE, mensaje],
    );
    return json({ ok: true, wa_mensaje: mensaje });
  }

  return null;
}
