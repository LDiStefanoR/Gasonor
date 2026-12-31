const ESTADOS = {
  vacio: "Vacío",
  en_planta: "En planta",
  cargado: "Cargado",
  en_cliente: "En cliente",
};

const TIPOS = {
  ALTA: "Alta",
  TRANSALI: "SalidaCL",
  TRANSENT: "EntradaCL",
  PLANSALI: "Salida",
  PLANENTR: "Entrada",
  CARGA: "Carga en empresa",
  BAJA: "Baja",
  EDICION: "Edición",
};

const INFORME_MOV = {
  PLANSALI: "Salida",
  PLANENTR: "Entrada",
  TRANSALI: "SalidaCL",
  TRANSENT: "EntradaCL",
  CARGA: "Carga",
};

const state = {
  config: { empresa: "Gasonor SRL" },
  articulos: [],
  clientes: [],
  usuario: null,
  scanLista: [],
  scanModo: null,
  scanProveedor: null,
  scanCliente: null,
  catalogoSelTodo: false,
  catalogoBulkOpen: false,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = () => $("#app");
let f4Cliente = null;

function fmtFecha(v, corto = true) {
  if (!v) return "";
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return v;
  return corto ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : `${m[3]}/${m[2]}/${m[1]}`;
}

function diasHastaFecha(iso) {
  const s = String(iso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const a = new Date(hoyInput() + "T12:00:00");
  const b = new Date(s + "T12:00:00");
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function hoyInput() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function primerDiaMes() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function fechaOffset(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toast(msg, error = false) {
  const el = $("#toast");
  el.hidden = false;
  el.className = error ? "error" : "";
  el.id = "toast";
  el.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3200);
}

const cargaUi = {
  vis: false,
  lock: false,
  inflight: 0,
  pct: 0,
  titulo: "Cargando",
  texto: "Preparando…",
  timer: 0,
};

function etiquetaCargaRuta(seccion) {
  return ({
    inicio: "Abriendo el inicio",
    cobrar: "Abriendo la caja",
    facturar: "Abriendo facturación",
    ventas: "Abriendo ventas",
    deudas: "Abriendo cuentas corrientes",
    cheques: "Abriendo cheques",
    catalogo: "Abriendo el catálogo",
    clientes: "Abriendo clientes",
    proveedores: "Abriendo proveedores",
    compras: "Abriendo compras",
    caja: "Abriendo configuración de caja",
    comprobante: "Armando el comprobante",
    venta: "Armando el comprobante",
    "recibo-cliente": "Armando el recibo",
    trabajos: "Abriendo trabajos",
  })[seccion] || "Cargando la pantalla";
}

function pintarCarga() {
  const el = $("#carga-overlay");
  if (!el) return;
  el.hidden = !cargaUi.vis;
  if (!cargaUi.vis) return;
  const tit = $("#carga-titulo");
  const paso = $("#carga-paso");
  const pct = $("#carga-pct");
  const bar = $("#carga-bar");
  if (tit) tit.textContent = cargaUi.titulo;
  if (paso) paso.textContent = cargaUi.texto;
  if (pct) pct.textContent = cargaUi.pct + " %";
  if (bar) bar.style.width = cargaUi.pct + "%";
}

function mostrarCarga(titulo, texto, pct) {
  cargaUi.vis = true;
  if (titulo) cargaUi.titulo = titulo;
  if (texto) cargaUi.texto = texto;
  if (pct != null) cargaUi.pct = Math.max(0, Math.min(99, Math.round(pct)));
  pintarCarga();
}

function pasoCarga(texto, pct) {
  if (!cargaUi.vis) mostrarCarga(cargaUi.titulo, texto, pct);
  else {
    if (texto) cargaUi.texto = texto;
    if (pct != null) cargaUi.pct = Math.max(cargaUi.pct, Math.min(99, Math.round(pct)));
    pintarCarga();
  }
}

function ocultarCarga() {
  cargaUi.pct = 100;
  pintarCarga();
  clearTimeout(cargaUi.timer);
  cargaUi.timer = setTimeout(() => {
    cargaUi.vis = false;
    cargaUi.pct = 0;
    cargaUi.texto = "Preparando…";
    pintarCarga();
  }, 160);
}

async function api(path, opts = {}) {
  const method = String(opts.method || "GET").toUpperCase();
  const silent = opts.silent != null ? !!opts.silent : (method === "GET" && !opts.overlay);
  const label = opts.label || "";
  const rest = { ...opts };
  delete rest.silent;
  delete rest.label;
  delete rest.overlay;
  if (!silent) {
    cargaUi.inflight++;
    if (label) pasoCarga(label, Math.min(88, cargaUi.pct + 10));
    if (!cargaUi.vis) {
      clearTimeout(cargaUi.timer);
      cargaUi.timer = setTimeout(() => {
        if (cargaUi.inflight > 0) mostrarCarga(cargaUi.titulo || "Cargando", label || "Consultando el servidor…", Math.max(cargaUi.pct, 15));
      }, 180);
    }
  }
  let res;
  try {
    res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      ...rest,
      body: rest.body ? JSON.stringify(rest.body) : undefined,
    });
  } catch (e) {
    if (!silent) {
      cargaUi.inflight = Math.max(0, cargaUi.inflight - 1);
      if (!cargaUi.inflight && !cargaUi.lock) ocultarCarga();
    }
    const m = String(e && e.message || "");
    throw new Error(
      m === "Failed to fetch" || m === "fetch failed"
        ? "No hay conexión con el servidor."
        : (m || "No hay conexión con el servidor."),
    );
  }
  const data = await res.json().catch(() => ({ ok: false, error: "Respuesta inválida" }));
  if (!silent) {
    cargaUi.inflight = Math.max(0, cargaUi.inflight - 1);
    if (cargaUi.vis) pasoCarga(cargaUi.texto, Math.min(92, cargaUi.pct + 12));
    if (!cargaUi.inflight && !cargaUi.lock) ocultarCarga();
  }
  if (res.status === 401) {
    state.usuario = null;
    mostrarLogin(true);
    throw new Error(data.error || "Debe iniciar sesión");
  }
  if (!res.ok || data.ok === false) throw new Error(data.error || "Error de servidor");
  return data;
}

function rolActual() {
  const r = state.usuario?.rol || "";
  if (r === "despacho_total" || r === "despacho_general") return "despacho";
  return r;
}

function permisosUsuario() {
  return (state.usuario && state.usuario.permisos) || {};
}

function tieneAlgunPermiso(...claves) {
  const p = permisosUsuario();
  return claves.some((c) => !!p[c]);
}

function esAdminPorPermisos() {
  return tieneAlgunPermiso("administracion.usuarios") && tieneAlgunPermiso("administracion.empresa");
}

function puede(...roles) {
  if (!state.usuario) return false;
  const r = rolActual();
  if (r === "admin" || esAdminPorPermisos()) return true;
  return roles.some((need) => {
    if (need === "admin") return esAdminPorPermisos();
    if (need === "despacho") {
      return r === "despacho" || tieneAlgunPermiso("ciclo.escanear_planta", "ciclo.completar", "ciclo.ver");
    }
    if (need === "reparto") {
      return r === "reparto" || tieneAlgunPermiso("logistica.reparto", "logistica.ubicacion", "ciclo.escanear_cliente", "cajas.ordenes_servicio");
    }
    if (need === "cobrador") {
      return r === "cobrador" || tieneAlgunPermiso("cajas.cobrar", "ventas.facturar", "ventas.ver", "cajas.cheques", "cajas.ordenes_servicio");
    }
    return r === need;
  });
}

/** Permiso granular (checkboxes del usuario). */
function puedePermiso(...claves) {
  if (!state.usuario) return false;
  if (rolActual() === "admin" || esAdminPorPermisos()) return true;
  return tieneAlgunPermiso(...claves);
}

function permisosPorPerfilCliente(rol) {
  const r = String(rol || "").toLowerCase();
  const all = [
    "catalogo.ver", "catalogo.crear", "catalogo.editar", "catalogo.eliminar", "catalogo.clientes", "catalogo.proveedores",
    "ciclo.ver", "ciclo.recibir_lleno", "ciclo.enviar_cliente", "ciclo.recibir_vacio", "ciclo.enviar_planta", "ciclo.completar",
    "ciclo.escanear_planta", "ciclo.escanear_cliente",
    "logistica.ver", "logistica.reparto", "logistica.ubicacion", "logistica.prospeccion", "logistica.postulaciones", "logistica.calendario",
    "ventas.ver", "ventas.facturar", "ventas.crear", "ventas.editar", "ventas.anular", "ventas.cae", "ventas.cuentas",
    "cajas.ver", "cajas.cobrar", "cajas.ordenes_servicio", "cajas.cheques", "cajas.config",
    "compras.ver", "compras.factura", "compras.ordenes", "compras.notas", "compras.pagos", "compras.cuentas", "compras.estadisticas",
    "administracion.ver", "administracion.empleados", "administracion.usuarios", "administracion.historial", "administracion.empresa", "administracion.web",
    "info.ver", "info.expedicion", "info.libro_iva",
  ];
  const out = {};
  for (const id of all) out[id] = false;
  const on = (...ids) => { for (const id of ids) out[id] = true; return out; };
  if (r === "admin") { for (const id of all) out[id] = true; return out; }
  if (r === "despacho") return on("catalogo.ver", "ciclo.ver", "ciclo.escanear_planta", "ciclo.completar", "cajas.ver", "cajas.ordenes_servicio");
  if (r === "reparto") return on(
    "ciclo.ver", "ciclo.escanear_cliente",
    "logistica.ver", "logistica.reparto", "logistica.ubicacion",
    "cajas.ver", "cajas.ordenes_servicio",
  );
  if (r === "cobrador") return on(
    "ventas.ver", "ventas.facturar", "ventas.crear", "ventas.editar", "ventas.anular", "ventas.cae", "ventas.cuentas",
    "cajas.ver", "cajas.cobrar", "cajas.ordenes_servicio", "cajas.cheques",
  );
  return out;
}

/** Monitor 4:3 / cuadrado o bajo: menú desplegable (no tapa la pantalla fijo). */
function ajustarMonitorViejo() {
  const s = window.screen;
  if (!s || !s.width || !s.height) return;
  const ratio = s.width / s.height;
  const cuadrado = ratio >= 0.85 && ratio <= 1.45;
  const chico = s.width <= 1700 && s.height <= 1300 && s.height >= 560;
  const bajo = s.height <= 900 || window.innerHeight <= 820;
  const angosto = window.innerWidth <= 1200;
  const viejo = (cuadrado && chico) || bajo || angosto;
  document.documentElement.classList.toggle("monitor-viejo", viejo);
  if (!viejo) cerrarMenuLateral();
}

function cerrarMenuLateral() {
  document.querySelector(".sidebar")?.classList.remove("open");
  document.body.classList.remove("menu-abierto");
}

function toggleMenuLateral() {
  const sb = document.querySelector(".sidebar");
  if (!sb) return;
  const open = sb.classList.toggle("open");
  document.body.classList.toggle("menu-abierto", open);
}

/** Teléfono o tablet. Una PC táctil o una ventana angosta sigue siendo PC. */
function esCelular() {
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile|Opera Mini/i.test(ua);
}

function textoErrorGps(err) {
  if (!window.isSecureContext) {
    return "Entrá por https://" + location.hostname + ":5051 y aceptá el aviso de seguridad. Por http el celular no da el GPS.";
  }
  if (!navigator.geolocation) return "Este navegador no puede tomar la ubicación.";
  const code = err && err.code;
  if (code === 1) return "El celular bloqueó la ubicación. En el navegador, permití la ubicación de este sitio y tocá de nuevo.";
  if (code === 2) return "No se pudo ubicar. Activá el GPS del celular y tocá de nuevo.";
  if (code === 3) return "Tardó demasiado. Salí a un lugar con señal y tocá de nuevo.";
  return (err && err.message) || "No se pudo tomar la ubicación.";
}

const TRACK_UBI_KEY = "gasonor-reparto-track-ubicacion";

function trackingUbicacionActivo() {
  try { return localStorage.getItem(TRACK_UBI_KEY) === "1"; } catch (_) { return false; }
}

function setTrackingUbicacionActivo(on) {
  try { localStorage.setItem(TRACK_UBI_KEY, on ? "1" : "0"); } catch (_) { /* ignore */ }
}

function ponerEstadoGps(texto, malo, manual) {
  const el = $("#estado-ubicacion");
  if (el) el.textContent = texto;
  // Silencioso en envíos automáticos: solo avisar si el chofer lo activó a mano y falló.
  if (malo && manual) toast(texto, true);
}

function detenerTrackingUbicacion() {
  if (state._trackTimer) {
    clearInterval(state._trackTimer);
    state._trackTimer = null;
  }
}

function pedirUbicacion(manual) {
  if (rolActual() !== "reparto") return;
  if (!manual && !trackingUbicacionActivo()) return;
  if (!window.isSecureContext || !navigator.geolocation) {
    ponerEstadoGps(textoErrorGps(), true, !!manual);
    return;
  }
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      await api("/api/reparto/tracking", {
          method: "POST",
          silent: true,
          body: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            precision: Math.round(pos.coords.accuracy || 0),
          },
        });
      const d = new Date();
      const p = (n) => String(n).padStart(2, "0");
      ponerEstadoGps("Último envío " + p(d.getHours()) + ":" + p(d.getMinutes()) + " (sin aviso)", false, !!manual);
      if (trackingUbicacionActivo() && !state._trackTimer) {
        state._trackTimer = setInterval(() => pedirUbicacion(false), 60000);
      }
    } catch (err) {
      ponerEstadoGps(err.message || "No se pudo guardar", true, !!manual);
    }
  }, (err) => ponerEstadoGps(textoErrorGps(err), true, !!manual), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
}

function seguirRepartidor() {
  if (rolActual() !== "reparto") return;
  if (!state._usoEnviado) {
    state._usoEnviado = true;
    api("/api/reparto/tracking", { method: "POST", body: { uso: 1 }, silent: true }).catch(() => {});
  }
  // La ubicación solo corre si el chofer la activó en Configuración.
  if (trackingUbicacionActivo()) pedirUbicacion(false);
  else detenerTrackingUbicacion();
}

function limpiarMapaReparto() {
  if (state._mapaTimer) {
    clearInterval(state._mapaTimer);
    state._mapaTimer = null;
  }
  if (state._mapaLeaflet) {
    state._mapaLeaflet.remove();
    state._mapaLeaflet = null;
  }
}

function cargarLeaflet() {
  if (window.L) return Promise.resolve();
  if (!document.querySelector("link[data-leaflet]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    link.dataset.leaflet = "1";
    document.head.appendChild(link);
  }
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar el mapa"));
    document.head.appendChild(s);
  });
}

function dibujarRecorrido(map, chofer, fecha) {
  if (state._capaRec) {
    map.removeLayer(state._capaRec);
    state._capaRec = null;
  }
  const capa = L.layerGroup();
  const puntos = chofer?.puntos || [];
  const linea = puntos.map((p) => [Number(p.lat), Number(p.lng)]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (linea.length >= 2) {
    L.polyline(linea, { color: "#1f6b4a", weight: 5, opacity: 0.9 }).addTo(capa);
  }
  if (linea.length) {
    const ini = puntos[0];
    L.circleMarker(linea[0], { radius: 8, color: "#1f6b4a", fillColor: "#b7e4a8", fillOpacity: 1, weight: 2 })
      .bindPopup(`Inicio ${esc(String(ini.registrado_en || "").slice(11, 16))}`)
      .addTo(capa);
    const fin = puntos[puntos.length - 1];
    L.circleMarker(linea[linea.length - 1], { radius: 10, color: "#9a3412", fillColor: "#f4a261", fillOpacity: 1, weight: 2 })
      .bindPopup(`Último punto del recorrido ${esc(String(fin.registrado_en || "").slice(11, 16))}`)
      .addTo(capa);
  }
  const u = chofer?.ultimo;
  const ultimoEsDelDia = u && String(u.registrado_en || "").slice(0, 10) === String(fecha || "");
  if (u && !ultimoEsDelDia && Number.isFinite(Number(u.lat)) && Number.isFinite(Number(u.lng))) {
    L.circleMarker([Number(u.lat), Number(u.lng)], { radius: 11, color: "#1d4e89", fillColor: "#7eb6ff", fillOpacity: 1, weight: 2 })
      .bindPopup(`Última ubicación ${esc(fmtFecha(u.registrado_en))} ${esc(String(u.registrado_en).slice(11, 16))}`)
      .addTo(capa);
  }
  capa.addTo(map);
  state._capaRec = capa;
  const bounds = linea.slice();
  if (u && Number.isFinite(Number(u.lat)) && Number.isFinite(Number(u.lng))) bounds.push([Number(u.lat), Number(u.lng)]);
  if (bounds.length === 1) map.setView(bounds[0], 16);
  else if (bounds.length > 1) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
  else map.setView([-32.946, -60.65], 12);
}

async function vistaRepartoMapa(params) {
  setNav("reparto");
  const gen = (state._mapaGen = (state._mapaGen || 0) + 1);
  const fecha0 = params.get("fecha") || hoyInput();
  const chofer0 = params.get("chofer") || "";
  let data = await api("/api/reparto/tracking?fecha=" + encodeURIComponent(fecha0));
  if (gen !== state._mapaGen) return;
  const lista = data.choferes || [];
  const elegido = String(chofer0 || (lista[0] && lista[0].id) || "");
  app().innerHTML = `
    <p><a href="#/reparto">← Repartos</a></p>
    <h1>Recorrido del chofer</h1>
    <p class="lead">La línea es el camino del día. El punto naranja es el último del recorrido. Si la última vez que abrió la app fue otro día, se marca en azul.</p>
    <form id="form-mapa" class="toolbar">
      <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${esc(data.fecha || fecha0)}"></div>
      <div class="field"><label>Chofer</label>
        <select name="chofer">${lista.map((c) => `<option value="${c.id}" ${String(c.id) === elegido ? "selected" : ""}>${esc(c.nombre)}</option>`).join("") || `<option value="">Sin choferes</option>`}</select>
      </div>
      <button class="btn" type="submit">Ver</button>
    </form>
    <div id="mapa-info" class="card" style="margin-bottom:12px"></div>
    <div id="mapa-recorrido"></div>`;
  $("#form-mapa").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    location.hash = `#/reparto/mapa?fecha=${encodeURIComponent(fd.get("fecha") || hoyInput())}&chofer=${encodeURIComponent(fd.get("chofer") || "")}`;
  };
  const info = (chofer) => {
    const box = $("#mapa-info");
    if (!box) return;
    if (!chofer) {
      box.innerHTML = `<p class="empty">No hay usuarios con rol reparto.</p>`;
      return;
    }
    const u = chofer.ultimo;
    const n = Number(chofer.n || 0);
    const mapa = u ? `https://www.google.com/maps?q=${encodeURIComponent(u.lat + "," + u.lng)}` : "";
    box.innerHTML = `
      <strong>${esc(chofer.nombre)}</strong>
      <p class="lead" style="margin:6px 0">${chofer.uso
        ? `Abrió la app: ${esc(fmtFecha(chofer.uso.registrado_en))} ${esc(String(chofer.uso.registrado_en).slice(11, 16))}`
        : "Todavía no abrió la app en este programa."}</p>
      <p class="lead" style="margin:6px 0">${u
        ? `Última ubicación: ${esc(fmtFecha(u.registrado_en))} ${esc(String(u.registrado_en).slice(11, 16))}`
        : "Sin posición. En el celular tiene que entrar por https, puerto 5051, y tocar Activar mi ubicación."}</p>
      <p class="lead" style="margin:0">${n ? `${n} punto${n === 1 ? "" : "s"} en el recorrido de este día.` : "Sin recorrido en esta fecha."} Se actualiza solo.</p>
      ${mapa ? `<p><a class="btn secondary" href="${esc(mapa)}" target="_blank" rel="noopener">Abrir última ubicación en Maps</a></p>` : ""}`;
  };
  await cargarLeaflet();
  if (gen !== state._mapaGen) return;
  const el = $("#mapa-recorrido");
  if (!el || !window.L) return;
  state._mapaLeaflet = L.map(el).setView([-32.946, -60.65], 12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  }).addTo(state._mapaLeaflet);
  const pintar = async () => {
    const fd = new FormData($("#form-mapa"));
    const fecha = fd.get("fecha") || fecha0;
    const fresco = await api("/api/reparto/tracking?fecha=" + encodeURIComponent(fecha));
    data = fresco;
    const id = String(fd.get("chofer") || elegido);
    const chofer = (fresco.choferes || []).find((c) => String(c.id) === id) || (fresco.choferes || [])[0];
    info(chofer);
    if (state._mapaLeaflet) dibujarRecorrido(state._mapaLeaflet, chofer, fresco.fecha);
  };
  await pintar();
  setTimeout(() => state._mapaLeaflet && state._mapaLeaflet.invalidateSize(), 200);
  if (gen !== state._mapaGen) return;
  state._mapaTimer = setInterval(() => pintar().catch(() => {}), 25000);
}

function rutaSoloCelular(seccion, parts) {
  if (seccion === "planta" && parts && parts[1] === "completar") return false;
  // El administrador arma la hoja en la PC. El chofer la ejecuta en el celular.
  if (seccion === "reparto") return false;
  return ["planta", "cliente", "envios"].includes(seccion);
}

function etiquetaRol(rol) {
  return ({
    admin: "Administrador",
    despacho: "Despacho",
    despacho_total: "Despacho",
    despacho_general: "Despacho",
    reparto: "Reparto",
    cobrador: "Cobrador",
  })[rol] || rol;
}

function aplicarPermisos() {
  const rol = rolActual();
  const movil = esCelular();
  const tieneMapa = !!(state.usuario && state.usuario.permisos && typeof state.usuario.permisos === "object");
  document.body.classList.toggle("modo-cobrador", rol === "cobrador");
  document.body.classList.toggle("modo-despacho", rol === "despacho");
  document.body.classList.toggle("modo-reparto", rol === "reparto");
  document.body.classList.toggle("es-celular", movil);
  document.body.classList.toggle("es-pc", !movil);
  const busq = $("#busqueda-global");
  if (busq) {
    busq.hidden = !(puedePermiso("catalogo.ver", "ciclo.ver", "administracion.ver", "info.ver") || rol === "admin");
    if (!tieneMapa) busq.hidden = rol === "cobrador" || rol === "despacho" || rol === "reparto";
  }
  document.querySelectorAll(".sidebar nav a").forEach((el) => {
    if (el.dataset.soloCelular === "1" && !movil) {
      el.style.display = "none";
      return;
    }
    if (el.dataset.soloPc === "1" && movil) {
      el.style.display = "none";
      return;
    }
    if (el.dataset.perm && tieneMapa) {
      el.style.display = puedePermiso(el.dataset.perm) ? "" : "none";
      return;
    }
    if (!el.dataset.roles) {
      el.style.display = rol === "cobrador" ? "none" : "";
      return;
    }
    const needed = el.dataset.roles.split(",").map((s) => s.trim());
    el.style.display = needed.some((n) => puede(n)) ? "" : "none";
  });
  document.querySelectorAll("[data-nav-group]").forEach((g) => {
    const visibles = [...g.querySelectorAll("a")].some((a) => a.style.display !== "none");
    g.hidden = !visibles;
  });
  wireNavAcordeon();
  const quien = $("#quien");
  if (quien && state.usuario) quien.textContent = state.usuario.nombre;
}

function mostrarLogin(ver) {
  const el = $("#login-screen");
  if (el) el.hidden = !ver;
}

function badge(estado) {
  return `<span class="badge ${esc(estado)}">${esc(ESTADOS[estado] || estado)}</span>`;
}

function guardarNavAcordeon(g, abierto) {
  const key = g?.dataset?.acordeon;
  if (!key) return;
  try { localStorage.setItem("gasonor-nav-" + key, abierto ? "1" : "0"); } catch (_) { /* ignore */ }
}

function cerrarNavAcordeon(g) {
  if (!g) return;
  g.classList.remove("open");
  guardarNavAcordeon(g, false);
  g.querySelectorAll(".nav-group.acordeon.open").forEach((hijo) => {
    hijo.classList.remove("open");
    guardarNavAcordeon(hijo, false);
  });
}

function abrirNavAcordeon(g) {
  if (!g) return;
  const padre = g.parentElement;
  if (padre) {
    padre.querySelectorAll(":scope > .nav-group.acordeon").forEach((otro) => {
      if (otro !== g) cerrarNavAcordeon(otro);
    });
  }
  g.classList.add("open");
  guardarNavAcordeon(g, true);
}

function wireNavAcordeon() {
  const nav = document.querySelector(".sidebar nav");
  if (nav && !nav.dataset.acordeonOk) {
    nav.dataset.acordeonOk = "1";
    nav.addEventListener("click", (e) => {
      const btn = e.target.closest(".nav-group.acordeon > .nav-label");
      if (!btn) return;
      e.preventDefault();
      const g = btn.closest(".nav-group");
      if (g.classList.contains("open")) cerrarNavAcordeon(g);
      else abrirNavAcordeon(g);
    });
  }
}

function setNav(name) {
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === name;
    a.classList.toggle("active", on);
    if (on) {
      const cadena = [];
      let g = a.closest(".nav-group.acordeon");
      while (g) {
        cadena.push(g);
        g = g.parentElement ? g.parentElement.closest(".nav-group.acordeon") : null;
      }
      cadena.reverse().forEach((grupo) => abrirNavAcordeon(grupo));
    }
  });
}

function selectedIds(root = document) {
  return [...new Set([...root.querySelectorAll("input[name='tubo']:checked")].map((i) => Number(i.value)))];
}

async function cargarCatalogos() {
  const cfg = await api("/api/config", { silent: true, label: "Leyendo configuración" }).catch(() => ({ config: state.config || {} }));
  state.config = cfg.config || state.config || {};
  state.articulos = state.articulos || [];
  state.clientes = state.clientes || [];
  $("#brand-name").textContent = state.config.empresa || "Gasonor SRL";
  const ver = $("#brand-ver");
  if (ver && state.config.app_version_label) ver.textContent = state.config.app_version_label;
  aplicarPermisos();
  actualizarBadgeVentas();
  actualizarBadgeOrdenesServicio();
}

function optsArticulos(selected) {
  return state.articulos
    .filter((a) => a.es_tubo)
    .slice(0, 400)
    .map((a) => `<option value="${a.id}" ${String(a.id) === String(selected) ? "selected" : ""}>${esc(a.codigo)} — ${esc(a.descripcion)}</option>`)
    .join("");
}

function htmlBuscaArticulo(art) {
  art = art || {};
  const label = art.codigo ? `${art.codigo}${art.descripcion ? " — " + art.descripcion : ""}` : "";
  return `
    <div class="field full">
      <label>Artículo (código nuestro)</label>
      <div class="cli-suggest">
        <input id="art-busca" value="${esc(label)}" placeholder="Escribí el código del artículo…" autocomplete="off">
        <input type="hidden" name="articulo_id" id="art-id" value="${esc(art.id || "")}">
        <ul id="art-lista" hidden></ul>
      </div>
      <small class="hint">Escribí el código de Gasonor y elegí el artículo. El código del proveedor no asigna el artículo.</small>
    </div>`;
}

function bindBuscaArticulo() {
  const input = $("#art-busca");
  const hidden = $("#art-id");
  const ul = $("#art-lista");
  if (!input || !hidden || !ul) return;
  let timer;
  let rows = [];
  input.oninput = () => {
    hidden.value = "";
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 1) { ul.hidden = true; ul.innerHTML = ""; return; }
      try {
        const data = await api("/api/articulos?tipo=tubo&q=" + encodeURIComponent(q));
        rows = (data.articulos || []).slice(0, 20);
        ul.innerHTML = rows.length
          ? rows.map((a) => `<li data-id="${a.id}"><strong class="mono">${esc(a.codigo)}</strong> · ${esc(a.descripcion || "")}${a.capacidad ? ` · ${esc(a.capacidad)}` : ""}</li>`).join("")
          : `<li>Sin artículos con ese código</li>`;
        ul.hidden = false;
        ul.querySelectorAll("li[data-id]").forEach((li) => {
          li.onclick = () => {
            const a = rows.find((x) => String(x.id) === li.dataset.id);
            hidden.value = li.dataset.id;
            input.value = a ? `${a.codigo}${a.descripcion ? " — " + a.descripcion : ""}` : (li.textContent || "");
            ul.hidden = true;
          };
        });
      } catch (err) { toast(err.message, true); }
    }, 200);
  };
}

function optsClientes(selected) {
  return state.clientes
    .map((c) => `<option value="${c.id}" ${String(c.id) === String(selected) ? "selected" : ""}>${esc(c.nombre)}</option>`)
    .join("");
}

function optsProveedores(provs, selected) {
  return (provs || [])
    .map((p) => `<option value="${p.id}" ${String(p.id) === String(selected) ? "selected" : ""}>${esc(p.nombre)}</option>`)
    .join("");
}

function bindBusquedaClienteSimple(buscaId, idHidden, listaId) {
  const input = $(buscaId);
  const hidden = $(idHidden);
  const ul = $(listaId);
  if (!input || !hidden || !ul) return;
  let timer;
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = input.value.trim();
      if (q.length < 2) { ul.hidden = true; ul.innerHTML = ""; return; }
      try {
        const data = await api("/api/clientes?q=" + encodeURIComponent(q));
        const rows = (data.clientes || []).slice(0, 20);
        ul.innerHTML = rows.length
          ? rows.map((c) => `<li data-id="${c.id}">${esc(c.nombre)}${c.direccion ? ` · <small>${esc(c.direccion)}</small>` : ""}</li>`).join("")
          : `<li class="empty-li">Sin coincidencias</li>`;
        ul.hidden = false;
        ul.querySelectorAll("li[data-id]").forEach((li) => {
          li.onclick = () => {
            hidden.value = li.dataset.id;
            const c = rows.find((x) => String(x.id) === li.dataset.id);
            input.value = c?.nombre || li.textContent || "";
            ul.hidden = true;
          };
        });
      } catch (_) { /* ok */ }
    }, 200);
  };
}

/** Búsqueda en vivo de clientes: nombre + CUIT + dirección (destacada). */
function htmlBusquedaCliente(pref = "bc") {
  return `
    <div class="cliente-busca" data-cli-pref="${pref}">
      <div class="toolbar cliente-busca-bar">
        <div class="field"><label>Nombre</label>
          <input id="${pref}-nombre" placeholder="Escribí el nombre…" autocomplete="off">
        </div>
        <div class="field"><label>CUIT</label>
          <input id="${pref}-cuit" placeholder="20-…" autocomplete="off">
        </div>
        <div class="field field-dir"><label>Dirección</label>
          <input id="${pref}-dir" placeholder="Calle, barrio, localidad…" autocomplete="off">
        </div>
      </div>
      <input type="hidden" name="cliente_id" id="${pref}-id" value="">
      <div id="${pref}-elegido" class="cli-elegido" hidden></div>
      <ul id="${pref}-lista" class="cli-live-list" hidden></ul>
    </div>`;
}

function bindBusquedaCliente(pref = "bc", { required = true, onSelect = null, extraParams = null } = {}) {
  const elNombre = $(`#${pref}-nombre`);
  const elCuit = $(`#${pref}-cuit`);
  const elDir = $(`#${pref}-dir`);
  const elId = $(`#${pref}-id`);
  const elLista = $(`#${pref}-lista`);
  const elElegido = $(`#${pref}-elegido`);
  if (!elNombre || !elLista) return;
  let timer;
  const pintarElegido = (c) => {
    if (!c) {
      elElegido.hidden = true;
      elElegido.innerHTML = "";
      return;
    }
    elElegido.hidden = false;
    elElegido.innerHTML = `<strong>${esc(c.nombre)}</strong>
      <span>${esc(c.cuit || "Sin CUIT")}</span>
      <span class="cli-dir">${esc(c.direccion || "Sin dirección")}</span>
      <button type="button" class="btn ghost" id="${pref}-clear">Cambiar</button>`;
    $(`#${pref}-clear`).onclick = () => {
      elId.value = "";
      pintarElegido(null);
      elNombre.focus();
      buscar();
    };
  };
  const buscar = async () => {
    const nombre = (elNombre.value || "").trim();
    const cuit = (elCuit.value || "").trim();
    const direccion = (elDir.value || "").trim();
    if (elId.value && !nombre && !cuit && !direccion) return;
    if (!nombre && !cuit && !direccion) {
      elLista.hidden = true;
      elLista.innerHTML = "";
      return;
    }
    const qs = new URLSearchParams();
    if (nombre) qs.set("q", nombre);
    if (cuit) qs.set("cuit", cuit);
    if (direccion) qs.set("direccion", direccion);
    if (extraParams && typeof extraParams === "object") {
      Object.entries(extraParams).forEach(([k, v]) => {
        if (v != null && v !== "") qs.set(k, String(v));
      });
    }
    const data = await api("/api/clientes?" + qs.toString());
    const rows = (data.clientes || []).slice(0, 25);
    elLista.innerHTML = rows.length
      ? rows.map((c) => `
        <li data-id="${c.id}">
          <strong>${esc(c.nombre)}</strong>
          <small>${esc(c.cuit || "—")}${c.tubos != null ? ` · ${Number(c.tubos)} tubo(s)` : ""}</small>
          <span class="cli-dir">${esc(c.direccion || "—")}</span>
        </li>`).join("")
      : `<li class="empty-li">Sin coincidencias</li>`;
    elLista.hidden = false;
    elLista.querySelectorAll("li[data-id]").forEach((li) => {
      li.onclick = () => {
        const c = rows.find((x) => String(x.id) === li.dataset.id);
        elId.value = li.dataset.id;
        elLista.hidden = true;
        if (c) {
          elNombre.value = c.nombre || "";
          elCuit.value = c.cuit || "";
          elDir.value = c.direccion || "";
          pintarElegido(c);
        }
        if (onSelect) onSelect(c);
      };
    });
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => buscar().catch((e) => toast(e.message, true)), 180);
  };
  [elNombre, elCuit, elDir].forEach((inp) => {
    if (inp) inp.oninput = schedule;
  });
  return {
    getId: () => elId.value,
    required,
  };
}

function tablaTubos(tubos, { check = false, extra = "" } = {}) {
  if (!tubos.length) return `<p class="empty">No hay tubos para mostrar.</p>`;
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            ${check ? "<th></th>" : ""}
            <th>Número</th><th>Artículo</th><th>Descripción</th>
            <th>Estado</th><th>Propiedad</th><th>Cliente</th><th>Lote</th><th>Vto.</th>${extra}
          </tr>
        </thead>
        <tbody>
          ${tubos.map((t) => `
            <tr>
              ${check ? `<td><input type="checkbox" name="tubo" value="${t.id}"></td>` : ""}
              <td class="mono"><a href="#/tubo/${t.id}">${esc(t.numero)}</a></td>
              <td class="mono">${esc(t.articulo_codigo)}</td>
              <td>${esc(t.articulo_descripcion)}</td>
              <td>${badge(t.estado)}</td>
              <td><span class="badge ${t.propiedad === "cliente" ? "cliente" : "empresa"}">${t.propiedad === "cliente" ? "Cliente" : "Empresa"}</span></td>
              <td>${esc(t.cliente_nombre || "—")}</td>
              <td class="mono">${esc(t.lote || "—")}</td>
              <td class="mono">${fmtFecha(t.fecha_vto)}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

async function vistaInicio() {
  setNav("inicio");
  if (state.usuario?.rol === "reparto") {
    const data = await api("/api/repartos");
    const hoy = hoyInput();
    const lista = data.repartos || [];
    const deHoy = lista.filter((r) => String(r.fecha || "").slice(0, 10) === hoy);
    let hechas = 0;
    let total = 0;
    deHoy.forEach((r) => {
      hechas += Number(r.paradas_hechas || 0);
      total += Number(r.paradas_total || 0);
    });
    const pendientes = Math.max(0, total - hechas);
    const verId = deHoy[0]?.id;
    const saludo = (() => {
      const h = new Date().getHours();
      if (h < 12) return "Buenos días";
      if (h < 19) return "Buenas tardes";
      return "Buenas noches";
    })();
    app().innerHTML = `
      <h1>${saludo}, ${esc(state.usuario.nombre)}</h1>
      <p class="lead">Tu ruta de hoy.</p>
      <div class="grid stats reparto-inicio-stats">
        <div class="card stat vacio"><div class="n">${pendientes}</div><small>Lugares pendientes</small></div>
        <div class="card stat cargado"><div class="n">${hechas}</div><small>Hechos</small></div>
        <div class="card stat total"><div class="n">${total}</div><small>Paradas de hoy</small></div>
      </div>
      <div class="quick-row no-print">
        <a class="quick" style="background:#2b5d8a;grid-column:1/-1" href="${verId ? `#/reparto?ver=${verId}` : "#/reparto"}">
          ${verId ? "Abrir tareas de hoy" : "Ver el reparto de hoy"}
        </a>
      </div>
      <div class="card" style="margin-top:12px">
        <h3>Hoy</h3>
        ${deHoy.length ? deHoy.map((r) => {
          const av = avanceReparto(r);
          return `<p><a href="#/reparto?ver=${r.id}">${fmtFecha(r.fecha)} · ${Number(r.paradas_hechas || 0)}/${Number(r.paradas_total || 0)} paradas</a>
            <span class="badge ${av.clase}">${esc(av.texto)}</span></p>`;
        }).join("") : "<p class='empty'>Hoy no tenés tareas asignadas.</p>"}
      </div>
      <p class="lead" style="margin-top:14px"><a href="#/reparto/ubicacion">Configuración de ubicación</a></p>`;
    return;
  }
  if (rolActual() === "despacho") {
    app().innerHTML = `
      <h1>Hola, ${esc(state.usuario.nombre)}</h1>
      <p class="lead">Escaneá en el celular. Despacho y recepción quedan listos para que administración los complete en la PC.</p>
      <div class="quick-row no-print">
        <a class="quick green" href="#/planta/despacho">Despacho a planta</a>
        <a class="quick red" href="#/planta/recepcion">Recepción de planta</a>
      </div>`;
    return;
  }
  const r = await api("/api/resumen");
  const t = r.totales;
  const esAdmin = rolActual() === "admin";
  let pendientes = [];
  let brutoVenta = 0;
  let brutoCompra = 0;
  let paraFacturar = { n: 0, importe: 0 };
  let deudasPorVencer = [];
  let chequesPorVencer = [];
  if (esAdmin) {
    const desdeMes = primerDiaMes();
    const hastaHoy = hoyInput();
    const [docs, caja, compras, deudas, cheques] = await Promise.all([
      api("/api/planta/documentos?estado=borrador").catch(() => ({ documentos: [] })),
      api("/api/caja/ventas?desde=" + desdeMes + "&hasta=" + hastaHoy).catch(() => ({ resumen: {} })),
      api("/api/compras/resumen").catch(() => ({ total_mes: 0 })),
      api("/api/caja/deudas").catch(() => ({ deudas: [] })),
      api("/api/caja/cheques?estado=en_cartera").catch(() => ({ cheques: [] })),
    ]);
    pendientes = docs.documentos || [];
    brutoVenta = Number((caja.resumen || {}).ventas || 0);
    brutoCompra = Number(compras.total_mes || 0);
    paraFacturar = {
      n: Number((caja.resumen || {}).pendientes_total || 0),
      importe: Number((caja.resumen || {}).pendientes_importe || 0),
    };
    deudasPorVencer = (deudas.deudas || []).filter((d) => Number(d.dias) >= 20).slice(0, 4);
    chequesPorVencer = (cheques.cheques || []).filter((c) => {
      const dias = diasHastaFecha(c.fecha_pago);
      return dias != null && dias <= 7;
    }).slice(0, 4);
  }
    app().innerHTML = `
    <div class="quick-row no-print">
      ${esCelular() && puede("admin") ? `
        <a class="quick green" href="#/planta/despacho">Despacho a planta</a>
        <a class="quick red" href="#/planta/recepcion">Recepción (escanear)</a>
        <a class="quick green" href="#/cliente/despacho">Despacho a cliente</a>
        <a class="quick red" href="#/cliente/recepcion">Recepción de cliente</a>
      ` : ""}
      ${esCelular() && puede("admin", "reparto") ? `<a class="quick" style="background:#2b5d8a;grid-column:1/-1" href="#/reparto">Reparto del día</a>` : ""}
      ${esCelular() && (rolActual() === "admin" || rolActual() === "cobrador") ? `
        <a class="quick" style="background:#8a5a12" href="#/facturar">Nueva factura</a>
        <a class="quick" style="background:#9b2c2c" href="#/deudas">Deudas</a>
        <a class="quick" style="background:#2b5d8a" href="#/cheques">Cheques</a>
        <a class="quick" style="background:#24483e" href="#/ventas">🧾 Ventas</a>
        <a class="quick" style="background:#1a3a32;grid-column:1/-1" href="#/cobrar">Cobrar</a>
      ` : ""}
    </div>
    ${esAdmin ? `
      <div class="inicio-alertas">
        ${""}
        ${deudasPorVencer.length || chequesPorVencer.length ? `<a class="banner-fact banner-deuda" href="${chequesPorVencer.length && !deudasPorVencer.length ? "#/cheques?estado=en_cartera" : "#/deudas"}">
          ${deudasPorVencer.map((d) => `${esc(d.cliente_nombre)} · ${money(d.saldo)} · hace ${esc(d.dias)} días`).join(" · ")}
          ${deudasPorVencer.length && chequesPorVencer.length ? "<br>" : ""}
          ${chequesPorVencer.map((c) => {
            const dias = diasHastaFecha(c.fecha_pago);
            const cuando = dias < 0 ? `vencido hace ${Math.abs(dias)} días` : dias === 0 ? "vence hoy" : `vence en ${dias} días`;
            return `Cheque ${esc(c.numero)} · ${money(c.monto)} · ${cuando}`;
          }).join(" · ")}
        </a>` : ""}
        ${pendientes.length ? `<a class="banner-fact" href="#/planta/completar">${pendientes.length} despacho${pendientes.length === 1 ? "" : "s"} o recepción${pendientes.length === 1 ? "" : "es"} por completar</a>` : ""}
      </div>
      <div class="toolbar no-print">
        <a class="btn copper" href="#/reparto/nuevo">Preparar reparto del día</a>
        <button type="button" class="btn secondary" id="btn-novedades">📰 Novedades</button>
      </div>
      <div class="grid bruto-mes">
        <a class="card stat cargado" href="#/ventas?desde=${primerDiaMes()}&hasta=${hoyInput()}">
          <small>Bruto de venta del mes</small>
          <div class="n">${money(brutoVenta)}</div>
        </a>
        <a class="card stat en_planta" href="#/compras">
          <small>Bruto de compras del mes</small>
          <div class="n">${money(brutoCompra)}</div>
        </a>
      </div>
    ` : (puede("admin") ? `<div class="toolbar no-print"><button type="button" class="btn secondary" id="btn-novedades">📰 Novedades</button></div>` : "")}
    <h1>Dónde están los tubos</h1>
    <p class="lead">Gasonor SRL — rotación de cilindros. Los artículos genéricos no entran en estos marcadores.</p>
    <div class="ciclo">
      <b>Vacío en empresa</b> → <b>Cargado en empresa</b> → <b>Despacho a cliente</b> → retorno → vacío
    </div>
    <div class="grid stats">
      <a class="card stat vacio" href="#/catalogo?tipo=tubo&estado=vacio"><div class="n">${t.vacio || 0}</div><small>Tubos vacíos</small></a>
      <a class="card stat cargado" href="#/catalogo?tipo=tubo&estado=cargado"><div class="n">${t.cargado || 0}</div><small>Tubos cargados</small></a>
      <a class="card stat en_planta" href="#/catalogo?tipo=tubo&estado=en_planta"><div class="n">${t.en_planta || 0}</div><small>En planta (todos los proveedores)</small></a>
      <a class="card stat en_cliente" href="#/catalogo?tipo=tubo&propiedad=empresa&estado=en_cliente"><div class="n">${t.gn_en_cliente || 0}</div><small>Tubos GN en clientes</small></a>
      <a class="card stat total" href="#/catalogo?tipo=generico"><div class="n">${t.genericos || 0}</div><small>Artículos genéricos</small></a>
    </div>
    <p class="lead">Rotación: ${t.total || 0} tubos · ${t.prop_empresa || 0} de Gasonor · ${t.prop_cliente || 0} de clientes.</p>
    <div class="grid two" style="margin-top:16px">
      <div class="card">
        <h3>Últimos movimientos</h3>
        ${r.recientes.length ? `
        <table>
          <thead><tr><th>Fecha</th><th>Movim.</th><th>Número</th><th>Destino / origen</th></tr></thead>
          <tbody>
            ${r.recientes.map((m) => `
              <tr>
                <td class="mono">${fmtFecha(m.fecha)}</td>
                <td>${esc(TIPOS[m.tipo] || m.tipo)}</td>
                <td class="mono">${esc(m.numero)}</td>
                <td>${esc(m.cliente_nombre || "—")}</td>
              </tr>`).join("")}
          </tbody>
        </table>` : `<p class="empty">Todavía no hay movimientos.</p>`}
      </div>
      <div class="card">
        <h3>Clientes con tubos</h3>
        ${r.por_cliente.length ? `
        <table>
          <thead><tr><th>Cliente</th><th>Tubos</th></tr></thead>
          <tbody>
            ${r.por_cliente.map((c) => `
              <tr>
                <td><a href="#/clientes/${c.id}">${esc(c.nombre)}</a></td>
                <td class="mono">${c.cantidad}</td>
              </tr>`).join("")}
          </tbody>
        </table>` : `<p class="empty">Ningún cliente tiene tubos ahora.</p>`}
        <h3 style="margin-top:22px">Próximos vencimientos</h3>
        ${r.proximos_vto.length ? `
        <table>
          <thead><tr><th>Número</th><th>Lote</th><th>Vto.</th></tr></thead>
          <tbody>
            ${r.proximos_vto.map((x) => `
              <tr>
                <td class="mono"><a href="#/tubo/${x.id}">${esc(x.numero)}</a></td>
                <td class="mono">${esc(x.lote || "—")}</td>
                <td class="mono">${fmtFecha(x.fecha_vto)}</td>
              </tr>`).join("")}
          </tbody>
        </table>` : `<p class="empty">Sin fechas de vencimiento cargadas.</p>`}
      </div>
    </div>`;
  const btnNov = $("#btn-novedades");
  if (btnNov) {
    btnNov.onclick = () => abrirNovedades(false).catch((e) => toast(e.message, true));
    abrirNovedades(true).catch(() => {});
  }
}

async function abrirNovedades(soloSiPendiente) {
  const data = await api("/api/novedades", { silent: true });
  const lista = data.novedades || [];
  if (!lista.length) return;
  if (soloSiPendiente) {
    if (!data.pendiente || parseHash().path !== "inicio" || document.querySelector(".modal-back")) return;
  }
  const item = (n, i) => `
    <details class="nov-item" ${i === 0 ? "open" : ""}>
      <summary>
        <span class="nov-ver">Beta ${esc(n.version)}</span>
        <strong>${esc(n.titulo)}</strong>
        <small>${esc(fmtFecha(n.fecha))}</small>
      </summary>
      <ul>${(n.cambios || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    </details>`;
  abrirModal(`
    <h2>Novedades${soloSiPendiente ? " · Beta " + esc(data.ultima) : " del sistema"}</h2>
    <p class="lead">${soloSiPendiente ? "Estos son los cambios de la última actualización." : "Historial de cambios de cada versión."}</p>
    <div class="nov-lista">${(soloSiPendiente ? lista.slice(0, 1) : lista).map(item).join("")}</div>
    ${soloSiPendiente && lista.length > 1 ? `<button type="button" class="btn secondary" id="btn-nov-todo">Ver historial completo</button>` : ""}`);
  document.querySelector(".modal")?.classList.add("nov-modal");
  $("#btn-nov-todo")?.addEventListener("click", () => {
    $(".nov-lista").innerHTML = lista.map(item).join("");
    $("#btn-nov-todo").remove();
  });
  if (data.pendiente) api("/api/novedades/vistas", { method: "POST", body: {}, silent: true }).catch(() => {});
}

async function vistaTubos(params) {
  return vistaCatalogo(params);
}

function codProvItem(it) {
  if (it.kind === "generico") return it.codigo_proveedor || "—";
  return it.codigo_proveedor || it.articulo_codigo_proveedor || "—";
}

function marcaRetener(v, tuboId) {
  if (!Number(v)) return "";
  const href = tuboId ? `#/tubo/${tuboId}` : "";
  return href
    ? `<a class="retener-warn" href="${href}" title="Retener — abrir ficha">⚠</a>`
    : `<span class="retener-warn" title="Retener">⚠</span>`;
}

function estadoLlenado(it) {
  const e = String(it?.estado || "");
  if (e === "cargado" || e === "en_cliente") return "cargado";
  return "vacio";
}

function dondeEstaTubo(it) {
  const e = String(it?.estado || "");
  if (e === "en_cliente") {
    const nom = it.cliente_nombre || "Cliente";
    const cod = it.cliente_codigo ? ` (${it.cliente_codigo})` : "";
    return `Cliente · ${nom}${cod}`;
  }
  if (e === "en_planta") {
    return `Planta · ${it.proveedor_nombre || "cargándose"}`;
  }
  return "Gasonor";
}

function htmlPropiedadTubo(it) {
  const esCli = it.propiedad === "cliente";
  const nom = it.propietario_nombre || (esCli ? it.cliente_nombre : "");
  const cod = it.propietario_codigo || (esCli ? it.cliente_codigo : "");
  const tip = esCli && nom
    ? ` data-tip="${esc((cod ? cod + " · " : "") + nom)}"`
    : "";
  return `<span class="badge ${esCli ? "cliente prop-tip" : "empresa"}"${tip}>${esCli ? "Cliente" : "GN"}</span>`;
}

function htmlUltimoMov(it) {
  const cuando = it.ultimo_movimiento || it.actualizado_en || it.creado_en || "";
  if (!cuando) return `<span class="lead" style="margin:0">—</span>`;
  const tipo = TIPOS[it.ultimo_movimiento_tipo] || it.ultimo_movimiento_tipo || (it.ultimo_movimiento ? "" : "Actualizado");
  const fecha = String(cuando).length > 10 ? `${fmtFecha(cuando)} ${String(cuando).slice(11, 16)}` : fmtFecha(cuando);
  return `<span class="mono" title="${esc(tipo || "Último registro")}">${esc(fecha || cuando)}</span>${tipo ? `<div class="lead" style="margin:0;font-size:.8rem">${esc(tipo)}</div>` : ""}`;
}

function lugarTubo(it) {
  return dondeEstaTubo(it);
}

function htmlCatalogo(items, mostrarLugar) {
  if (!items.length) return `<p class="empty">No hay resultados. Seguí escribiendo o cambiá el filtro.</p>`;
  return `
    <div class="table-wrap">
      <table class="cat-table">
        <thead>
          <tr>
            <th class="col-sel sticky-col"></th>
            <th class="col-edit sticky-col2"></th>
            <th>Tipo</th>
            <th>Código / Nº</th>
            <th>Últ. movimiento</th>
            <th>Cód. proveedor</th>
            <th>Gas</th>
            <th>Descripción</th>
            <th>Cap.</th>
            <th>Estado</th>
            <th>Propiedad</th>
            <th>Retener</th>
            <th>Dónde está</th>
            <th>Vto. hidráulica</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it) => {
            const key = `${it.kind}-${it.id}`;
            if (it.kind === "generico") {
              return `
            <tr data-row-key="${esc(key)}" data-kind="generico" data-id="${it.id}">
              <td class="sticky-col"><input type="checkbox" class="sel-box sel-item" data-kind="generico" value="${it.id}"></td>
              <td class="sticky-col2"><button type="button" class="btn secondary row-edit-btn" data-edit-key="${esc(key)}" title="Editar este artículo">Editar</button></td>
              <td><span class="badge vacio">Genérico</span></td>
              <td class="mono cell-view" data-f="codigo">${esc(it.codigo)}</td>
              <td>${htmlUltimoMov(it)}</td>
              <td class="mono cell-view" data-f="codigo_proveedor">${esc(codProvItem(it) === "—" ? "" : codProvItem(it))}</td>
              <td>—</td>
              <td class="cell-view" data-f="descripcion">${esc(it.descripcion)}</td>
              <td class="cell-view" data-f="capacidad">${esc(it.capacidad || "")}</td>
              <td>—</td>
              <td>GN</td>
              <td class="retener-cell cell-view" data-f="retener">${marcaRetener(it.retener)}</td>
              <td>—</td>
              <td>—</td>
            </tr>`;
            }
            const codp = it.codigo_proveedor || it.articulo_codigo_proveedor || "";
            const llenado = estadoLlenado(it);
            return `
            <tr data-row-key="${esc(key)}" data-kind="tubo" data-id="${it.id}" data-articulo-id="${it.articulo_id || ""}">
              <td class="sticky-col"><input type="checkbox" class="sel-box sel-item" data-kind="tubo" value="${it.id}"></td>
              <td class="sticky-col2"><button type="button" class="btn secondary row-edit-btn" data-edit-key="${esc(key)}" title="Editar este tubo">Editar</button></td>
              <td><span class="badge cargado">Tubo</span></td>
              <td class="mono">
                <div class="cell-view" data-f="numero"><a href="#/tubo/${it.id}">${esc(it.numero)}</a></div>
                <div class="lead cell-view" data-f="articulo_codigo" style="margin:0">${esc(it.articulo_codigo || "")}</div>
              </td>
              <td>${htmlUltimoMov(it)}</td>
              <td class="mono cell-view" data-f="codigo_proveedor">${esc(codp)}</td>
              <td class="cell-view" data-f="gas"><strong>${esc(it.articulo_gas || it.grupo || "—")}</strong></td>
              <td class="cell-view" data-f="descripcion">${esc(it.articulo_descripcion || "")}</td>
              <td class="cell-view" data-f="capacidad">${esc(it.capacidad || "")}</td>
              <td>${badge(llenado)}</td>
              <td class="cell-view" data-f="propiedad">${htmlPropiedadTubo(it)}</td>
              <td class="retener-cell cell-view" data-f="retener">${marcaRetener(it.retener || it.articulo_retener, it.id)}</td>
              <td>${esc(dondeEstaTubo(it))}</td>
              <td class="mono cell-view" data-f="fecha_vto">${fmtFecha(it.fecha_vto) || "—"}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>`;
}

function modalEditarCatalogoItem(it, onSaved) {
  const esGen = it.kind === "generico";
  abrirModal(`
    <h2>Editar ${esGen ? "artículo" : "tubo"}</h2>
    <p class="lead">${esGen
      ? `Código <span class="mono">${esc(it.codigo || "")}</span>`
      : `Nº <span class="mono">${esc(it.numero || "")}</span> · ${esc(it.articulo_codigo || "")} · Estado actual: <strong>${esc(ESTADOS[it.estado] || it.estado || "—")}</strong>${it.proveedor_nombre ? ` · Planta: <strong>${esc(it.proveedor_nombre)}</strong>` : ""}`}
      · Últ. mov.: ${esc((() => {
        const c = it.ultimo_movimiento || it.actualizado_en || "";
        if (!c) return "—";
        return String(c).length > 10 ? `${fmtFecha(c)} ${String(c).slice(11, 16)}` : fmtFecha(c);
      })())}</p>
    <form id="form-edit-item" class="grid form">
      ${esGen ? `
        <div class="field"><label>Código</label><input name="codigo" required value="${esc(it.codigo || "")}"></div>
        <div class="field"><label>Cód. proveedor</label><input name="codigo_proveedor" value="${esc(it.codigo_proveedor || "")}"></div>
        <div class="field full"><label>Descripción</label><input name="descripcion" required value="${esc(it.descripcion || "")}"></div>
        <div class="field"><label>Capacidad</label><input name="capacidad" value="${esc(it.capacidad || "")}"></div>
        ${htmlSelectIvaArticulo("iva_alicuota", it.iva_alicuota)}
        <div class="field"><label class="check-inline"><input type="checkbox" name="retener" value="1" ${Number(it.retener) ? "checked" : ""}> Retener</label></div>
      ` : `
        ${htmlBuscaArticulo({ id: it.articulo_id, codigo: it.articulo_codigo, descripcion: it.articulo_descripcion })}
        <div class="field"><label>Número de tubo</label><input name="numero" required value="${esc(it.numero || "")}"></div>
        <div class="field"><label>Estado (lleno)</label>
          <select name="llenado" id="edit-estado">
            <option value="vacio" ${estadoLlenado(it) === "vacio" ? "selected" : ""}>Vacío</option>
            <option value="cargado" ${estadoLlenado(it) === "cargado" ? "selected" : ""}>Cargado</option>
          </select>
          <small class="hint">Ubicación actual: <b>${esc(dondeEstaTubo(it))}</b></small>
        </div>
        <div class="field full" id="edit-wrap-planta" ${it.estado === "en_planta" ? "" : "hidden"}>
          <label>Planta / proveedor</label>
          <select name="proveedor_id" id="edit-proveedor">
            <option value="">Cargando plantas…</option>
          </select>
          <small class="hint">Si está en planta, el tubo queda a cargo de ese proveedor.</small>
        </div>
        <div class="field"><label>Cód. proveedor</label><input name="codigo_proveedor" value="${esc(it.codigo_proveedor || it.articulo_codigo_proveedor || "")}"></div>
        <div class="field"><label>Gas</label>
          <input name="gas" list="lista-gas" value="${esc(it.articulo_gas || it.grupo || "")}" placeholder="OXIGENO, ACETILENO…">
          <datalist id="lista-gas">
            <option value="OXIGENO"><option value="OXIGENO MEDICINAL"><option value="ACETILENO"><option value="CO2">
            <option value="NITROGENO"><option value="ARGON"><option value="ATHAL"><option value="HELIO"><option value="AIRE">
          </datalist>
        </div>
        <div class="field"><label>Descripción (comentario)</label><input name="descripcion" value="${esc(it.articulo_descripcion || "")}"></div>
        <div class="field"><label>Capacidad (m³ o kg)</label><input name="capacidad" value="${esc(it.capacidad || "")}" placeholder="Ej. 6"></div>
        <div class="field"><label>Número de lote</label><input name="lote" value="${esc(it.lote || "")}" placeholder="Lote de carga / gas"></div>
        <div class="field"><label>Propiedad</label>
          <select name="propiedad" id="edit-propiedad">
            <option value="empresa" ${it.propiedad !== "cliente" ? "selected" : ""}>GN (Gasonor)</option>
            <option value="cliente" ${it.propiedad === "cliente" ? "selected" : ""}>Del cliente</option>
          </select>
        </div>
        <div class="field full" id="edit-wrap-cliente" ${it.propiedad === "cliente" ? "" : "hidden"}>
          <label>Cliente propietario</label>
          <div class="cli-suggest">
            <input id="edit-cli-busca" value="${esc(it.cliente_nombre || "")}" placeholder="Escribí nombre del cliente…" autocomplete="off">
            <input type="hidden" name="cliente_id" id="edit-cli-id" value="${it.cliente_id || ""}">
            <ul id="edit-cli-lista" hidden></ul>
          </div>
          <small class="hint">Obligatorio: el tubo queda enlazado a la ficha de ese cliente (envase propio S/P).</small>
        </div>
        <div class="field"><label>Vto. hidráulica / carga</label><input name="fecha_vto" type="date" value="${esc(it.fecha_vto || "")}"></div>
        <div class="field"><label class="check-inline"><input type="checkbox" name="retener" value="1" ${Number(it.retener || it.articulo_retener) ? "checked" : ""}> Retener</label></div>
        <div class="field full"><small class="hint">Si el tubo está en planta y cambiás el estado, te va a pedir confirmar lote / vto. o seguir sin esos datos.</small></div>
      `}
      <div class="field full toolbar">
        <button class="btn copper" type="submit">Guardar cambios</button>
        ${!esGen ? `<a class="btn ghost" href="#/tubo/${it.id}">Ver ficha completa</a>` : ""}
        <button type="button" class="btn danger" id="btn-del-item">${esGen ? "Eliminar artículo" : "Dar de baja el tubo"}</button>
      </div>
    </form>
    <div id="aviso-cambio-estado" class="aviso-salida-planta" hidden></div>`);
  $("#btn-del-item").onclick = async () => {
    const pregunta = esGen
      ? `¿Eliminar el artículo ${it.codigo}? Ya no se va a poder usar. Lo facturado queda igual.`
      : `¿Dar de baja el tubo ${it.numero}? Sale de circulación; su historial se conserva.`;
    if (!confirm(pregunta)) return;
    try {
      if (esGen) await api("/api/articulos/" + it.id, { method: "DELETE" });
      else await api("/api/tubos/" + it.id, { method: "PUT", body: { activo: 0 } });
      cerrarModal();
      toast(esGen ? "Artículo eliminado" : "Tubo dado de baja");
      if (onSaved) await onSaved();
    } catch (err) { toast(err.message, true); }
  };

  let listaProveedores = [];
  const syncPlanta = () => {
    const wrap = $("#edit-wrap-planta");
    if (!wrap) return;
    wrap.hidden = it.estado !== "en_planta";
  };
  const syncPropiedad = () => {
    const wrap = $("#edit-wrap-cliente");
    if (!wrap) return;
    wrap.hidden = ($("#edit-propiedad")?.value || "") !== "cliente";
  };
  const pintarOptsProv = (sel, selected) => {
    if (!sel) return;
    sel.innerHTML = `<option value="">Elegí la planta…</option>${optsProveedores(listaProveedores, selected || "")}`;
  };
  if (!esGen) {
    $("#edit-estado").onchange = syncPlanta;
    $("#edit-propiedad").onchange = syncPropiedad;
    syncPlanta();
    syncPropiedad();
    bindBusquedaClienteSimple("#edit-cli-busca", "#edit-cli-id", "#edit-cli-lista");
    bindBuscaArticulo();
    api("/api/proveedores").then((data) => {
      listaProveedores = data.proveedores || [];
      pintarOptsProv($("#edit-proveedor"), it.proveedor_id);
    }).catch((err) => toast(err.message, true));
  }

  const guardarTubo = async (fd) => {
    const body = {
      numero: fd.numero,
      codigo_proveedor: fd.codigo_proveedor || "",
      propiedad: fd.propiedad || "empresa",
      fecha_vto: fd.fecha_vto || "",
      lote: fd.lote || "",
      llenado: fd.llenado || estadoLlenado(it),
      estado: fd.llenado || estadoLlenado(it),
      retener: fd.retener === "1" ? 1 : 0,
      articulo_id: Number(fd.articulo_id || it.articulo_id || 0),
      proveedor_id: fd.proveedor_id || it.proveedor_id || "",
    };
    if (!body.articulo_id) throw new Error("Elegí el artículo escribiendo el código nuestro");
    if (body.propiedad === "cliente") {
      const cid = Number(fd.cliente_id || $("#edit-cli-id")?.value || 0);
      if (!cid) throw new Error("Asigná el cliente propietario");
      body.cliente_id = cid;
    } else {
      body.cliente_id = body.estado === "en_cliente" ? (fd.cliente_id || it.cliente_id || null) : null;
    }
    if (body.estado === "en_planta") {
      const pid = Number(fd.proveedor_id);
      if (!pid) throw new Error("Elegí la planta / proveedor");
      body.proveedor_id = pid;
    } else {
      body.proveedor_id = null;
    }
    await api("/api/tubos/" + it.id, { method: "PUT", body });
    if (String(body.articulo_id) === String(it.articulo_id) && it.articulo_id) {
      const gas = (fd.gas || it.articulo_gas || "").trim().toUpperCase();
      await api("/api/articulos/" + it.articulo_id, {
        method: "PUT",
        body: {
          codigo: it.articulo_codigo,
          descripcion: fd.descripcion || it.articulo_descripcion,
          gas,
          grupo: gas || it.grupo || "",
          capacidad: fd.capacidad || "",
          codigo_proveedor: fd.codigo_proveedor || it.articulo_codigo,
          retener: fd.retener === "1" ? 1 : 0,
          es_tubo: 1,
          activo: 1,
        },
      });
    }
    cerrarModal();
    toast(fd.llenado && fd.llenado !== estadoLlenado(it)
      ? `Guardado · ${fd.llenado === "cargado" ? "Cargado" : "Vacío"}`
      : "Guardado");
    if (onSaved) await onSaved();
  };

  const mostrarAviso = (html) => {
    const box = $("#aviso-cambio-estado");
    if (!box) return null;
    box.hidden = false;
    box.innerHTML = html;
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return box;
  };

  $("#form-edit-item").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    fd.retener = e.target.retener?.checked ? "1" : "0";
    try {
      if (esGen) {
        if (!fd.codigo || !fd.descripcion) return toast("Código y descripción son obligatorios", true);
        await api("/api/articulos/" + it.id, {
          method: "PUT",
          body: {
            codigo: fd.codigo,
            descripcion: fd.descripcion,
            codigo_proveedor: fd.codigo_proveedor || fd.codigo,
            capacidad: fd.capacidad || "",
            iva_alicuota: fd.iva_alicuota || "",
            retener: fd.retener === "1" ? 1 : 0,
            es_tubo: 0,
            activo: 1,
          },
        });
        cerrarModal();
        toast("Guardado");
        if (onSaved) await onSaved();
        return;
      }
      if (!fd.numero) return toast("El número de tubo es obligatorio", true);
      if (fd.propiedad === "cliente") {
        fd.cliente_id = fd.cliente_id || $("#edit-cli-id")?.value || "";
        if (!fd.cliente_id) {
          syncPropiedad();
          $("#edit-cli-busca")?.focus();
          return toast("Elegí de qué cliente es el tubo", true);
        }
      }

      if (it.estado === "en_planta" && !fd.proveedor_id) {
        fd.proveedor_id = it.proveedor_id || "";
      }

      const saleDePlanta = it.estado === "en_planta" && fd.llenado === "cargado";
      if (saleDePlanta) {
        const box = mostrarAviso(`
          <div class="alerta-reparto" role="alert">
            <strong>Advertencia:</strong> este tubo está en planta. Al marcarlo
            <strong>Cargado</strong> vuelve a Gasonor. Completá el <b>nº de lote</b> y el <b>nº de trazabilidad</b> si corresponde.
          </div>
          <div class="grid form" style="margin-top:10px">
            <div class="field"><label>Número de lote</label>
              <input id="salida-lote" value="${esc(fd.lote || "")}" placeholder="Ej: C012-943" autocomplete="off">
              <small class="hint">Lote de la carga / gas.</small>
            </div>
            <div class="field"><label>Número de trazabilidad</label>
              <input id="salida-trazabilidad" value="${esc(fd.numero || it.numero || "")}" placeholder="Nº de trazabilidad del tubo" autocomplete="off">
              <small class="hint">Número de trazabilidad del cilindro (obligatorio).</small>
            </div>
            <div class="field"><label>Fecha vto. (opcional)</label>
              <input id="salida-vto" type="date" value="${esc(fd.fecha_vto || "")}">
            </div>
          </div>
          <div class="toolbar" style="margin-top:10px;flex-wrap:wrap;gap:8px">
            <button type="button" class="btn copper" id="btn-completar-salida">Completar y confirmar cambio</button>
            <button type="button" class="btn secondary" id="btn-sin-datos-salida">Modificar sin esos datos</button>
            <button type="button" class="btn ghost" id="btn-cancel-aviso">Cancelar</button>
          </div>`);
        if (!box) return;
        $("#btn-cancel-aviso").onclick = () => { box.hidden = true; box.innerHTML = ""; };
        $("#btn-completar-salida").onclick = async () => {
          fd.lote = ($("#salida-lote")?.value || "").trim();
          fd.numero = ($("#salida-trazabilidad")?.value || "").trim();
          fd.fecha_vto = ($("#salida-vto")?.value || "").trim();
          if (!fd.lote) return toast("Ingresá el número de lote, o elegí “Modificar sin esos datos”", true);
          if (!fd.numero) return toast("Ingresá el número de trazabilidad, o elegí “Modificar sin esos datos”", true);
          try { await guardarTubo(fd); } catch (err) { toast(err.message, true); }
        };
        $("#btn-sin-datos-salida").onclick = async () => {
          try { await guardarTubo(fd); } catch (err) { toast(err.message, true); }
        };
        return;
      }
      await guardarTubo(fd);
    } catch (err) { toast(err.message, true); }
  };
}

function activarEdicionFila(tr, it) {
  // Compat: si alguien llama inline, redirigimos al editor individual (popup).
  modalEditarCatalogoItem(it, () => route());
}

async function guardarEdicionFila(tr, it) {
  const val = (name) => {
    const el = tr.querySelector(`[name="${name}"]`);
    if (!el) return "";
    if (el.type === "checkbox") return el.checked ? "1" : "0";
    return String(el.value || "").trim();
  };
  if (it.kind === "generico") {
    const codigo = val("codigo");
    const descripcion = val("descripcion");
    if (!codigo || !descripcion) throw new Error("Código y descripción son obligatorios");
    await api("/api/articulos/" + it.id, {
      method: "PUT",
      body: {
        codigo,
        descripcion,
        codigo_proveedor: val("codigo_proveedor") || codigo,
        capacidad: val("capacidad"),
        retener: val("retener") === "1" ? 1 : 0,
        es_tubo: 0,
        activo: 1,
      },
    });
  } else {
    const numero = val("numero");
    if (!numero) throw new Error("El número de tubo es obligatorio");
    const descripcion = val("descripcion");
    const capacidad = val("capacidad");
    const codigoArt = val("articulo_codigo");
    const codp = val("codigo_proveedor");
    const retener = val("retener") === "1" ? 1 : 0;
    await api("/api/tubos/" + it.id, {
      method: "PUT",
      body: {
        numero,
        codigo_proveedor: codp,
        propiedad: val("propiedad") || "empresa",
        fecha_vto: val("fecha_vto") || "",
        retener,
        articulo_id: it.articulo_id,
      },
    });
    if (it.articulo_id) {
      await api("/api/articulos/" + it.articulo_id, {
        method: "PUT",
        body: {
          codigo: codigoArt || it.articulo_codigo,
          descripcion: descripcion || it.articulo_descripcion,
          grupo: descripcion || it.grupo || "",
          capacidad,
          codigo_proveedor: codp || codigoArt || it.articulo_codigo,
          retener,
          es_tubo: 1,
          activo: 1,
        },
      });
    }
  }
}

const AVISOS_TUBO = {
  alquilados: "Tubos alquilados: de Gasonor y ahora en un cliente",
  ph: "Prueba hidráulica vencida (vacíos o en planta)",
  lote: "Lote vencido (cargados o en cliente)",
  gn: "Tubos de Gasonor",
  planta: "Tubos en planta",
  empresa: "Tubos en la empresa (vacíos y cargados)",
  baja: "En cliente con baja rotación (más de 30 días sin movimiento)",
};

async function vistaCatalogoResumen() {
  setNav("catalogo");
  let r;
  try {
    r = await api("/api/catalogo/resumen");
  } catch (err) {
    toast(err.message || "No se pudo cargar el resumen", true);
    return vistaCatalogo(new URLSearchParams("lista=1"));
  }
  const tarjeta = (aviso, clase, titulo, n, detalle) => `
    <a class="card stat ${clase} stat-link" href="#/catalogo?lista=1&aviso=${aviso}">
      <small>${esc(titulo)}</small>
      <div class="n">${n}</div>
      <small>${esc(detalle)}</small>
    </a>`;
  app().innerHTML = `
    ${htmlMigasCatalogo("Tubos")}
    <h1>Tubos</h1>
    <p class="lead">Tocá un número para ver esos tubos y dónde está cada uno. El listado completo se abre con el botón de abajo.</p>
    <div class="grid bruto-mes">
      ${tarjeta("alquilados", "en_cliente", "Alquilados (GN en cliente)", r.alquilados, "Cilindros de Gasonor en poder de un cliente")}
      ${tarjeta("ph", "vacio", "Prueba hidráulica vencida", r.ph_vencida, "Vacíos o en planta, con la fecha de prueba vencida")}
      ${tarjeta("lote", "total", "Lote vencido", r.lote_vencido, "Cargados o en cliente, con el vencimiento del lote pasado")}
      ${tarjeta("gn", "cargado", "Tubos de Gasonor", r.gn, "Todos los de propiedad GN, en cualquier lugar")}
      ${tarjeta("planta", "en_planta", "En planta", r.en_planta, "Mandados a una planta de carga")}
      ${tarjeta("empresa", "vacio", "En la empresa", r.en_empresa, "Vacíos y cargados en Gasonor, no en planta ni en cliente")}
      ${tarjeta("baja", "en_cliente", "Baja rotación en cliente", r.baja_rotacion, `En cliente y sin movimiento hace más de ${r.dias_baja} días`)}
    </div>
    <div class="toolbar" style="margin-top:14px">
      <a class="btn copper" href="#/catalogo?lista=1&tipo=tubo">Ver listado de tubos</a>
      <a class="btn secondary" href="#/articulos">Ver artículos (códigos)</a>
    </div>`;
}

function tipoArticuloInfo(a) {
  if (String(a.uso || "venta") === "compra") return { clase: "art-prov", txt: "Artículo proveedor" };
  if (Number(a.es_tubo)) return { clase: "art-tubo", txt: "Tubo con trazabilidad" };
  return { clase: "art-simple", txt: "Artículo" };
}

function modalArticulo(a, usoNuevo, onSaved) {
  const nuevo = !a;
  a = a || { uso: usoNuevo || "venta", es_tubo: 0 };
  const esCompra = String(a.uso || "venta") === "compra";
  const tubos = Number(a.tubos || 0);
  abrirModal(`
    <h2 style="margin-top:0">${nuevo ? (esCompra ? "Nuevo artículo proveedor" : "Nuevo artículo") : `Editar ${esc(a.codigo)}`}</h2>
    <p class="lead">${esCompra
      ? "Solo aparece al cargar facturas de compra. No se puede vender ni facturar."
      : "El código es el que se usa para facturar. Si es un tubo, cada cilindro se carga aparte con su número de trazabilidad."}</p>
    <form id="form-art" class="grid form">
      <div class="field"><label>Código *</label><input name="codigo" required class="mono" style="text-transform:uppercase" value="${esc(a.codigo || "")}" autocomplete="off"></div>
      <div class="field"><label>Cód. proveedor / barras</label><input name="codigo_proveedor" value="${esc(a.codigo_proveedor && a.codigo_proveedor !== a.codigo ? a.codigo_proveedor : "")}" autocomplete="off"></div>
      <div class="field full"><label>Descripción *</label><input name="descripcion" required value="${esc(a.descripcion || "")}" autocomplete="off"></div>
      <div class="field"><label>${esCompra ? "Precio de compra" : "Precio de venta"}</label>
        <input name="precio" class="mono" inputmode="decimal" placeholder="0,00" autocomplete="off" value="${Number(a.precio) > 0 ? esc(String(a.precio).replace(".", ",")) : ""}">
        <small class="hint">${esCompra ? "Se completa solo al cargar la factura de compra." : "Precio unitario que se carga al facturar."}</small>
      </div>
      ${htmlSelectIvaArticulo("iva_alicuota", a.iva_alicuota)}
      ${esCompra ? "" : `
      <div class="field full"><label>Tipo</label>
        <div class="seg" id="art-tipo">
          <button type="button" data-tubo="0" class="${Number(a.es_tubo) ? "" : "on"}">📦 Artículo simple</button>
          <button type="button" data-tubo="1" class="${Number(a.es_tubo) ? "on" : ""}">🟢 Tubo con trazabilidad</button>
        </div>
        <input type="hidden" name="es_tubo" value="${Number(a.es_tubo) ? 1 : 0}">
        ${tubos ? `<small class="hint">Tiene ${tubos} tubo(s) cargados con este código.</small>` : ""}
      </div>
      <div class="field" id="art-wrap-gas" ${Number(a.es_tubo) ? "" : "hidden"}><label>Gas</label><input name="grupo" value="${esc(a.grupo || "")}" placeholder="OXIGENO, ACETILENO…" style="text-transform:uppercase"></div>`}
      <div class="field"><label>Capacidad</label><input name="capacidad" value="${esc(a.capacidad || "")}" placeholder="Ej. 6 (m³ o kg)"></div>
      <div class="field full toolbar">
        <button class="btn copper" type="submit">${nuevo ? "Crear artículo" : "Guardar cambios"}</button>
        ${nuevo ? "" : `<button type="button" class="btn danger" id="art-del">Eliminar artículo</button>`}
      </div>
    </form>`);
  $$("#art-tipo [data-tubo]").forEach((b) => {
    b.onclick = () => {
      $$("#art-tipo [data-tubo]").forEach((x) => x.classList.toggle("on", x === b));
      $("#form-art [name=es_tubo]").value = b.dataset.tubo;
      $("#art-wrap-gas").hidden = b.dataset.tubo !== "1";
    };
  });
  $("#form-art").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const precioTxt = String(fd.precio || "").trim();
    const precio = precioTxt ? parseMonto(precioTxt) : null;
    if (precioTxt && (!Number.isFinite(precio) || precio < 0)) {
      toast("El precio no es válido.", true);
      e.target.precio.focus();
      return;
    }
    const body = {
      precio,
      codigo: String(fd.codigo || "").trim().toUpperCase(),
      descripcion: fd.descripcion,
      codigo_proveedor: String(fd.codigo_proveedor || "").trim() || String(fd.codigo || "").trim().toUpperCase(),
      capacidad: fd.capacidad || "",
      iva_alicuota: fd.iva_alicuota || "",
      uso: esCompra ? "compra" : "venta",
      es_tubo: esCompra ? 0 : Number(fd.es_tubo || 0),
      activo: 1,
    };
    if (!esCompra) body.grupo = String(fd.grupo || "").trim().toUpperCase();
    try {
      if (nuevo) await api("/api/articulos", { method: "POST", body });
      else await api("/api/articulos/" + a.id, { method: "PUT", body });
      cerrarModal();
      toast(nuevo ? "Artículo creado" : "Artículo guardado");
      cargarCatalogos().catch(() => {});
      if (onSaved) onSaved();
    } catch (err) { toast(err.message, true); }
  };
  if ($("#art-del")) $("#art-del").onclick = async () => {
    if (!confirm(`¿Eliminar el artículo ${a.codigo} · ${a.descripcion}? Ya no se va a poder usar. Lo facturado queda igual.`)) return;
    try {
      await api("/api/articulos/" + a.id, { method: "DELETE" });
      cerrarModal();
      toast("Artículo eliminado");
      cargarCatalogos().catch(() => {});
      if (onSaved) onSaved();
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaArticulos(params) {
  const uso = params.get("uso") === "compra" ? "compra" : "venta";
  setNav(uso === "compra" ? "catalogo-art-prov" : "catalogo-art");
  let lista = [];
  let total = 0;
  const titulo = uso === "compra" ? "Artículos proveedor" : "Artículos";
  app().innerHTML = `
    ${htmlMigasCatalogo(titulo)}
    <h1>${titulo}</h1>
    <div class="tabs prov-tabs no-print">
      <a class="${uso === "venta" ? "active" : ""}" href="#/articulos">📦 Artículos de venta</a>
      <a class="${uso === "compra" ? "active" : ""}" href="#/articulos?uso=compra">🧾 Artículos proveedor</a>
    </div>
    <p class="lead">${uso === "compra"
      ? "Lo que se le compra a los proveedores (insumos, repuestos, servicios). <b>Solo se usan al cargar una factura de compra</b>; no aparecen en ventas."
      : "Cada artículo tiene su <b>código para facturar</b>. Los marcados como <b>tubo con trazabilidad</b> siguen siendo artículos, pero además cada cilindro se carga con su número en <a href=\"#/catalogo\">Tubos</a>."}</p>
    <div class="toolbar no-print">
      <div class="field" style="flex:1;min-width:240px"><label>Buscar</label>
        <input id="art-q" type="search" placeholder="Código, descripción o gas…" autocomplete="off"></div>
      ${uso === "venta" ? `<div class="field"><label>Tipo</label>
        <select id="art-f-tipo"><option value="generico">Artículos simples</option><option value="tubo">Tubos con trazabilidad</option><option value="">Todos</option></select></div>` : ""}
      <button type="button" class="btn copper" id="art-nuevo">+ ${uso === "compra" ? "Nuevo artículo proveedor" : "Nuevo artículo"}</button>
    </div>
    <div class="card" id="art-lista" style="margin-top:12px"></div>`;
  const pintar = () => {
    const vis = lista;
    $("#art-lista").innerHTML = vis.length ? `
      <p class="lead" style="margin:0 0 8px">${total > vis.length ? `Mostrando ${vis.length} de ${total.toLocaleString("es-AR")}: usá el buscador para encontrar el resto.` : `${vis.length} artículo(s)`}</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Código</th><th>Descripción</th><th>Tipo</th>${uso === "venta" ? "<th>Gas</th>" : ""}<th>Cap.</th><th class="num">Precio</th><th>IVA</th>${uso === "venta" ? "<th class=\"num\">Tubos</th>" : ""}<th></th></tr></thead>
        <tbody>${vis.map((a) => {
          const ti = tipoArticuloInfo(a);
          return `<tr>
            <td class="mono"><b>${esc(a.codigo)}</b>${a.codigo_proveedor && a.codigo_proveedor !== a.codigo ? `<br><small>${esc(a.codigo_proveedor)}</small>` : ""}</td>
            <td>${esc(a.descripcion)}</td>
            <td><span class="art-badge ${ti.clase}">${ti.txt}</span></td>
            ${uso === "venta" ? `<td>${esc(Number(a.es_tubo) ? (a.grupo || "—") : "—")}</td>` : ""}
            <td>${esc(a.capacidad || "—")}</td>
            <td class="mono num">${Number(a.precio) > 0 ? money(a.precio) : "<small>Sin precio</small>"}</td>
            <td class="mono">${a.iva_alicuota != null && a.iva_alicuota !== "" ? fmtAlic(a.iva_alicuota) : "<small>general</small>"}</td>
            ${uso === "venta" ? `<td class="mono num">${Number(a.es_tubo) ? `<a href="#/catalogo?lista=1&tipo=tubo&q=${encodeURIComponent(a.codigo)}">${Number(a.tubos || 0)}</a>` : "—"}</td>` : ""}
            <td><button type="button" class="btn secondary" data-art="${a.id}">Editar</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>` : `<p class="empty">${($("#art-q").value || "").trim() ? "Sin coincidencias." : "Todavía no hay artículos. Creá el primero con el botón de arriba."}</p>`;
    $$("[data-art]").forEach((b) => {
      b.onclick = () => modalArticulo(lista.find((x) => String(x.id) === b.dataset.art), uso, cargar);
    });
  };
  const cargar = async () => {
    const u = new URLSearchParams({ uso, limit: "300", contar: "1" });
    const tipo = $("#art-f-tipo")?.value || "";
    if (tipo) u.set("tipo", tipo);
    const qv = ($("#art-q").value || "").trim();
    if (qv) u.set("q", qv);
    try {
      const data = await api("/api/articulos?" + u.toString());
      lista = data.articulos || [];
      total = Number(data.total || lista.length);
      pintar();
    } catch (err) { toast(err.message, true); }
  };
  let tq;
  $("#art-q").oninput = () => { clearTimeout(tq); tq = setTimeout(cargar, 250); };
  if ($("#art-f-tipo")) $("#art-f-tipo").onchange = cargar;
  $("#art-nuevo").onclick = () => modalArticulo(null, uso, cargar);
  $("#art-lista").innerHTML = `<p class="empty">Cargando…</p>`;
  await cargar();
}

function htmlMigasCatalogo(actual, medio) {
  return `<nav class="migas no-print"><a href="#/catalogo/inicio">Catálogo</a>${medio ? ` <span>›</span> <a href="${medio[0]}">${esc(medio[1])}</a>` : ""} <span>›</span> <b>${esc(actual)}</b></nav>`;
}

async function vistaCatalogoInicio() {
  setNav("catalogo-inicio");
  let r = {};
  try { r = await api("/api/catalogo/inicio"); } catch (err) { toast(err.message, true); }
  const n = (v) => Number(v || 0).toLocaleString("es-AR");
  const tarjeta = (href, icono, titulo, num, texto, extra = "") => `
    <a class="cat-hub-card" href="${href}">
      <span class="cat-hub-ico">${icono}</span>
      <span class="cat-hub-body">
        <b>${esc(titulo)}</b>
        <span class="cat-hub-n">${num}</span>
        <small>${texto}</small>
        ${extra}
      </span>
    </a>`;
  app().innerHTML = `
    <h1>Catálogo</h1>
    <p class="lead">Todo lo que la empresa vende, compra y con quién trabaja. Elegí una sección.</p>
    <h2 class="cat-hub-titulo">Productos</h2>
    <div class="cat-hub">
      ${tarjeta("#/catalogo", "🟢", "Tubos", n(r.tubos), "Cilindros que rotan entre empresa, planta y clientes.")}
      ${tarjeta("#/articulos", "📦", "Artículos", n(r.articulos), "Códigos para facturar, incluidos los tipos de tubo. IVA propio.")}
      ${tarjeta("#/articulos?uso=compra", "🧾", "Artículos proveedor", n(r.articulos_compra), "Solo para cargar facturas de compra.")}
    </div>
    <h2 class="cat-hub-titulo">Clientes y proveedores</h2>
    <div class="cat-hub">
      ${tarjeta("#/clientes", "👥", "Clientes", n(r.clientes), "A quién le vendemos: ficha, cuenta corriente y tubos.")}
      ${tarjeta("#/proveedores/lista?clase=generico", "🧾", "Proveedores de compra", n(r.compras), "A quién le compramos: facturas de compra y pagos.",
        r.compras_sin_cuit ? `<em class="cat-hub-aviso">${n(r.compras_sin_cuit)} sin CUIT</em>` : "")}
      ${tarjeta("#/proveedores/lista?clase=planta", "🏭", "Plantas de carga", n(r.plantas), "Donde se cargan los tubos: despacho y recepción.")}
    </div>
    <h2 class="cat-hub-titulo">Ajustes</h2>
    <div class="cat-hub">
      ${tarjeta("#/catalogo/mantenimiento", "⚙️", "Condiciones de pago", n(r.condiciones), "Contado, cuenta corriente y plazos que se usan al facturar.")}
    </div>
    <div class="toolbar no-print" style="margin-top:18px">
      <button class="btn copper" type="button" id="hub-alta-art">+ Nuevo artículo</button>
      <button class="btn secondary" type="button" id="hub-alta-tubo">+ Nuevo tubo</button>
      <a class="btn secondary" href="#/proveedores/nuevo">+ Cargar proveedor</a>
    </div>`;
  $("#hub-alta-art").onclick = () => modalArticulo(null, "venta", () => { location.hash = "#/articulos"; });
  $("#hub-alta-tubo").onclick = modalAltaCatalogo;
}

async function vistaCatalogo(params) {
  setNav("catalogo");
  let aviso0 = params.get("aviso") || "";
  const tieneLista = params.get("lista") === "1" || aviso0 || params.get("q") || params.get("estado") || params.get("propiedad") || params.get("cliente") || params.get("cliente_id") || params.get("tipo");
  if (!tieneLista) return vistaCatalogoResumen();
  if (params.get("tipo") === "generico") {
    history.replaceState(null, "", "#/articulos");
    return vistaArticulos(new URLSearchParams());
  }
  const soloPlanta = false;
  const tipo0 = "tubo";
  const estado0 = soloPlanta ? "en_planta" : (params.get("estado") || "");
  const prop0 = soloPlanta ? "" : (params.get("propiedad") || "");
  const q0 = params.get("q") || "";
  const cliente0 = params.get("cliente") || params.get("cliente_id") || "";

  app().innerHTML = `
    ${htmlMigasCatalogo("Listado", ["#/catalogo", "Tubos"])}
    <h1>Tubos</h1>
    ${aviso0 ? `<p class="lead"><b>${esc(AVISOS_TUBO[aviso0] || "Filtro")}</b>. En la columna Cliente se ve dónde está cada tubo.</p>` : ""}
    <p class="lead">Cada cilindro con su número de trazabilidad. El código de artículo (para facturar) se administra en <a href="#/articulos">Artículos</a>. Tocá <b>Editar</b> en una fila para el editor individual; marcá 2 o más para edición masiva.</p>
    <div class="toolbar" id="cat-filtros">
      ${soloPlanta ? "" : `<div class="field"><label>Estado</label>
        <select id="f-estado">
          <option value="">Todos</option>
          ${Object.entries(ESTADOS).map(([k, v]) => `<option value="${k}" ${estado0 === k ? "selected" : ""}>${v}</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>Propiedad</label>
        <select id="f-prop">
          <option value="">Todas</option>
          <option value="empresa" ${prop0 === "empresa" ? "selected" : ""}>GN (Gasonor)</option>
          <option value="cliente" ${prop0 === "cliente" ? "selected" : ""}>Del cliente</option>
        </select>
      </div>`}
      <div class="field" style="flex:1;min-width:220px"><label>Buscar en tiempo real</label>
        <input id="f-q" value="${esc(q0)}" placeholder="Código, número, gas, cliente…" autocomplete="off">
      </div>
      ${soloPlanta ? "" : `<button class="btn copper" type="button" id="btn-alta">+ Nuevo tubo</button>`}
    </div>
    <div class="cat-sel-bar" id="cat-sel-bar">
      <label class="sel-all-label"><input type="checkbox" class="sel-box" id="sel-todo"> Seleccionar todo lo visible</label>
      <button type="button" class="btn icon-btn" id="btn-bulk-open" title="Edición masiva (2 o más)" hidden disabled aria-label="Edición masiva">✎ Masivo</button>
      <span class="lead" id="sel-count"></span>
    </div>
    <div class="bulk-panel" id="bulk-panel" hidden>
      <p class="lead" style="margin:0 0 10px">Cambios sobre los ítems marcados (los de la lista filtrada).</p>
      <form id="form-bulk" class="grid form">
        <div class="field"><label>Tipo de producto</label>
          <select name="tipo_producto">
            <option value="">— No cambiar —</option>
            <option value="tubo">Tubo (entra en rotación)</option>
            <option value="generico">Artículo genérico</option>
          </select>
        </div>
        <div class="field"><label>Propiedad (tubos)</label>
          <select name="propiedad">
            <option value="">— No cambiar —</option>
            <option value="empresa">GN (Gasonor)</option>
            <option value="cliente">Del cliente</option>
          </select>
        </div>
        <div class="field"><label>Retener</label>
          <select name="retener">
            <option value="">— No cambiar —</option>
            <option value="1">Sí (marcar ✓)</option>
            <option value="0">No (quitar)</option>
          </select>
        </div>
        <div class="field"><label>Código artículo</label><input name="codigo" placeholder="Vacío = no cambia"></div>
        <div class="field"><label>Cód. proveedor / barras</label><input name="codigo_proveedor" placeholder="Vacío = no cambia"></div>
        <div class="field"><label>Descripción / tipo de gas</label><input name="descripcion" placeholder="Vacío = no cambia"></div>
        <div class="field"><label>Capacidad</label><input name="capacidad"></div>
        <div class="field"><label>Nº de tubo</label><input name="numero" placeholder="Solo filas tubo"></div>
        <div class="field"><label>Vto. prueba hidráulica</label><input name="fecha_vto" type="date"></div>
        <div class="field full toolbar">
          <button class="btn copper" type="submit">Aplicar cambios</button>
          <button class="btn ghost" type="button" id="btn-bulk-cerrar">Cerrar</button>
          <button class="btn danger" type="button" id="btn-bulk-del">Dar de baja selección</button>
        </div>
      </form>
    </div>
    <div class="card" id="lista-cat"><p class="empty">Cargando…</p></div>`;

  const recoger = () => {
    const u = new URLSearchParams();
    const estado = $("#f-estado")?.value || estado0;
    // Estado solo aplica a tubos; si hay filtro de estado, forzamos tipo=tubo
    // para no mezclar genéricos (aparecen sin estado y parece que el filtro falla).
    let tipo = $("#f-tipo")?.value || tipo0;
    if (estado && !tipo) tipo = "tubo";
    const prop = $("#f-prop")?.value || prop0;
    const q = ($("#f-q")?.value || "").trim();
    if (tipo) u.set("tipo", tipo);
    if (estado) u.set("estado", estado);
    if (prop) u.set("propiedad", prop);
    if (q) u.set("q", q);
    if (cliente0) u.set("cliente_id", cliente0);
    if (aviso0) u.set("aviso", aviso0);
    u.set("lista", "1");
    return u;
  };

  const syncBulkUi = () => {
    const n = document.querySelectorAll(".sel-item:checked").length;
    const cnt = $("#sel-count");
    if (cnt) cnt.textContent = n ? `${n} seleccionado(s)` : "";
    const puedeMasivo = n >= 2;
    const openBtn = $("#btn-bulk-open");
    if (openBtn) {
      openBtn.hidden = !puedeMasivo;
      openBtn.disabled = !puedeMasivo;
      openBtn.classList.toggle("active", puedeMasivo && state.catalogoBulkOpen);
    }
    if (!puedeMasivo) state.catalogoBulkOpen = false;
    const panel = $("#bulk-panel");
    if (panel) panel.hidden = !state.catalogoBulkOpen;
  };

  let itemsCache = [];

  const pintar = async () => {
    const u = recoger();
    history.replaceState(null, "", "#/catalogo" + (u.toString() ? "?" + u : ""));
    const data = await api("/api/catalogo?" + u.toString());
    itemsCache = data.items || [];
    $("#lista-cat").innerHTML = htmlCatalogo(itemsCache, !!aviso0);
    const selTodo = $("#sel-todo");
    const marcarTodo = (on) => {
      state.catalogoSelTodo = on;
      if (selTodo) selTodo.checked = on;
      document.querySelectorAll(".sel-item").forEach((c) => { c.checked = on; });
      if (!on) state.catalogoBulkOpen = false;
      syncBulkUi();
    };
    if (selTodo) {
      selTodo.onchange = () => marcarTodo(selTodo.checked);
      if (state.catalogoSelTodo && itemsCache.length) marcarTodo(true);
    }
    document.querySelectorAll(".sel-item").forEach((c) => {
      c.onchange = () => {
        const all = document.querySelectorAll(".sel-item");
        const checked = document.querySelectorAll(".sel-item:checked");
        if (selTodo) selTodo.checked = all.length > 0 && checked.length === all.length;
        state.catalogoSelTodo = !!selTodo?.checked;
        if (checked.length < 2) state.catalogoBulkOpen = false;
        syncBulkUi();
      };
    });
    document.querySelectorAll(".row-edit-btn").forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.editKey;
        const it = itemsCache.find((x) => `${x.kind}-${x.id}` === key);
        if (!it) return;
        modalEditarCatalogoItem(it, () => pintar());
      };
    });
    syncBulkUi();
  };

  const idsSel = () => [...document.querySelectorAll(".sel-item:checked")].map((c) => ({ kind: c.dataset.kind, id: Number(c.value) }));

  let tbus;
  $("#f-q").oninput = () => {
    clearTimeout(tbus);
    tbus = setTimeout(() => pintar().catch((e) => toast(e.message, true)), 220);
  };
  ["f-tipo", "f-estado", "f-prop"].forEach((id) => {
    const el = $("#" + id);
    if (el) el.onchange = () => {
      aviso0 = "";
      pintar().catch((e) => toast(e.message, true));
    };
  });
  if ($("#btn-alta")) $("#btn-alta").onclick = modalAltaCatalogo;
  $("#btn-bulk-open").onclick = () => {
    const n = document.querySelectorAll(".sel-item:checked").length;
    if (n < 2) return toast("Seleccioná al menos 2 ítems para edición masiva", true);
    state.catalogoBulkOpen = !state.catalogoBulkOpen;
    syncBulkUi();
  };
  $("#btn-bulk-cerrar").onclick = () => {
    state.catalogoBulkOpen = false;
    syncBulkUi();
  };
  $("#form-bulk").onsubmit = async (e) => {
    e.preventDefault();
    const ids = idsSel();
    if (!ids.length) return toast("No hay selección", true);
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const campos = {};
    Object.entries(fd).forEach(([k, v]) => {
      const s = String(v).trim();
      if (s) campos[k] = s;
    });
    if (campos.descripcion) campos.grupo = campos.descripcion;
    if (!Object.keys(campos).length) return toast("Elegí al menos un campo o el tipo de producto", true);
    try {
      const r = await api("/api/catalogo/masivo", { method: "POST", body: { accion: "actualizar", ids, campos } });
      let msg = "Actualizados: " + r.cantidad;
      if (campos.tipo_producto === "generico") {
        msg += ". Pasaron a genérico (dejan de listarse como tubos en rotación).";
        if (r.genericos) msg += " Artículos: " + r.genericos + ".";
      }
      toast(msg);
      state.catalogoBulkOpen = false;
      state.catalogoSelTodo = false;
      pintar();
    } catch (err) { toast(err.message, true); }
  };
  $("#btn-bulk-del").onclick = async () => {
    const ids = idsSel();
    if (!ids.length) return toast("No hay selección", true);
    if (!confirm("¿Eliminar (dar de baja) los " + ids.length + " productos visibles seleccionados?")) return;
    try {
      const r = await api("/api/catalogo/masivo", { method: "POST", body: { accion: "eliminar", ids } });
      toast("Eliminados: " + r.cantidad);
      pintar();
    } catch (err) { toast(err.message, true); }
  };
  await pintar().catch((err) => {
    $("#lista-cat").innerHTML = `<p class="empty">No se pudo cargar el catálogo.</p>`;
    toast(err.message || "Error al cargar tubos y artículos", true);
  });
}

function modalAltaTubo() {
  modalAltaCatalogo();
}

const OPC_IVA_ARTICULO = [["", "General (Configuración)"], ["21", "21%"], ["10.5", "10,5%"], ["27", "27%"], ["5", "5%"], ["2.5", "2,5%"]];

function htmlSelectIvaArticulo(name, valor) {
  const v = valor == null || valor === "" ? "" : String(Number(valor));
  return `<div class="field"><label>IVA del artículo</label>
    <select name="${name}">
      ${OPC_IVA_ARTICULO.map(([k, n]) => `<option value="${k}" ${v === k ? "selected" : ""}>${n}</option>`).join("")}
    </select>
  </div>`;
}

function alicuotaItemFacturar(it) {
  if (it?.iva_alicuota == null || it.iva_alicuota === "") return null;
  const n = Number(it.iva_alicuota);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function modalAltaCatalogo() {
  abrirModal(`
    <h2>Cargar producto</h2>
    <form id="form-alta-cat" class="grid form">
      <div class="field full"><label>¿Qué estás cargando?</label>
        <select name="kind" id="alta-kind">
          <option value="tubo">Tubo (cilindro en rotación)</option>
          <option value="generico">Artículo genérico</option>
        </select>
      </div>
      <div id="alta-gen" hidden>
        <div class="field"><label>Código</label><input name="g_codigo" placeholder="Código interno"></div>
        <div class="field"><label>Cód. proveedor</label><input name="g_codigo_proveedor"></div>
        <div class="field full"><label>Descripción</label><input name="g_descripcion"></div>
        ${htmlSelectIvaArticulo("g_iva_alicuota", "")}
        <div class="field full"><label class="check-inline"><input type="checkbox" name="g_retener" value="1"> Retener</label></div>
      </div>
      <div id="alta-tubo">
        <div class="field"><label>Propiedad</label>
          <select name="propiedad" id="alta-prop">
            <option value="empresa">GN (Gasonor)</option>
            <option value="cliente">Del cliente</option>
          </select>
        </div>
        <div class="field"><label class="check-inline"><input type="checkbox" name="retener" value="1"> Retener (nuestro / robado)</label></div>
        <div class="field"><label>Número de tubo</label><input name="numero" placeholder="Nº de trazabilidad"></div>
        <div class="field"><label>Tipo de gas</label><input name="grupo" placeholder="Oxígeno, Nitrógeno…"></div>
        <div class="field"><label>Capacidad</label><input name="capacidad" placeholder="m³ / litros"></div>
        <div class="field"><label>Vto. prueba hidráulica</label><input name="fecha_vto" type="date"></div>
        <div class="field"><label>Código</label><input name="codigo" placeholder="Código de artículo"></div>
        <div class="field"><label>Código proveedor</label><input name="codigo_proveedor"></div>
        <div class="field full" id="wrap-cli" hidden>
          <label>Cliente propietario</label>
          <div class="cli-suggest">
            <input id="cli-busca" placeholder="Escribí para buscar en la base…" autocomplete="off">
            <input type="hidden" name="cliente_id" id="cli-id">
            <ul id="cli-lista" hidden></ul>
          </div>
          <button class="btn ghost" type="button" id="btn-cli-nuevo" style="margin-top:8px">Cliente nuevo</button>
          <div id="cli-nuevo" hidden class="grid form" style="margin-top:8px">
            <div class="field"><label>Nombre</label><input id="cli-n"></div>
            <div class="field"><label>Teléfono</label><input id="cli-t"></div>
            <div class="field full"><label>Dirección</label><input id="cli-d"></div>
            <div class="field full"><button class="btn secondary" type="button" id="btn-cli-ok">Crear y asignar</button></div>
          </div>
        </div>
      </div>
      <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
    </form>`);
  const kind = $("#alta-kind");
  const toggleKind = () => {
    const tubo = kind.value === "tubo";
    $("#alta-tubo").hidden = !tubo;
    $("#alta-gen").hidden = tubo;
  };
  const toggleProp = () => {
    $("#wrap-cli").hidden = $("#alta-prop").value !== "cliente";
  };
  kind.onchange = toggleKind;
  $("#alta-prop").onchange = toggleProp;
  toggleKind();
  toggleProp();

  let tcli;
  const buscarCli = async () => {
    const q = $("#cli-busca").value.trim();
    const ul = $("#cli-lista");
    if (q.length < 2) { ul.hidden = true; ul.innerHTML = ""; return; }
    const data = await api("/api/clientes?q=" + encodeURIComponent(q));
    const rows = data.clientes || [];
    ul.innerHTML = rows.slice(0, 20).map((c) => `<li data-id="${c.id}">${esc(c.nombre)}</li>`).join("") || `<li>Sin coincidencias</li>`;
    ul.hidden = false;
    ul.querySelectorAll("li[data-id]").forEach((li) => {
      li.onclick = () => {
        $("#cli-id").value = li.dataset.id;
        $("#cli-busca").value = li.textContent;
        ul.hidden = true;
      };
    });
  };
  $("#cli-busca").oninput = () => { clearTimeout(tcli); tcli = setTimeout(() => buscarCli().catch(() => {}), 200); };
  $("#btn-cli-nuevo").onclick = () => { $("#cli-nuevo").hidden = !$("#cli-nuevo").hidden; };
  $("#btn-cli-ok").onclick = async () => {
    const nombre = $("#cli-n").value.trim();
    if (!nombre) return toast("El nombre del cliente es obligatorio", true);
    try {
      const r = await api("/api/clientes", { method: "POST", body: { nombre, telefono: $("#cli-t").value, direccion: $("#cli-d").value } });
      $("#cli-id").value = r.cliente.id;
      $("#cli-busca").value = r.cliente.nombre;
      $("#cli-nuevo").hidden = true;
      toast("Cliente creado y asignado");
      await cargarCatalogos().catch(() => {});
    } catch (err) { toast(err.message, true); }
  };

  $("#form-alta-cat").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try {
      if (fd.kind === "generico") {
        await api("/api/articulos", { method: "POST", body: {
          codigo: fd.g_codigo, descripcion: fd.g_descripcion, codigo_proveedor: fd.g_codigo_proveedor, es_tubo: 0,
          retener: fd.g_retener ? 1 : 0,
          iva_alicuota: fd.g_iva_alicuota || "",
        } });
        toast("Artículo genérico cargado");
      } else {
        if (!fd.numero || !fd.codigo) return toast("Número de tubo y código son obligatorios", true);
        if (fd.propiedad === "cliente" && !fd.cliente_id) return toast("Asigná el cliente propietario", true);
        await api("/api/tubos", { method: "POST", body: {
          numero: fd.numero,
          codigo: fd.codigo,
          codigo_proveedor: fd.codigo_proveedor,
          grupo: fd.grupo,
          tipo_gas: fd.grupo,
          descripcion: fd.grupo,
          capacidad: fd.capacidad,
          fecha_vto: fd.fecha_vto,
          propiedad: fd.propiedad,
          cliente_id: fd.cliente_id || null,
          retener: fd.retener ? 1 : 0,
          estado: "vacio",
        } });
        toast("Tubo cargado (queda vacío)");
      }
      cerrarModal();
      await cargarCatalogos();
      route();
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaTubo(id) {
  setNav("catalogo");
  const [data, coms] = await Promise.all([
    api("/api/tubos/" + id),
    api("/api/tubos/" + id + "/comentarios").catch(() => ({ comentarios: [] })),
  ]);
  const t = data.tubo;
  const comentarios = coms.comentarios || [];
  const llenado = estadoLlenado(t);
  app().innerHTML = `
    <p class="fac-nav-row"><a class="btn ghost" href="#/catalogo?lista=1&tipo=tubo">← Volver a tubos y artículos</a></p>
    <h1>Tubo ${esc(t.numero)}</h1>
    <p class="lead"><b>${esc(t.articulo_gas || t.grupo || "—")}</b>
      · ${esc(t.articulo_codigo)} · ${esc(t.articulo_descripcion || "")}
      ${t.capacidad ? ` · <b>${esc(t.capacidad)} m³</b>` : ""}</p>
    <div class="grid two">
      <div class="card">
        <p>${badge(llenado)} · Dónde está: <b>${esc(dondeEstaTubo(t))}</b>
          ${Number(t.retener) || Number(t.articulo_retener) ? ` · <span class="retener-warn" title="Retener">⚠ Retener</span>` : ""}</p>
        <p><b>Propiedad:</b> ${t.propiedad === "cliente"
          ? `Cliente · ${esc(t.propietario_codigo || t.cliente_codigo || "")} ${esc(t.propietario_nombre || t.cliente_nombre || "")}`
          : "Gasonor (GN)"}</p>
        <p><b>Gas:</b> ${esc(t.articulo_gas || t.grupo || "—")}</p>
        <p><b>Capacidad:</b> <span class="mono">${esc(t.capacidad || "—")}</span></p>
        <p><b>Lote:</b> <span class="mono">${esc(t.lote || "—")}</span> &nbsp; <b>Vto.:</b> <span class="mono">${fmtFecha(t.fecha_vto) || "—"}</span></p>
        <p><b>Notas fijas:</b> ${esc(t.notas || "—")}</p>
        <div class="toolbar">
          <button class="btn secondary" id="btn-editar">Editar datos</button>
          ${t.activo ? `<button class="btn danger" id="btn-baja">Dar de baja</button>` : ""}
        </div>
      </div>
      <div class="card">
        <h3>Historial de trazabilidad</h3>
        <table>
          <thead><tr><th>Fecha</th><th>Movim.</th><th>Cliente</th><th>Lote</th></tr></thead>
          <tbody>
            ${data.movimientos.map((m) => `
              <tr>
                <td class="mono">${fmtFecha(m.fecha)}</td>
                <td>${esc(TIPOS[m.tipo] || m.tipo)}</td>
                <td>${esc(m.cliente_nombre || "—")}</td>
                <td class="mono">${esc(m.lote || "—")}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">Comentarios del artículo / tubo</h3>
      <p class="lead">Dejá un registro con fecha y hora ante cualquier inconveniente.</p>
      <form id="form-tubo-com" class="toolbar" style="align-items:end;gap:8px">
        <div class="field" style="flex:1;min-width:220px"><label>Nuevo comentario</label>
          <input name="texto" required placeholder="Ej. Rayado en válvula, reclamo cliente…" autocomplete="off">
        </div>
        <button class="btn copper" type="submit">Agregar</button>
      </form>
      <ul class="tubo-coms">
        ${comentarios.map((c) => `
          <li>
            <div class="tubo-com-meta"><span class="mono">${esc(c.creado_en || "")}</span>
              ${c.usuario_nombre ? ` · ${esc(c.usuario_nombre)}` : ""}</div>
            <div>${esc(c.texto)}</div>
          </li>`).join("") || `<li class="empty">Sin comentarios todavía.</li>`}
      </ul>
    </div>`;
  $("#form-tubo-com").onsubmit = async (e) => {
    e.preventDefault();
    const texto = new FormData(e.target).get("texto");
    try {
      await api("/api/tubos/" + id + "/comentarios", { method: "POST", body: { texto } });
      toast("Comentario guardado");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#btn-editar").onclick = async () => {
    let provs = [];
    try {
      provs = (await api("/api/proveedores")).proveedores || [];
    } catch (_) { /* ok */ }
    abrirModal(`
      <h2>Editar tubo ${esc(t.numero)}</h2>
      <form id="form-edit" class="grid form">
        ${htmlBuscaArticulo({ id: t.articulo_id, codigo: t.articulo_codigo, descripcion: t.articulo_descripcion })}
        <div class="field"><label>Número</label><input name="numero" value="${esc(t.numero)}" required></div>
        <div class="field"><label>Estado (lleno)</label>
          <select name="llenado" id="ficha-estado">
            <option value="vacio" ${estadoLlenado(t) === "vacio" ? "selected" : ""}>Vacío</option>
            <option value="cargado" ${estadoLlenado(t) === "cargado" ? "selected" : ""}>Cargado</option>
          </select>
          <small class="hint">Dónde está: <b>${esc(dondeEstaTubo(t))}</b></small>
        </div>
        <div class="field full" id="ficha-wrap-planta" ${t.estado === "en_planta" ? "" : "hidden"}>
          <label>Planta / proveedor</label>
          <select name="proveedor_id" id="ficha-proveedor">
            <option value="">Elegí la planta…</option>
            ${optsProveedores(provs, t.proveedor_id)}
          </select>
          <small class="hint">Si ya está en planta, podés cambiar de proveedor acá.</small>
        </div>
        <div class="field"><label>Lote</label><input name="lote" value="${esc(t.lote || "")}"></div>
        <div class="field"><label>Vencimiento</label><input name="fecha_vto" type="date" value="${esc(t.fecha_vto || "")}"></div>
        <div class="field"><label>Propiedad</label>
          <select name="propiedad" id="ficha-propiedad">
            <option value="empresa" ${t.propiedad !== "cliente" ? "selected" : ""}>De la empresa</option>
            <option value="cliente" ${t.propiedad === "cliente" ? "selected" : ""}>Del cliente</option>
          </select>
        </div>
        <div class="field full" id="ficha-wrap-cliente" ${t.propiedad === "cliente" ? "" : "hidden"}>
          <label>Cliente propietario</label>
          <div class="cli-suggest">
            <input id="ficha-cli-busca" value="${esc(t.cliente_nombre || "")}" placeholder="Escribí nombre del cliente…" autocomplete="off">
            <input type="hidden" name="cliente_id" id="ficha-cli-id" value="${t.cliente_id || ""}">
            <ul id="ficha-cli-lista" hidden></ul>
          </div>
          <small class="hint">Obligatorio si es del cliente: queda enlazado a su ficha.</small>
        </div>
        <div class="field"><label class="check-inline"><input type="checkbox" name="retener" value="1" ${Number(t.retener) ? "checked" : ""}> Retener (nuestro / robado)</label></div>
        <div class="field full"><label>Notas</label><textarea name="notas" rows="2">${esc(t.notas || "")}</textarea></div>
        <div class="field full"><small class="hint">Si pasás a “En planta” desde otro estado, te va a pedir la planta en una advertencia.</small></div>
        <div class="field full"><button class="btn" type="submit">Guardar</button></div>
      </form>
      <div id="aviso-ficha-estado" class="aviso-salida-planta" hidden></div>`);
    const sync = () => {
      const wrap = $("#ficha-wrap-planta");
      if (!wrap) return;
      wrap.hidden = t.estado !== "en_planta";
    };
    const syncProp = () => {
      const wrap = $("#ficha-wrap-cliente");
      if (wrap) wrap.hidden = ($("#ficha-propiedad")?.value || "") !== "cliente";
    };
    $("#ficha-propiedad").onchange = syncProp;
    sync();
    syncProp();
    bindBusquedaClienteSimple("#ficha-cli-busca", "#ficha-cli-id", "#ficha-cli-lista");
    bindBuscaArticulo();
    $("#form-edit").onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      body.retener = e.target.retener?.checked ? 1 : 0;
      body.articulo_id = Number($("#art-id")?.value || body.articulo_id || 0);
      if (!body.articulo_id) return toast("Elegí el artículo escribiendo el código nuestro", true);
      body.cliente_id = body.cliente_id || $("#ficha-cli-id")?.value || "";
      body.llenado = body.llenado || estadoLlenado(t);
      body.estado = body.llenado;
      if (t.estado === "en_planta") body.proveedor_id = body.proveedor_id || t.proveedor_id;
      const guardar = async () => {
        if (body.propiedad === "cliente") {
          if (!body.cliente_id) return toast("Elegí de qué cliente es el tubo", true);
          body.cliente_id = Number(body.cliente_id);
          body.propietario_cliente_id = body.cliente_id;
        } else if (body.llenado !== "cargado" || t.estado !== "en_cliente") {
          if (t.estado !== "en_cliente") body.cliente_id = null;
        }
        if (t.estado === "en_planta" && body.llenado === "vacio") {
          if (!body.proveedor_id) return toast("Elegí a qué planta va el tubo", true);
          body.proveedor_id = Number(body.proveedor_id);
        }
        try {
          await api("/api/tubos/" + t.id, { method: "PUT", body });
          cerrarModal(); toast("Tubo actualizado"); route();
        } catch (err) { toast(err.message, true); }
      };
      await guardar();
    };
  };
  const baja = $("#btn-baja");
  if (baja) baja.onclick = async () => {
    if (!confirm("¿Sacar este tubo de circulación?")) return;
    try {
      await api("/api/tubos/" + t.id, { method: "PUT", body: { activo: 0 } });
      toast("Tubo dado de baja"); location.hash = "#/catalogo?tipo=tubo";
    } catch (err) { toast(err.message, true); }
  };
}

function tablaTubosCliente(rows, vacio) {
  if (!rows.length) return `<p class="empty">${esc(vacio)}</p>`;
  return `<table>
    <thead><tr><th>Número</th><th>Código art.</th><th>Artículo / gas</th><th>Dueño</th><th>Estado</th><th>Lote</th><th>Vto.</th></tr></thead>
    <tbody>
      ${rows.map((t) => `
        <tr>
          <td class="mono"><a href="#/tubo/${t.id}">${esc(t.numero)}</a></td>
          <td class="mono"><a href="#/catalogo?tipo=tubo&q=${encodeURIComponent(t.articulo_codigo || "")}">${esc(t.articulo_codigo)}</a></td>
          <td>${esc(t.articulo_descripcion)}</td>
          <td><span class="badge ${t.propiedad === "cliente" ? "cliente" : "empresa"}">${t.propiedad === "cliente" ? "Propio (S/P)" : "Gasonor (GN)"}</span></td>
          <td>${badge(t.estado)}</td>
          <td class="mono">${esc(t.lote || "—")}</td>
          <td class="mono">${fmtFecha(t.fecha_vto) || "—"}</td>
        </tr>`).join("")}
    </tbody>
  </table>`;
}

async function vistaClienteFicha(id, params) {
  setNav("clientes");
  const tab = params.get("tab") || "resumen";
  const data = await api("/api/clientes/" + id);
  const c = data.cliente;
  const r = data.resumen || {};
  const tubosGn = data.tubos_gn || [];
  const tubosPropios = data.tubos_propios || [];
  const propiosEnPoder = tubosPropios.filter((t) => t.estado === "en_cliente");
  const deudas = data.deudas || [];
  const segOn = !!r.seguimiento_activo;
  const ult = r.ultimo_movimiento;
  app().innerHTML = `
    <p><a href="#/clientes">← Clientes</a></p>
    <div class="cli-ficha-head">
      <div>
        <h1>${esc(c.nombre)}</h1>
        ${c.razon_social && c.razon_social !== c.nombre ? `<p class="lead" style="margin:0 0 4px">Razón social: <b>${esc(c.razon_social)}</b></p>` : ""}
        <p class="lead">
          ${c.codigo ? "Código <b>" + esc(c.codigo) + "</b> · " : ""}
          ${esc(c.direccion_facturacion || c.direccion || "Sin dirección")}
          ${c.codigo_postal ? " · CP " + esc(c.codigo_postal) : ""}
          ${c.localidad ? " · " + esc(c.localidad) : ""}
          ${c.cuit ? " · CUIT " + esc(c.cuit) : ""}
          ${c.telefono ? " · " + esc(c.telefono) : ""}
          ${c.factura_tipo ? " · " + esc(etiquetaFacturaTipo(c.factura_tipo)) : ""}
          · ${c.rubro === "medicinal" ? "Medicinal" : "Industrial"}
          ${c.activo ? "" : " · <em>Inactivo</em>"}
        </p>
        <p class="cli-alta">${c.creado_en ? "Alta " + esc(fmtFecha(c.creado_en, false)) : "Alta sin fecha"}${c.creado_por_nombre || c.creado_por_usuario ? " · " + esc(c.creado_por_nombre || c.creado_por_usuario) : " · usuario no registrado"}</p>
      </div>
      <div class="toolbar">
        ${["tubos", "historial", "prospeccion"].includes(tab) ? htmlBadgeNotasCliente(c.id, c.notas_count, true) : ""}
        <button type="button" class="btn ${segOn ? "copper" : "secondary"}" id="btn-seg-head" title="Clientes en seguimiento">
          ${segOn ? "✓ En seguimiento" : "☐ Seguimiento"}
        </button>
        <a class="btn secondary" href="#/cliente/despacho">Despachar</a>
        <a class="btn secondary" href="#/cliente/recepcion">Recepcionar</a>
        <a class="btn secondary" href="#/deudas?cliente_id=${c.id}">Cuenta corriente</a>
      </div>
    </div>
    ${deudas.length ? `
      <a class="banner-deuda" href="#/deudas?cliente_id=${c.id}">
        <strong>Deuda activa · ${money(r.deuda_total)}</strong>
        <span>${deudas.map((d) => `${esc(d.numero_txt)} · ${money(d.saldo)} · desde ${esc(fmtFecha(d.fecha))}`).join(" · ")}</span>
      </a>` : `<div class="banner-ok">Sin deudas activas</div>`}
    <div class="grid bruto-mes">
      <div class="card stat"><small>Último movimiento</small>
        <div class="n" style="font-size:1.05rem">${ult ? esc(fmtFecha(ult.fecha)) : "—"}</div>
        <small>${ult ? esc((TIPOS[ult.tipo] || ult.tipo || "") + (ult.detalle ? " · " + ult.detalle : "")) : "Sin movimientos"}</small>
      </div>
      <div class="card stat cargado"><small>Compras últimos 3 meses</small>
        <div class="n" style="font-size:1.2rem">${money(r.compra_3m || 0)}</div>
        <small>${r.n_compra_3m || 0} cobro(s)</small>
      </div>
      <div class="card stat en_cliente"><small>Tubos GN en poder</small><div class="n">${r.en_cliente_gn ?? tubosGn.length}</div></div>
      <div class="card stat cliente"><small>Propios en poder</small><div class="n">${r.propios_en_poder ?? propiosEnPoder.length}</div></div>
    </div>
    <div class="tabs">
      <button data-tab="resumen" class="${tab === "resumen" ? "active" : ""}">Datos</button>
      <button data-tab="tubos" class="${tab === "tubos" ? "active" : ""}">Tubos (${tubosGn.length + tubosPropios.length})</button>
      <button data-tab="historial" class="${tab === "historial" ? "active" : ""}">Historial</button>
      <button data-tab="prospeccion" class="${tab === "prospeccion" ? "active" : ""}">Prospección${segOn ? " · ON" : ""}</button>
    </div>
    <div id="cli-tab"></div>`;

  app().querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { location.hash = "#/clientes/" + id + "?tab=" + b.dataset.tab; };
  });
  const toggleSeg = async () => {
    try {
      await api("/api/prospeccion/clientes/" + id + "/activar", { method: "PUT", body: { activo: !segOn } });
      toast(segOn ? "Sacado de seguimiento" : "Cliente en seguimiento");
      location.hash = "#/clientes/" + id + (tab === "prospeccion" ? "?tab=prospeccion" : "");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#btn-seg-head")?.addEventListener("click", toggleSeg);
  app().querySelector(".cli-ficha-head [data-cli-notas]")?.addEventListener("click", () => abrirNotasCliente({ id: c.id, nombre: c.nombre }));
  const box = $("#cli-tab");

  if (tab === "tubos") {
    box.innerHTML = `
      <div class="card">
        <div class="toolbar">
          <button class="btn copper" type="button" id="btn-asig-tubo">Asignar tubo existente</button>
          <a class="btn secondary" href="#/cliente/despacho">Despacho a cliente</a>
          <a class="btn secondary" href="#/cliente/recepcion">Recepción de cliente</a>
        </div>
        <h3>GN en su poder (${tubosGn.length})</h3>
        ${tubosGn.length ? `<p class="mono" style="font-size:1.1rem;font-weight:700">${tubosGn.map((t) => esc(t.numero)).join(" · ")}</p>` : ""}
        ${tablaTubosCliente(tubosGn, "No tiene tubos GN ahora.")}
        <h3 style="margin-top:18px">Envases propios (${tubosPropios.length})</h3>
        ${tablaTubosCliente(tubosPropios, "No hay envases propios registrados.")}
      </div>`;
    $("#btn-asig-tubo").onclick = () => {
      abrirModal(`
        <h2>Asignar tubo existente</h2>
        <form id="form-asig" class="grid form">
          <div class="field full"><label>Número de tubo</label><input name="numero" required autocomplete="off"></div>
          <div class="field full"><label>Cómo se asigna</label>
            <select name="como">
              <option value="gn">Tubo GN (queda en el cliente)</option>
              <option value="propio">Envase propio del cliente (S/P)</option>
            </select>
          </div>
          <div class="field full"><button class="btn copper" type="submit">Asignar</button></div>
        </form>`);
      $("#form-asig").onsubmit = async (e) => {
        e.preventDefault();
        try {
          const res = await api("/api/clientes/" + id + "/asignar-tubos", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
          cerrarModal(); toast("Asignados: " + res.cantidad); route();
        } catch (err) { toast(err.message, true); }
      };
    };
  } else if (tab === "historial") {
    const movs = data.movimientos || [];
    const comps = data.comprobantes || [];
    const cobros = data.cobros || [];
    const ventas = data.ventas || [];
    const linea = [
      ...movs.map((m) => ({
        sort: `${m.fecha}-1-${String(m.id).padStart(8, "0")}`,
        fecha: m.fecha, hora: "",
        titulo: TIPOS[m.tipo] || m.tipo,
        detalle: [m.tubo_numero ? `Tubo ${m.tubo_numero}` : "", m.articulo_codigo || "", m.observaciones || ""].filter(Boolean).join(" · "),
        monto: null, badge: "",
      })),
      ...comps.map((x) => {
        const nc = String(x.tipo || "").startsWith("nota_credito");
        const anu = x.estado === "anulado";
        return {
          sort: `${x.fecha}-2-${String(x.id).padStart(8, "0")}`,
          fecha: x.fecha, hora: "",
          titulo: (nc ? "Nota de crédito" : anu ? "Factura anulada" : (x.tipo_label || x.tipo || "Comprobante")) + " " + (x.numero_txt || ""),
          detalle: x.cae ? `CAE ${x.cae}` : (x.estado || ""),
          monto: x.total, salida: nc, badge: nc || anu ? "badge-fact" : (x.cae ? "badge-okfact" : "badge-fact"),
          fila: nc || anu ? "fila-nc" : "",
        };
      }),
      ...cobros.map((x) => ({
        sort: `${x.fecha}-3-${String(x.id).padStart(8, "0")}`,
        fecha: x.fecha, hora: x.hora || "",
        titulo: "Pago de deuda",
        detalle: etiquetaMedio(x.medio_pago) + (x.observaciones ? " · " + x.observaciones : ""),
        monto: x.total, badge: "badge-okfact",
      })),
      ...ventas.map((v) => ({
        sort: `${v.fecha}-4-${String(v.id).padStart(8, "0")}`,
        fecha: v.fecha, hora: v.hora || "",
        titulo: v.tipo === "salida" ? "Salida de caja" : "Cobro / venta",
        detalle: v.descripcion || "",
        monto: v.total, salida: v.tipo === "salida", badge: "badge-fact",
      })),
    ].sort((a, b) => (a.sort < b.sort ? 1 : -1));
    box.innerHTML = `
      <div class="card table-wrap">
        <h3 style="margin-top:0">Historial</h3>
        <p class="lead">Entrada y salida de envases, facturas / deudas y pagos.</p>
        <table>
          <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th>Importe</th></tr></thead>
          <tbody>
            ${linea.map((x) => `
              <tr class="${esc(x.fila || "")}">
                <td class="mono">${fmtFecha(x.fecha)}${x.hora ? " " + esc(x.hora) : ""}</td>
                <td><span class="badge ${x.badge || ""}">${esc(x.titulo)}</span></td>
                <td>${esc(x.detalle)}</td>
                <td class="mono">${x.monto == null ? "—" : (x.salida ? "−" : "") + money(x.monto)}</td>
              </tr>`).join("") || `<tr><td colspan="4" class="empty">Sin historial.</td></tr>`}
          </tbody>
        </table>
      </div>`;
  } else if (tab === "prospeccion") {
    const notas = data.seguimiento || [];
    box.innerHTML = `
      <div class="card">
        <div class="toolbar" style="justify-content:space-between">
          <div>
            <h3 style="margin:0">Seguimiento comercial</h3>
            <p class="lead" style="margin:6px 0 0">${segOn ? "Prospección activa: este cliente entra en la agenda y en rojo si no hay novedades." : "Activá la prospección para llevar un seguimiento más detallado."}</p>
          </div>
          <button type="button" class="btn ${segOn ? "copper" : "secondary"}" id="btn-seg-toggle">${segOn ? "✓ En seguimiento" : "☐ Marcar seguimiento"}</button>
        </div>
        ${segOn ? `
          <form id="form-cli-nota" class="grid form" style="margin-top:14px">
            <div class="field"><label>Tipo</label>
              <select name="clase">
                <option value="llamada">Llamada</option>
                <option value="visita">Visita</option>
                <option value="nota">Nota</option>
                <option value="tarea">Tarea</option>
              </select>
            </div>
            <div class="field"><label>Fecha del contacto</label><input name="fecha" type="date" value="${hoyInput()}"></div>
            <div class="field full"><label>Comentario del contacto</label><input name="detalle" required placeholder="Qué se habló o se acordó"></div>
            <div class="field"><label>Agendar visita / llamado</label><input name="proxima_fecha" type="date"></div>
            <div class="field"><label>Hora</label><input name="proxima_hora" type="time"></div>
            <div class="field full"><label>Qué hay que hacer</label><input name="proxima_detalle" placeholder="Volver a llamar, pasar a ver…"></div>
            <div class="field full toolbar">
              <button class="btn copper" type="submit">Guardar contacto</button>
              <a class="btn secondary" href="#/calendario">Abrir calendario</a>
            </div>
          </form>
          <div class="table-wrap" style="margin-top:16px">
            <table>
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Comentario</th><th>Agenda</th></tr></thead>
              <tbody>
                ${notas.map((n) => `
                  <tr>
                    <td class="mono">${esc(fmtFecha(n.fecha))} ${esc(n.hora || "")}</td>
                    <td>${esc(n.clase)}</td>
                    <td>${esc(n.detalle)}</td>
                    <td>${n.proxima_fecha ? `<a href="#/calendario?dia=${esc(n.proxima_fecha)}">${esc(fmtFecha(n.proxima_fecha))}</a> ${esc(n.proxima_detalle || "")}` : "—"}</td>
                  </tr>`).join("") || `<tr><td colspan="4" class="empty">Todavía no hay contactos.</td></tr>`}
              </tbody>
            </table>
          </div>` : ""}
      </div>`;
    $("#btn-seg-toggle").onclick = toggleSeg;
    $("#form-cli-nota")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      body.cliente_id = Number(id);
      try {
        await api("/api/prospeccion/notas", { method: "POST", body });
        toast(body.proxima_fecha ? "Contacto guardado y actividad en el calendario" : "Contacto guardado");
        route();
      } catch (err) { toast(err.message, true); }
    });
  } else {
    const conds = (await api("/api/caja/condiciones").catch(() => ({ condiciones: [] }))).condiciones || [];
    box.innerHTML = `
      <div class="card">
        <h3 style="margin-top:0">Datos del cliente</h3>
        <form id="form-cli-edit" class="grid form">
          ${htmlCamposCliente(c, conds, { activo: true })}
          <div class="field full"><button class="btn" type="submit">Guardar cambios</button></div>
        </form>
      </div>`;
    $("#form-cli-edit").onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      body.activo = body.activo === "1";
      if (!body.condicion_pago_id) body.condicion_pago_id = null;
      try {
        await api("/api/clientes/" + c.id, { method: "PUT", body });
        toast("Cliente actualizado");
        route();
      } catch (err) { toast(err.message, true); }
    };
    vincularFichaCliente($("#form-cli-edit"));
  }
}

function htmlRankingClientes(titulo, filas, vacio, valor) {
  return `
    <div class="card">
      <h3 style="margin-top:0">${esc(titulo)}</h3>
      ${filas.length ? `<table>
        <tbody>
          ${filas.map((c) => `
            <tr>
              <td><a href="#/clientes/${c.id}"><b>${esc(c.nombre)}</b></a></td>
              <td class="mono" style="text-align:right">${valor(c)}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p class="empty">${esc(vacio)}</p>`}
    </div>`;
}

function abrirAyudaExcelClientes() {
  abrirModal(`
    <h2>Cargar clientes desde Excel</h2>
    <p class="lead">El archivo no borra la base. Si el nombre ya existe, actualiza los datos. Si es nuevo, lo agrega.</p>
    <ol class="lead">
      <li>Descargá la <a href="/api/clientes/plantilla.xlsx">plantilla Excel</a>.</li>
      <li>La primera fila tiene que ser el encabezado: <b>Nombre</b>, CUIT, Direccion, Telefono, Localidad, Provincia, Codigo.</li>
      <li>Nombre es obligatorio. El resto puede ir vacío.</li>
      <li>Guardá el archivo como <b>.xlsx</b> (no .xls).</li>
      <li>También sirve la planilla vieja de Gasonor: las dos primeras filas son título y desde la tercera van código, nombre, documento, dirección, código postal, localidad, provincia y teléfono.</li>
    </ol>
    <form id="form-excel-cli">
      <div class="field"><label>Archivo .xlsx</label><input name="archivo" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required></div>
      <button class="btn copper" type="submit">Subir base</button>
    </form>`);
  $("#form-excel-cli").onsubmit = async (e) => {
    e.preventDefault();
    const archivo = e.target.archivo.files[0];
    if (!archivo) return;
    const fd = new FormData();
    fd.append("archivo", archivo);
    try {
      const res = await fetch("/api/clientes/excel", { method: "POST", credentials: "same-origin", body: fd });
      const data = await res.json().catch(() => ({ ok: false, error: "No se pudo leer la respuesta" }));
      if (!res.ok || data.ok === false) throw new Error(data.error || "No se pudo importar");
      cerrarModal();
      toast(`Listo: ${data.nuevos || 0} nuevos, ${data.actualizados || 0} actualizados`);
      route();
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaClientes(params) {
  setNav("clientes");
  const q = params.get("q") || "";
  const soloActivos = params.get("inactivos") !== "1";
  const conTubos = params.get("con_tubos") === "1";
  const camposBusca = { codigo: "Código", nombre: "Nombre", cuit: "CUIT" };
  const campo = camposBusca[params.get("campo")] ? params.get("campo") : "nombre";
  const phCampo = { codigo: "Código del cliente…", nombre: "Nombre o razón social…", cuit: "CUIT (con o sin guiones)…" };
  const qs = new URLSearchParams();
  if (!soloActivos) qs.set("todos", "1");
  if (q) { qs.set("q", q); qs.set("campo", campo); }
  if (conTubos) qs.set("con_tubos", "1");
  const data = await api("/api/clientes" + (qs.toString() ? "?" + qs.toString() : ""));
  const listas = [
    ["base", "Base de clientes", "Todos los clientes activos con código, nombre, CUIT, dirección y teléfono."],
    ["gn", "Con tubos GN", "Clientes que tienen cilindros de Gasonor en su poder."],
    ["propios", "Con envases propios", "Clientes con envases propios (S/P) registrados."],
    ["compraron", "Compraron este mes", "Clientes con cobros o ventas en el mes actual."],
    ["sin_compra", "Tubos y sin compra", "Tienen tubos GN y este mes no compraron."],
    ["deuda", "Con deuda", "Clientes con saldo pendiente en cuenta corriente."],
  ];
  app().innerHTML = `
    ${htmlMigasCatalogo("Clientes")}
    <h1>Clientes</h1>
    <div class="card cli-busca-card">
      <form id="f-cli-q" class="toolbar cli-busca-bar">
        <div class="field"><label>Buscar por</label>
          <div class="seg" id="cli-campo">
            ${Object.entries(camposBusca).map(([k, n]) => `<button type="button" data-campo="${k}" class="${k === campo ? "on" : ""}">${n}</button>`).join("")}
          </div>
          <input type="hidden" name="campo" value="${campo}">
        </div>
        <div class="field" style="flex:1.6"><label id="cli-q-label">${camposBusca[campo]}</label>
          <input name="q" value="${esc(q)}" placeholder="${phCampo[campo]}" ${campo === "cuit" || campo === "codigo" ? 'class="mono"' : ""} autocomplete="off" autofocus>
        </div>
        <div class="field"><label>Filtro</label>
          <select name="con_tubos">
            <option value="" ${conTubos ? "" : "selected"}>Todos</option>
            <option value="1" ${conTubos ? "selected" : ""}>Con tubos</option>
          </select>
        </div>
        <div class="field"><label>Estado</label>
          <select name="inactivos">
            <option value="" ${soloActivos ? "selected" : ""}>Solo activos</option>
            <option value="1" ${soloActivos ? "" : "selected"}>Incluir inactivos</option>
          </select>
        </div>
        <button class="btn" type="submit">Buscar</button>
        <button class="btn copper" type="button" id="btn-nuevo-cli">+ Nuevo</button>
        <div class="dl-menu">
          <button type="button" class="btn secondary btn-dl" id="btn-dl-cli" title="Descargar listados">⬇ Descargar ▾</button>
          <div class="dl-panel" id="dl-panel" hidden>
            ${listas.map(([k, nom, tip]) => `
              <a class="dl-item" href="/api/clientes.csv?lista=${k}" title="${esc(tip)}">
                <strong>${esc(nom)}</strong>
                <small>${esc(tip)}</small>
              </a>`).join("")}
            <button type="button" class="dl-item" id="btn-excel-cli" title="Subí un Excel para agregar o actualizar clientes sin borrar la base.">
              <strong>Cargar Excel…</strong>
              <small>Importar o actualizar clientes desde planilla</small>
            </button>
          </div>
        </div>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Código</th><th>Nombre</th><th>Dirección / CUIT</th><th>Tubos GN</th><th>Envases propios</th><th></th></tr></thead>
          <tbody>
            ${data.clientes.map((c) => `
              <tr class="${c.activo ? "" : "muted"}">
                <td class="mono">${esc(c.codigo || "—")}</td>
                <td><a href="#/clientes/${c.id}"><b>${esc(c.nombre)}</b></a> ${htmlBadgeNotasCliente(c.id, c.notas_count)}${c.razon_social && c.razon_social !== c.nombre ? `<br><small>Razón social: ${esc(c.razon_social)}</small>` : ""}</td>
                <td>${esc(c.direccion || "—")}${c.cuit ? `<br><small>CUIT ${esc(c.cuit)}</small>` : ""}</td>
                <td class="mono">${c.tubos_gn ?? 0}</td>
                <td class="mono">${c.tubos_registrados_propios ?? 0}</td>
                <td class="actions">
                  <a class="btn ghost" href="#/clientes/${c.id}">Abrir</a>
                  ${c.activo ? `<button class="btn danger ghost" type="button" data-del-cli="${c.id}">Baja</button>` : ""}
                </td>
              </tr>`).join("") || `<tr><td colspan="6" class="empty">${q ? `No hay clientes con ese ${camposBusca[campo].toLowerCase()}.` : "Escribí para buscar o mirá los primeros de la lista."}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  $("#f-cli-q").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const parts = [];
    const qq = fd.get("q") || "";
    if (qq) parts.push("q=" + encodeURIComponent(qq));
    parts.push("campo=" + encodeURIComponent(fd.get("campo") || "nombre"));
    if (fd.get("con_tubos") === "1") parts.push("con_tubos=1");
    if (fd.get("inactivos") === "1") parts.push("inactivos=1");
    location.hash = "#/clientes" + (parts.length ? "?" + parts.join("&") : "");
  };
  $$("#cli-campo [data-campo]").forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.campo;
      $$("#cli-campo [data-campo]").forEach((x) => x.classList.toggle("on", x === b));
      const form = $("#f-cli-q");
      form.campo.value = k;
      $("#cli-q-label").textContent = camposBusca[k];
      form.q.placeholder = phCampo[k];
      form.q.classList.toggle("mono", k !== "nombre");
      if (form.q.value.trim()) form.requestSubmit();
      else form.q.focus();
    };
  });
  const panel = $("#dl-panel");
  $("#btn-dl-cli").onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    panel.hidden = !panel.hidden;
  };
  panel.addEventListener("click", (e) => e.stopPropagation());
  const cerrarDl = () => { panel.hidden = true; };
  setTimeout(() => document.addEventListener("click", cerrarDl, { once: true }), 0);
  $("#btn-excel-cli")?.addEventListener("click", abrirAyudaExcelClientes);
  $$("[data-cli-notas]", app()).forEach((b) => {
    b.onclick = () => abrirNotasCliente({ id: b.dataset.cliNotas });
  });
  $("#btn-nuevo-cli").onclick = async () => {
    const conds = (await api("/api/caja/condiciones").catch(() => ({ condiciones: [] }))).condiciones || [];
    abrirModal(`
      <h2>Nuevo cliente</h2>
      <form id="form-cli-nuevo" class="grid form">
        ${htmlCamposCliente({}, conds)}
        <div class="field full"><button class="btn copper" type="submit">Crear cliente</button></div>
      </form>`);
    vincularFichaCliente($("#form-cli-nuevo"));
    $("#form-cli-nuevo").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/clientes", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
        cerrarModal();
        toast("Cliente creado");
        await cargarCatalogos();
        location.hash = "#/clientes/" + r.cliente.id;
      } catch (err) { toast(err.message, true); }
    };
  };
  app().querySelectorAll("[data-del-cli]").forEach((btn) => {
    btn.onclick = async () => {
      const c = data.clientes.find((x) => String(x.id) === btn.dataset.delCli);
      if (!confirm(`¿Dar de baja a ${c?.nombre || "este cliente"}?\nDejará de aparecer en la lista (sirve para borrar duplicados).`)) return;
      try {
        const r = await api("/api/clientes/" + btn.dataset.delCli, { method: "DELETE" });
        toast(r.aviso || "Cliente dado de baja");
        await cargarCatalogos();
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

async function vistaEnvios(tipo) {
  setNav(tipo === "planta" ? "envios-planta" : "envios-cliente");
  const esPlanta = tipo === "planta";
  app().innerHTML = `
    <h1>${esPlanta ? "Planta" : "Cliente"}</h1>
    <p class="lead">Elegí la operación.</p>
    <div class="grid form envios-hub">
      <a class="card envio-pick despacho" href="#/${esPlanta ? "planta" : "cliente"}/despacho">
        <strong>Despacho</strong>
        <p class="lead">${esPlanta ? "Enviar tubos a planta de carga" : "Salida de tubos cargados a un cliente"}</p>
      </a>
      <a class="card envio-pick recepcion" href="#/${esPlanta ? "planta" : "cliente"}/recepcion">
        <strong>Recepción</strong>
        <p class="lead">${esPlanta ? "Retorno de tubos cargados desde planta" : "Ingreso de tubos que vuelven del cliente"}</p>
      </a>
    </div>
    ${rolActual() === "admin" ? `
      <p class="lead" style="margin-top:18px">También podés operar por lotes en la PC:</p>
      <p>
        <a class="btn secondary" href="#/operaciones?tab=${esPlanta ? "planta" : "cliente"}">Ciclo — ${esPlanta ? "despacho a planta" : "despacho a cliente"}</a>
        <a class="btn ghost" href="#/operaciones?tab=${esPlanta ? "retorno" : "vacio"}">Ciclo — ${esPlanta ? "recepción de planta" : "recepción de cliente"}</a>
      </p>` : ""}`;
}

async function vistaOperaciones(params) {
  const tab = params.get("tab") || "retorno";
  const navTab = tab === "cargar" ? "cargar" : tab;
  setNav("ciclo-" + (navTab === "retorno" ? "retorno" : navTab === "cliente" ? "cliente" : navTab === "vacio" ? "vacio" : navTab === "planta" ? "planta" : "retorno"));
  const q = params.get("q") || "";
  app().innerHTML = `
    <h1>Ciclo de tubos</h1>
    <p class="lead">Lleno llega de planta → se manda a cliente → vuelve vacío → sale a planta. Cada paso queda en el informe de expedición (solo lectura).</p>
    <div class="tabs">
      <button data-tab="retorno" class="${tab === "retorno" ? "active" : ""}">1. Recibir lleno</button>
      <button data-tab="cliente" class="${tab === "cliente" ? "active" : ""}">2. Enviar a cliente</button>
      <button data-tab="vacio" class="${tab === "vacio" ? "active" : ""}">3. Recibir vacío</button>
      <button data-tab="planta" class="${tab === "planta" ? "active" : ""}">4. Enviar a planta</button>
    </div>
    <div id="op-box" class="card">Cargando…</div>`;
  app().querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { location.hash = "#/operaciones?tab=" + b.dataset.tab; };
  });
  const box = $("#op-box");
  const qop = encodeURIComponent(q);
  if (tab === "cargar") {
    const data = await api("/api/tubos?estado=vacio" + (q ? "&q=" + qop : ""));
    box.innerHTML = `
      <h3>Vacíos en empresa — marcar como cargados</h3>
      <form id="op-form">
        <div class="toolbar">
          <div class="field"><label>Fecha de carga</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field"><label>Lote</label><input name="lote" placeholder="C012-943"></div>
          <div class="field"><label>Vto.</label><input name="fecha_vto" type="date"></div>
          <div class="field"><label>Buscar tubo</label><input id="op-q" value="${esc(q)}" placeholder="Número"></div>
          <button class="btn copper" type="submit">Registrar carga</button>
        </div>
        ${tablaTubos(data.tubos, { check: true })}
      </form>`;
    $("#op-q").onchange = () => { location.hash = "#/operaciones?tab=cargar&q=" + encodeURIComponent($("#op-q").value.trim()); };
    $("#op-form").onsubmit = (e) => enviarOp(e, "/api/operaciones/cargar-empresa");
  } else if (tab === "planta") {
    const [data, provs] = await Promise.all([
      api("/api/tubos?estado=vacio,cargado" + (q ? "&q=" + qop : "")),
      api("/api/proveedores"),
    ]);
    const lista = data.tubos || [];
    box.innerHTML = `
      <h3>Despacho a planta</h3>
      <p class="lead">Ingreso manual sencillo: agregá el número (o cód. proveedor) de cada tubo cargado o vacío que mandás a planta.</p>
      <form id="op-form">
        <div class="toolbar">
          <div class="field"><label>Planta destino</label>
            <select name="proveedor_id" id="pl-prov" required>
              <option value="">Elegir planta…</option>
              ${optsProveedores(provs.proveedores)}
            </select>
          </div>
          <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field"><label>Nº remito</label><input name="remito" placeholder="Como en el papel" autocomplete="off"></div>
        </div>
        <div class="toolbar">
          <div class="field" style="flex:1"><label>Tubo a enviar</label>
            <input id="pl-manual" placeholder="Número o código de proveedor" autocomplete="off">
          </div>
          <button class="btn" type="button" id="pl-add">Agregar</button>
        </div>
        <div class="field"><label>Observaciones (opcional)</label>
          <input name="observaciones" placeholder="Chofer, notas…">
        </div>
        <div id="pl-manual-lista" class="table-wrap" style="margin:12px 0">
          <p class="empty" id="pl-empty">Todavía no agregaste tubos.</p>
          <table id="pl-tabla" hidden>
            <thead><tr><th></th><th>Número</th><th>Cód. proveedor</th><th>Estado</th><th>Artículo</th><th></th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
        <button class="btn copper" type="submit">Registrar envío a planta</button>
        <details style="margin-top:16px">
          <summary>Elegir de la lista (en empresa)</summary>
          <div class="toolbar" style="margin-top:8px">
            <div class="field"><label>Filtrar</label><input id="op-q" value="${esc(q)}" placeholder="Número / lote"></div>
          </div>
          ${tablaTubos(lista, { check: true })}
        </details>
      </form>`;
    const tbody = box.querySelector("#pl-tabla tbody");
    const tabla = $("#pl-tabla");
    const empty = $("#pl-empty");
    const syncVis = () => {
      const n = tbody.querySelectorAll("tr").length;
      tabla.hidden = !n;
      empty.hidden = !!n;
    };
    const agregarFila = (t) => {
      if (box.querySelector(`input[name="tubo"][value="${t.id}"]`)) {
        const existing = box.querySelector(`input[name="tubo"][value="${t.id}"]`);
        existing.checked = true;
        return toast("Ya estaba en la lista");
      }
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><input type="checkbox" name="tubo" value="${t.id}" checked></td>
        <td class="mono">${esc(t.numero)}</td>
        <td class="mono">${esc(t.codigo_proveedor_mostrar || t.codigo_proveedor || "—")}</td>
        <td>${badge(t.estado)}</td>
        <td>${esc(t.articulo_codigo)} · ${esc(t.articulo_descripcion)}</td>
        <td><button type="button" class="btn ghost pl-rm">Quitar</button></td>`;
      tr.querySelector(".pl-rm").onclick = () => { tr.remove(); syncVis(); };
      tbody.appendChild(tr);
      syncVis();
    };
    const addManual = async () => {
      const codigo = ($("#pl-manual").value || "").trim();
      if (!codigo) return;
      const pid = $("#pl-prov").value;
      try {
        const r = await api("/api/planta/identificar", {
          method: "POST",
          body: { codigo, modo: "despacho", proveedor_id: pid ? Number(pid) : null },
        });
        if ((r.resultado === "ok" || r.resultado === "advertencia") && r.tubo?.id) {
          if (debeConfirmarDespacho(r) && !(await confirmarAdvertenciaDespacho(r))) return;
          agregarFila(r.tubo);
          $("#pl-manual").value = "";
          $("#pl-manual").focus();
          if (debeConfirmarDespacho(r)) toast("Sumado con advertencia");
          return;
        }
        if (r.tubo?.id && ["estado_invalido", "ya_en_planta"].includes(r.resultado)) {
          if (!(await confirmarAdvertenciaDespacho({ ...r, mensaje: (r.mensaje || "Estado no habitual") + " ¿Proseguir igual?" }))) return;
          agregarFila(r.tubo);
          $("#pl-manual").value = "";
          toast("Sumado con advertencia");
          return;
        }
        const msgs = {
          ya_en_planta: "Ese tubo ya está en planta",
          estado_invalido: "Solo vacíos o cargados en empresa (estado: " + (r.tubo?.estado || "?") + ")",
          nuevo: "Tubo no registrado — cargalo primero en el catálogo",
        };
        toast(msgs[r.resultado] || r.mensaje || "No se pudo agregar", true);
      } catch (err) { toast(err.message, true); }
    };
    $("#pl-add").onclick = () => addManual();
    $("#pl-manual").onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); addManual(); }
    };
    $("#op-q").onchange = () => {
      location.hash = "#/operaciones?tab=planta&q=" + encodeURIComponent($("#op-q").value.trim());
    };
    $("#op-form").onsubmit = (e) => enviarOp(e, "/api/operaciones/enviar-planta", { pideProveedor: true });
  } else if (tab === "retorno") {
    const data = await api("/api/tubos?estado=en_planta" + (q ? "&q=" + qop : ""));
    box.innerHTML = `
      <h3>Tubos en planta — registrar retorno cargado</h3>
      <p class="lead">Al volver quedan cargados para cliente. En cada fila completá el <b>nº de trazabilidad</b> (a mano), el <b>lote</b> y el <b>vto.</b> si corresponde.</p>
      <form id="op-form">
        <div class="toolbar">
          <div class="field"><label>Fecha de retorno</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field"><label>Lote (aplicar a marcados)</label><input id="lote-comun" placeholder="C012-943" autocomplete="off"></div>
          <div class="field"><label>Vto. (aplicar a marcados)</label><input id="vto-comun" type="date"></div>
          <div class="field"><label>Buscar</label><input id="op-q" value="${esc(q)}" placeholder="Número / cód. proveedor"></div>
          <button class="btn secondary" type="button" id="aplicar-lote">Aplicar lote/vto</button>
          <button class="btn copper" type="submit">Marcar como cargados</button>
        </div>
        ${data.tubos.length ? `
        <div class="table-wrap"><table class="tabla-cerrar-recep">
          <thead><tr>
            <th></th>
            <th>Cód. proveedor</th>
            <th>Nº trazabilidad</th>
            <th>Lote nuevo</th>
            <th>Vto. nuevo</th>
            <th>Artículo</th>
            <th>Planta</th>
            <th>Fecha envío</th>
            <th>Nº actual en sistema</th>
          </tr></thead>
          <tbody>
            ${data.tubos.map((t) => {
              const codp = t.codigo_proveedor_mostrar || t.codigo_proveedor || t.articulo_codigo_proveedor || "";
              const numActual = t.numero || "";
              const mismoQueCod = numActual && codp && String(numActual) === String(codp);
              return `
              <tr>
                <td><input type="checkbox" name="tubo" value="${t.id}" checked></td>
                <td class="mono">${esc(codp || "—")}</td>
                <td>
                  <input class="inp-traza" name="num_${t.id}" data-num="${t.id}" required
                    value="" placeholder="Escribí el nº de trazabilidad" autocomplete="off"
                    title="Número de trazabilidad obligatorio">
                </td>
                <td>
                  <input class="inp-lote" name="lote_${t.id}" data-lote="${t.id}" required
                    value="${esc(t.lote || "")}" placeholder="Lote" autocomplete="off">
                </td>
                <td><input data-vto="${t.id}" type="date" value="${esc(t.fecha_vto || "")}"></td>
                <td>${esc(t.articulo_codigo)} · ${esc(t.articulo_descripcion)}</td>
                <td>${esc(t.proveedor_nombre || "—")}</td>
                <td class="mono">${fmtFecha(t.fecha_envio_planta) || "—"}</td>
                <td class="mono muted">${esc(numActual || "—")}${mismoQueCod ? " <small>(igual al cód. proveedor)</small>" : ""}</td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>` : `<p class="empty">No hay tubos en planta.</p>`}
      </form>`;
    $("#op-q").onchange = () => {
      location.hash = "#/operaciones?tab=retorno&q=" + encodeURIComponent($("#op-q").value.trim());
    };
    const aplicar = $("#aplicar-lote");
    if (aplicar) aplicar.onclick = () => {
      const lote = $("#lote-comun").value;
      const vto = $("#vto-comun").value;
      selectedIds(box).forEach((id) => {
        const l = box.querySelector(`[data-lote="${id}"]`);
        const v = box.querySelector(`[data-vto="${id}"]`);
        if (lote && l) l.value = lote;
        if (vto && v) v.value = vto;
      });
    };
    $("#op-form").onsubmit = async (e) => {
      e.preventDefault();
      const ids = selectedIds(box);
      if (!ids.length) return toast("Marque al menos un tubo", true);
      const items = [];
      for (const id of ids) {
        const lote = (box.querySelector(`[data-lote="${id}"]`)?.value || "").trim();
        const numero = (box.querySelector(`[data-num="${id}"]`)?.value || "").trim();
        if (!numero) return toast("Completá el número de trazabilidad de cada tubo marcado", true);
        if (!lote) return toast("Completá el lote de cada tubo marcado", true);
        items.push({
          id,
          lote,
          numero,
          fecha_vto: box.querySelector(`[data-vto="${id}"]`)?.value || "",
        });
      }
      try {
        const r = await api("/api/operaciones/recibir-planta", {
          method: "POST",
          body: { fecha: e.target.fecha.value, items, observaciones: "Retorno de planta (ciclo)" },
        });
        toast(`${r.cantidad} tubo(s) cargados con trazabilidad`);
        route();
      } catch (err) { toast(err.message, true); }
    };
  } else if (tab === "cliente") {
    const data = await api("/api/tubos?estado=cargado" + (q ? "&q=" + qop : ""));
    box.innerHTML = `
      <h3>Despacho a cliente</h3>
      <p class="lead">Buscá el cliente en tiempo real (nombre, CUIT o dirección) y marcá los tubos cargados.</p>
      <p><a class="btn secondary" href="#/cliente/despacho">Ir al escáner / flujo móvil</a></p>
      <form id="op-form">
        <div class="field"><label>Cliente destino</label></div>
        ${htmlBusquedaCliente("bc")}
        <div class="toolbar" style="margin-top:10px">
          <div class="field"><label>Fecha de expedición</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field"><label>Nº remito</label><input name="remito" placeholder="Opcional" autocomplete="off"></div>
          <div class="field" style="flex:1"><label>Observaciones</label><input name="observaciones"></div>
          <div class="field"><label>Filtrar tubos</label><input id="op-q" value="${esc(q)}" placeholder="Número"></div>
          <button class="btn copper" type="submit">Registrar salida a cliente</button>
        </div>
        ${tablaTubos(data.tubos, { check: true })}
      </form>`;
    bindBusquedaCliente("bc");
    $("#op-q").onchange = () => {
      location.hash = "#/operaciones?tab=cliente&q=" + encodeURIComponent($("#op-q").value.trim());
    };
    $("#op-form").onsubmit = (e) => enviarOp(e, "/api/operaciones/enviar-cliente", { pideCliente: true });
  } else {
    box.innerHTML = `
      <h3>Recepción de cliente</h3>
      <p class="lead">Buscá por tubo: el sistema detecta cuál es y de qué cliente. El filtro por cliente es opcional.</p>
      <p><a class="btn secondary" href="#/cliente/recepcion">Ir al escáner / flujo móvil</a></p>
      <form id="op-form">
        <div class="toolbar">
          <div class="field" style="flex:1"><label>Buscar por tubo</label>
            <input id="rec-tubo" placeholder="Número o código de proveedor" autocomplete="off">
          </div>
          <button class="btn copper" type="button" id="rec-detect">Detectar</button>
        </div>
        <details style="margin:10px 0">
          <summary>Filtrar por cliente (opcional)</summary>
          <div style="margin-top:8px">${htmlBusquedaCliente("rc")}</div>
          <button class="btn secondary" type="button" id="rec-por-cli" style="margin-top:8px">Listar tubos de ese cliente</button>
        </details>
        <div class="toolbar">
          <div class="field"><label>Fecha de retorno</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field" style="flex:1"><label>Observaciones</label><input name="observaciones"></div>
          <button class="btn copper" type="submit">Ingresar como vacíos</button>
        </div>
        <div id="rec-lista"><p class="empty">Detectá un tubo o listá por cliente.</p></div>
      </form>`;
    bindBusquedaCliente("rc", { required: false });
    const pintarRec = (tubos) => {
      const el = $("#rec-lista");
      if (!tubos.length) {
        el.innerHTML = `<p class="empty">No hay tubos para mostrar.</p>`;
        return;
      }
      el.innerHTML = `
        <div class="table-wrap"><table>
          <thead><tr><th></th><th>Número</th><th>Cód. proveedor</th><th>Cliente</th><th>Artículo</th><th>Lote</th></tr></thead>
          <tbody>
            ${tubos.map((t) => `
              <tr>
                <td><input type="checkbox" name="tubo" value="${t.id}" checked></td>
                <td class="mono">${esc(t.numero)}</td>
                <td class="mono">${esc(t.codigo_proveedor_mostrar || t.codigo_proveedor || "—")}</td>
                <td>${esc(t.cliente_nombre || "—")}</td>
                <td>${esc(t.articulo_codigo)} · ${esc(t.articulo_descripcion)}</td>
                <td class="mono">${esc(t.lote || "—")}</td>
              </tr>`).join("")}
          </tbody>
        </table></div>`;
    };
    const mergeTubo = (t) => {
      if (box.querySelector(`input[name="tubo"][value="${t.id}"]`)) {
        box.querySelector(`input[name="tubo"][value="${t.id}"]`).checked = true;
        return toast("Ya estaba en la lista");
      }
      const existentes = [];
      box.querySelectorAll("#rec-lista tbody tr").forEach((tr) => {
        const id = Number(tr.querySelector("input")?.value);
        if (!id) return;
        existentes.push({
          id,
          numero: tr.children[1]?.textContent || "",
          codigo_proveedor_mostrar: tr.children[2]?.textContent || "",
          cliente_nombre: tr.children[3]?.textContent || "",
          articulo_codigo: (tr.children[4]?.textContent || "").split(" · ")[0] || "",
          articulo_descripcion: (tr.children[4]?.textContent || "").split(" · ").slice(1).join(" · ") || "",
          lote: tr.children[5]?.textContent || "",
        });
      });
      existentes.push(t);
      pintarRec(existentes);
    };
    const detectar = async () => {
      const codigo = ($("#rec-tubo").value || "").trim();
      if (!codigo) return toast("Ingresá un número de tubo", true);
      const cid = $("#rc-id")?.value;
      try {
        const r = await api("/api/cliente/identificar", {
          method: "POST",
          body: { codigo, modo: "recepcion", cliente_id: cid ? Number(cid) : null },
        });
        if (r.resultado === "ok" && r.tubo) {
          mergeTubo(r.tubo);
          $("#rec-tubo").value = "";
          $("#rec-tubo").focus();
          toast(`${r.tubo.numero} · ${r.tubo.cliente_nombre || "cliente"}`);
          return;
        }
        const msgs = {
          no_encontrado: "No está en el sistema",
          no_en_cliente: "Ese tubo no figura en cliente (estado: " + (r.tubo?.estado || "?") + ")",
          otro_cliente: "Está en " + (r.tubo?.cliente_nombre || "otro cliente"),
        };
        toast(msgs[r.resultado] || "No se pudo detectar", true);
      } catch (err) { toast(err.message, true); }
    };
    $("#rec-detect").onclick = () => detectar();
    $("#rec-tubo").onkeydown = (e) => {
      if (e.key === "Enter") { e.preventDefault(); detectar(); }
    };
    $("#rec-por-cli").onclick = async () => {
      const cid = $("#rc-id")?.value;
      if (!cid) return toast("Elegí un cliente en el filtro opcional", true);
      try {
        const data = await api("/api/cliente/deuda?cliente_id=" + cid);
        pintarRec(data.tubos || []);
      } catch (err) { toast(err.message, true); }
    };
    $("#op-form").onsubmit = (e) => enviarOp(e, "/api/operaciones/recibir-cliente");
  }
}

async function enviarOp(e, url, opts = {}) {
  e.preventDefault();
  const pideCliente = opts === true || opts.pideCliente;
  const pideProveedor = opts.pideProveedor;
  const ids = selectedIds();
  if (!ids.length) return toast("Marque al menos un tubo", true);
  const fd = new FormData(e.target);
  const body = { tubo_ids: ids, fecha: fd.get("fecha"), observaciones: fd.get("observaciones") || "" };
  if (fd.get("remito")) body.remito = fd.get("remito");
  if (pideCliente) {
    const cid = fd.get("cliente_id") || $("#bc-id")?.value;
    if (!cid) return toast("Elegí el cliente destino", true);
    body.cliente_id = cid;
  }
  if (pideProveedor) {
    const pid = fd.get("proveedor_id");
    if (!pid) return toast("Elegí la planta destino", true);
    body.proveedor_id = pid;
  }
  if (fd.get("lote")) body.lote = fd.get("lote");
  if (fd.get("fecha_vto")) body.fecha_vto = fd.get("fecha_vto");
  try {
    const r = await api(url, { method: "POST", body });
    toast(`${r.cantidad} tubo(s) actualizados`);
    route();
  } catch (err) { toast(err.message, true); }
}

async function vistaInforme(params) {
  setNav("informe");
  const desde = params.get("desde") || primerDiaMes();
  const hasta = params.get("hasta") || hoyInput();
  const tipo = params.get("tipo") || "TODOS";
  const data = await api(`/api/informe/expedicion?desde=${desde}&hasta=${hasta}&tipo=${tipo}`);
  const cfg = data.config;
  const generado = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${p(generado.getDate())}/${p(generado.getMonth() + 1)}/${String(generado.getFullYear()).slice(2)} ${p(generado.getHours())}:${p(generado.getMinutes())}:${p(generado.getSeconds())}`;
  app().innerHTML = `
    <h1 class="no-print">Informe de expedición</h1>
    <p class="lead no-print">Listado de solo lectura. Salida/Entrada de planta, SalidaCL/EntradaCL de cliente y cargas. No se edita desde acá.</p>
    <form class="toolbar no-print" id="f-inf">
      <div class="field"><label>Desde</label><input name="desde" type="date" value="${desde}"></div>
      <div class="field"><label>Hasta</label><input name="hasta" type="date" value="${hasta}"></div>
      <div class="field"><label>Movimiento</label>
        <select name="tipo">
          <option value="TODOS" ${tipo === "TODOS" ? "selected" : ""}>Todos (expedición)</option>
          <option value="PLANSALI" ${tipo === "PLANSALI" ? "selected" : ""}>Salida (a planta)</option>
          <option value="PLANENTR" ${tipo === "PLANENTR" ? "selected" : ""}>Entrada (de planta)</option>
          <option value="TRANSALI" ${tipo === "TRANSALI" ? "selected" : ""}>SalidaCL (a cliente)</option>
          <option value="TRANSENT" ${tipo === "TRANSENT" ? "selected" : ""}>EntradaCL (de cliente)</option>
          <option value="CARGA" ${tipo === "CARGA" ? "selected" : ""}>Carga en empresa</option>
        </select>
      </div>
      <button class="btn" type="submit">Generar</button>
      <button class="btn secondary" type="button" onclick="window.print()">Imprimir</button>
    </form>
    <div class="report card" id="informe">
      <img class="report-logo" src="/static/img/logo.png?v=4" alt="Gasonor SRL" />
      <div class="report-head">
        <div>[ ${esc(cfg.codigo_informe || "InfTubo5")} * ]</div>
        <div>${stamp} &nbsp; Pág. 1</div>
      </div>
      <h2>${esc(cfg.empresa || "Gasonor SRL")}</h2>
      <div><b>${esc(cfg.titulo_informe || "Informe de expedición de cilindros")}</b></div>
      <div>Desde: ${fmtFecha(data.desde)} Hasta: ${fmtFecha(data.hasta)}</div>
      <table style="margin-top:12px">
        <thead>
          <tr>
            <th>Fecha</th><th>Hora</th><th>Movim</th><th>Cód. art.</th><th>Cód. prov.</th>
            <th>Nº trazabilidad</th><th>Nombre</th><th>Lote</th><th>Fecha Vto.</th><th>Usuario</th>
          </tr>
        </thead>
        <tbody>
          ${data.filas.length ? data.filas.map((f) => `
            <tr>
              <td>${fmtFecha(f.fecha)}</td>
              <td class="mono">${esc(f.hora || "")}</td>
              <td>${esc(f.movimiento || INFORME_MOV[f.tipo] || f.tipo)}</td>
              <td class="mono">${esc(f.articulo_codigo || "")}</td>
              <td class="mono">${esc(f.codigo_proveedor || "")}</td>
              <td class="mono">${esc(f.numero || "")}</td>
              <td>${esc(f.nombre || f.cliente_nombre || "")}</td>
              <td class="mono">${esc(f.lote || "")}</td>
              <td>${fmtFecha(f.fecha_vto)}</td>
              <td>${esc(f.usuario_nombre || "")}</td>
            </tr>`).join("") : `<tr><td colspan="10">Sin movimientos de expedición en el período.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#f-inf").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    location.hash = `#/informe?desde=${fd.get("desde")}&hasta=${fd.get("hasta")}&tipo=${fd.get("tipo")}`;
  };
}

function bajarTxtBlob(nombre, contenido) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([contenido || ""], { type: "text/plain;charset=utf-8" }));
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

async function descargarLibroIva(desde, hasta, boton) {
  if (boton) boton.disabled = true;
  try {
    const r = await fetch("/api/caja/libro-iva?desde=" + encodeURIComponent(desde) + "&hasta=" + encodeURIComponent(hasta));
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      toast(j.error || "No se pudo armar el libro de IVA", true);
      return;
    }
    const blob = await r.blob();
    const cd = r.headers.get("Content-Disposition") || "";
    const m = cd.match(/filename="?([^";]+)"?/i);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = m ? m[1] : "COMP_LID_ALI.TXT";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(a.href);
    toast("Listo el archivo para el estudio");
  } catch (err) {
    toast(err.message || "No se pudo armar el libro de IVA", true);
  } finally {
    if (boton) boton.disabled = false;
  }
}

async function descargarLibroIvaArca(desde, hasta, boton) {
  if (boton) boton.disabled = true;
  try {
    const data = await api(
      "/api/caja/libro-iva-arca?desde=" + encodeURIComponent(desde) + "&hasta=" + encodeURIComponent(hasta),
    );
    const archivos = data.archivos || [];
    for (const f of archivos) {
      bajarTxtBlob(f.nombre, f.contenido || "");
      await new Promise((r) => setTimeout(r, 180));
    }
    const r = data.resumen || {};
    const avisos = (data.avisos || []).filter(Boolean);
    toast(
      `ARCA: ${r.ventas || 0} ventas, ${r.ventasAlic || 0} alíc. ventas, ${r.compras || 0} compras, ${r.comprasAlic || 0} alíc. compras` +
        (avisos.length ? " · " + avisos[0] : ""),
    );
  } catch (err) {
    toast(err.message || "No se pudo armar el Libro IVA Digital ARCA", true);
  } finally {
    if (boton) boton.disabled = false;
  }
}

const TIPOS_IVA_INFORME = [
  ["factura_a", "Factura A"], ["factura_b", "Factura B"], ["factura_c", "Factura C"],
  ["nota_debito_a", "Nota de débito A"], ["nota_debito_b", "Nota de débito B"], ["nota_debito_c", "Nota de débito C"],
  ["nota_credito_a", "Nota de crédito A"], ["nota_credito_b", "Nota de crédito B"], ["nota_credito_c", "Nota de crédito C"],
];

function numIva(n) {
  return Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function sumarIva(lista) {
  return lista.reduce((s, r) => ({
    n: s.n + 1,
    neto: s.neto + Number(r.neto || 0),
    iva: s.iva + Number(r.iva || 0),
    total: s.total + Number(r.total || 0),
  }), { n: 0, neto: 0, iva: 0, total: 0 });
}

function resumenLibroIva(rows) {
  const porTipo = TIPOS_IVA_INFORME
    .map(([k, nom]) => ({ clave: k, nombre: nom, ...sumarIva(rows.filter((r) => r.tipo === k)) }))
    .filter((g) => g.n);
  const condFiscal = ["Responsable Inscripto", "Responsable Monotributo", "IVA Exento", "Consumidor Final"];
  const porCondicion = condFiscal.map((cf) => ({ nombre: cf, ...sumarIva(rows.filter((r) => r.condicion_fiscal === cf)) }));
  const alics = new Map();
  for (const r of rows) {
    for (const g of r.iva_detalle || []) {
      const k = Number(g.alicuota || 0);
      const a = alics.get(k) || { alicuota: k, neto: 0, iva: 0 };
      a.neto += Number(g.neto || 0);
      a.iva += Number(g.iva || 0);
      alics.set(k, a);
    }
  }
  const porAlicuota = [...alics.values()].sort((a, b) => b.alicuota - a.alicuota);
  const ptos = [...new Set(rows.map((r) => r.punto))].sort((a, b) => a - b);
  const ptoMed = Number(String(state.config?.afip_pto_vta_medicinal || "").replace(/\D/g, "") || 0);
  const porPunto = ptos.map((p) => ({
    nombre: `${String(p).padStart(4, "0")}${p === ptoMed ? " · Medicinal" : " · Industrial"}`,
    ...sumarIva(rows.filter((r) => r.punto === p)),
  }));
  const facturas = sumarIva(rows.filter((r) => r.co !== "NC"));
  const notas = sumarIva(rows.filter((r) => r.co === "NC"));
  return { porTipo, porCondicion, porAlicuota, porPunto, facturas, notas, total: sumarIva(rows) };
}

function filtrarLibroIva(rows, f) {
  return rows.filter((r) => {
    if (f.clase === "facturas" && r.co === "NC") return false;
    if (f.clase === "nc" && r.co !== "NC") return false;
    if (f.letra && r.letra !== f.letra) return false;
    if (f.pto && String(r.punto) !== String(f.pto)) return false;
    return true;
  });
}

function htmlTablaResumenIva(titulo, filas, opts = {}) {
  const tot = filas.reduce((s, g) => ({ n: s.n + (g.n || 0), neto: s.neto + g.neto, iva: s.iva + g.iva, total: s.total + (g.total || 0) }), { n: 0, neto: 0, iva: 0, total: 0 });
  return `
    <div class="card iva-res-card">
      <h3>${esc(titulo)}</h3>
      <div class="table-wrap"><table class="iva-tabla">
        <thead><tr><th>${esc(opts.col || "Concepto")}</th>${opts.sinCant ? "" : "<th class=\"der\">Cant.</th>"}<th class="der">Neto</th><th class="der">IVA</th>${opts.sinTotal ? "" : "<th class=\"der\">Total</th>"}</tr></thead>
        <tbody>${filas.map((g) => `
          <tr class="${g.total < 0 || g.neto < 0 ? "iva-neg" : ""}">
            <td>${esc(g.nombre)}</td>${opts.sinCant ? "" : `<td class="der">${g.n}</td>`}
            <td class="der mono">${numIva(g.neto)}</td><td class="der mono">${numIva(g.iva)}</td>
            ${opts.sinTotal ? "" : `<td class="der mono"><b>${numIva(g.total)}</b></td>`}
          </tr>`).join("") || `<tr><td colspan="5" class="empty">Sin comprobantes</td></tr>`}</tbody>
        <tfoot><tr><td>Total</td>${opts.sinCant ? "" : `<td class="der">${tot.n}</td>`}<td class="der mono">${numIva(tot.neto)}</td><td class="der mono">${numIva(tot.iva)}</td>${opts.sinTotal ? "" : `<td class="der mono">${numIva(tot.total)}</td>`}</tr></tfoot>
      </table></div>
    </div>`;
}

function htmlResumenLibroIva(rows) {
  const r = resumenLibroIva(rows);
  return `
    <div class="iva-kpis">
      <div class="iva-kpi"><small>Facturas y ND</small><b>${numIva(r.facturas.total)}</b><span>${r.facturas.n} comprobantes · IVA ${numIva(r.facturas.iva)}</span></div>
      <div class="iva-kpi neg"><small>Notas de crédito</small><b>${numIva(r.notas.total)}</b><span>${r.notas.n} comprobantes · IVA ${numIva(r.notas.iva)}</span></div>
      <div class="iva-kpi tot"><small>Total del período</small><b>${numIva(r.total.total)}</b><span>Neto ${numIva(r.total.neto)} · IVA ${numIva(r.total.iva)}</span></div>
    </div>
    <div class="iva-res-grid">
      ${htmlTablaResumenIva("Por tipo de comprobante", r.porTipo, { col: "Comprobante" })}
      ${htmlTablaResumenIva("Por condición frente al IVA", r.porCondicion, { col: "Condición" })}
      ${htmlTablaResumenIva("Por alícuota de IVA", r.porAlicuota.map((a) => ({ nombre: fmtAlic(a.alicuota), neto: a.neto, iva: a.iva, total: a.neto + a.iva, n: 0 })), { col: "Alícuota", sinCant: true })}
      ${htmlTablaResumenIva("Por punto de venta", r.porPunto, { col: "Punto de venta" })}
    </div>`;
}

function htmlDetalleLibroIva(rows) {
  const tot = sumarIva(rows);
  return `
    <div class="card table-wrap">
      <table class="iva-tabla iva-detalle">
        <thead><tr><th>Fecha</th><th>Cbte</th><th>Número</th><th>Cliente</th><th>CUIT</th><th>Cond. IVA</th><th class="der">Neto</th><th class="der">IVA</th><th class="der">Total</th></tr></thead>
        <tbody>${rows.map((r) => `
          <tr class="${r.co === "NC" ? "iva-neg" : ""} ${r.rubro === "medicinal" ? "iva-med" : ""}">
            <td class="mono">${esc(fmtFecha(r.fecha))}</td>
            <td><span class="iva-cbte iva-cbte-${r.co.toLowerCase()}">${esc(r.co)} ${esc(r.letra)}</span></td>
            <td class="mono"><a href="#/comprobante/${r.id}/imprimir">${esc(r.numero_txt)}</a></td>
            <td>${esc(r.cliente)}</td>
            <td class="mono">${esc(r.cuit || "—")}</td>
            <td>${esc(r.condicion_fiscal)}</td>
            <td class="der mono">${numIva(r.neto)}</td>
            <td class="der mono">${numIva(r.iva)}</td>
            <td class="der mono"><b>${numIva(r.total)}</b></td>
          </tr>`).join("") || `<tr><td colspan="9" class="empty">No hay comprobantes con CAE para esos filtros.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="6">Total · ${tot.n} comprobantes</td><td class="der mono">${numIva(tot.neto)}</td><td class="der mono">${numIva(tot.iva)}</td><td class="der mono">${numIva(tot.total)}</td></tr></tfoot>
      </table>
    </div>`;
}

let _autoTableReady = null;
function ensurePdfTablas() {
  if (_autoTableReady) return _autoTableReady;
  _autoTableReady = (async () => {
    await ensurePdfLibs();
    if (window.jspdf?.jsPDF?.API?.autoTable) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("No se pudo cargar el generador de tablas PDF"));
      document.head.appendChild(s);
    });
    if (!window.jspdf?.jsPDF?.API?.autoTable) throw new Error("Falta el generador de tablas PDF");
  })().catch((e) => { _autoTableReady = null; throw e; });
  return _autoTableReady;
}

async function pdfLibroIva(modo, rows, f) {
  mostrarCarga("Generando PDF", "Armando el informe de IVA…", 30);
  try {
    await ensurePdfTablas();
    const { jsPDF } = window.jspdf;
    const det = modo === "detalle";
    const pdf = new jsPDF({ orientation: det ? "landscape" : "portrait", unit: "mm", format: "a4", compress: true });
    const W = pdf.internal.pageSize.getWidth();
    const H = pdf.internal.pageSize.getHeight();
    const verde = [26, 122, 60];
    const cfg = state.config || {};
    const empresa = String(cfg.empresa || "Gasonor SRL").toUpperCase();
    const filtros = [
      f.clase === "facturas" ? "Solo facturas y ND" : f.clase === "nc" ? "Solo notas de crédito" : "",
      f.letra ? "Letra " + f.letra : "",
      f.pto ? "Punto de venta " + String(f.pto).padStart(4, "0") : "",
    ].filter(Boolean).join(" · ");
    const titulo = det ? "INFORME DE I.V.A. VENTAS · DETALLADO" : "INFORME DE I.V.A. VENTAS · RESUMIDO";
    const generado = new Date().toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });
    const encabezado = () => {
      pdf.setFillColor(...verde);
      pdf.rect(0, 0, W, 22, "F");
      pdf.setTextColor(255, 255, 255);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(14);
      pdf.text(empresa, 12, 9.5);
      pdf.setFontSize(10);
      pdf.text(titulo, 12, 16);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.text(`Período ${fmtFecha(f.desde)} al ${fmtFecha(f.hasta)}`, W - 12, 9.5, { align: "right" });
      pdf.text(`CUIT ${cfg.cuit || cfg.afip_cuit || ""}${filtros ? " · " + filtros : ""}`, W - 12, 16, { align: "right" });
      pdf.setTextColor(30, 30, 30);
    };
    const pie = () => {
      const n = pdf.internal.getNumberOfPages();
      for (let i = 1; i <= n; i += 1) {
        pdf.setPage(i);
        pdf.setDrawColor(...verde);
        pdf.setLineWidth(0.3);
        pdf.line(12, H - 10, W - 12, H - 10);
        pdf.setFontSize(8);
        pdf.setTextColor(110, 110, 110);
        pdf.text(`Generado ${generado}`, 12, H - 5.5);
        pdf.text(`Página ${i} de ${n}`, W - 12, H - 5.5, { align: "right" });
      }
    };
    const estiloTabla = {
      margin: { top: 28, left: 12, right: 12, bottom: 14 },
      styles: { font: "helvetica", fontSize: det ? 7.6 : 8.6, cellPadding: 1.6, lineColor: [220, 228, 222], lineWidth: 0.1 },
      headStyles: { fillColor: [232, 244, 236], textColor: [15, 90, 42], fontStyle: "bold" },
      footStyles: { fillColor: [26, 122, 60], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [249, 252, 250] },
      didDrawPage: encabezado,
    };
    const res = resumenLibroIva(rows);
    const numCols = (desdeCol, hasta) => Object.fromEntries(
      Array.from({ length: hasta - desdeCol + 1 }, (_, i) => [desdeCol + i, { halign: "right" }]),
    );
    const marcarNeg = (desdeNum) => (data) => {
      if (data.column.index >= desdeNum) data.cell.styles.halign = "right";
      if (data.section !== "body") return;
      const raw = data.row.raw || [];
      if (raw.__neg) data.cell.styles.textColor = [176, 40, 40];
    };
    const cuitFmt = (c) => {
      const d = String(c || "").replace(/\D/g, "");
      return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : (c || "—");
    };
    const tablaRes = (tituloT, filas, conCant = true) => {
      const tot = filas.reduce((s, g) => ({ n: s.n + (g.n || 0), neto: s.neto + g.neto, iva: s.iva + g.iva, total: s.total + g.total }), { n: 0, neto: 0, iva: 0, total: 0 });
      let y = (pdf.lastAutoTable?.finalY || 24) + 8;
      if (y > H - 40) {
        pdf.addPage();
        encabezado();
        y = 32;
      }
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10.5);
      pdf.setTextColor(15, 90, 42);
      pdf.text(tituloT, 12, y);
      pdf.setTextColor(30, 30, 30);
      const body = filas.map((g) => {
        const fila = [g.nombre, ...(conCant ? [String(g.n)] : []), numIva(g.neto), numIva(g.iva), numIva(g.total)];
        if (g.total < 0 || g.neto < 0) fila.__neg = true;
        return fila;
      });
      pdf.autoTable({
        ...estiloTabla,
        startY: y + 2,
        head: [["Concepto", ...(conCant ? ["Cant."] : []), "Neto", "IVA", "Total"]],
        body,
        foot: [["Total", ...(conCant ? [String(tot.n)] : []), numIva(tot.neto), numIva(tot.iva), numIva(tot.total)]],
        columnStyles: numCols(1, conCant ? 4 : 3),
        didParseCell: marcarNeg(1),
        pageBreak: "auto",
        rowPageBreak: "avoid",
      });
    };
    if (det) {
      const tot = sumarIva(rows);
      pdf.autoTable({
        ...estiloTabla,
        startY: 28,
        head: [["Fecha", "Cbte", "Número", "Cliente", "CUIT", "Cond. IVA", "Neto", "IVA", "Total"]],
        body: rows.map((r) => {
          const fila = [fmtFecha(r.fecha), `${r.co} ${r.letra}`, r.numero_txt, String(r.cliente).slice(0, 40), cuitFmt(r.cuit),
            r.condicion_fiscal, numIva(r.neto), numIva(r.iva), numIva(r.total)];
          if (r.co === "NC") fila.__neg = true;
          return fila;
        }),
        foot: [[{ content: `Total · ${tot.n} comprobantes`, colSpan: 6 }, numIva(tot.neto), numIva(tot.iva), numIva(tot.total)]],
        columnStyles: { 0: { cellWidth: 17 }, 1: { cellWidth: 13 }, 2: { cellWidth: 25 }, 4: { cellWidth: 25 }, ...numCols(6, 8) },
        didParseCell: (data) => {
          if (data.section === "foot") {
            if (data.column.index > 0) data.cell.styles.halign = "right";
            return;
          }
          marcarNeg(6)(data);
        },
        showFoot: "lastPage",
      });
      tablaRes("Resumen por tipo de comprobante", res.porTipo);
      tablaRes("Resumen por condición frente al IVA", res.porCondicion);
    } else {
      const k = [
        ["Facturas y ND", res.facturas],
        ["Notas de crédito", res.notas],
        ["Total del período", res.total],
      ];
      encabezado();
      const bw = (W - 24 - 8) / 3;
      k.forEach(([nom, s], i) => {
        const x = 12 + i * (bw + 4);
        pdf.setFillColor(i === 2 ? 26 : 243, i === 2 ? 122 : 249, i === 2 ? 60 : 245);
        pdf.roundedRect(x, 28, bw, 20, 2, 2, "F");
        pdf.setTextColor(i === 2 ? 255 : (i === 1 ? 176 : 15), i === 2 ? 255 : (i === 1 ? 40 : 90), i === 2 ? 255 : (i === 1 ? 40 : 42));
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8.5);
        pdf.text(`${nom} (${s.n})`, x + 4, 34);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(13);
        pdf.text("$ " + numIva(s.total), x + 4, 42);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7.5);
        pdf.text(`Neto ${numIva(s.neto)} · IVA ${numIva(s.iva)}`, x + 4, 46);
      });
      pdf.setTextColor(30, 30, 30);
      pdf.lastAutoTable = { finalY: 50 };
      tablaRes("Por tipo de comprobante", res.porTipo);
      tablaRes("Por condición frente al IVA", res.porCondicion);
      tablaRes("Por alícuota de IVA", res.porAlicuota.map((a) => ({ nombre: "IVA " + fmtAlic(a.alicuota), neto: a.neto, iva: a.iva, total: a.neto + a.iva })), false);
      tablaRes("Por punto de venta", res.porPunto);
    }
    pie();
    pdf.save(`IVA_Ventas_${det ? "detallado" : "resumido"}_${f.desde}_${f.hasta}.pdf`);
    ocultarCarga();
    toast("PDF descargado");
  } catch (err) {
    ocultarCarga();
    toast(err.message || "No se pudo generar el PDF", true);
  }
}

function vistaLibroIva(params) {
  setNav("informe-iva");
  const desde = params.get("desde") || primerDiaMes();
  const hasta = params.get("hasta") || hoyInput();
  const ptoInd = String(state.config?.afip_pto_vta || "").replace(/\D/g, "");
  const ptoMed = String(state.config?.afip_pto_vta_medicinal || "").replace(/\D/g, "");
  const st = { rows: null, clave: "", vista: "resumen" };
  app().innerHTML = `
    <h1>Libro de IVA</h1>
    <p class="lead">Informe de ventas con CAE: facturas A, B y C y notas de crédito. Elegí <b>detallado</b> (comprobante por comprobante) o <b>resumido</b> (totales por tipo, condición y alícuota), en pantalla o en PDF.</p>
    <form id="form-libro-iva" class="toolbar iva-filtros">
      <div class="field"><label>Desde</label><input name="desde" type="date" value="${esc(desde)}" required></div>
      <div class="field"><label>Hasta</label><input name="hasta" type="date" value="${esc(hasta)}" required></div>
      <div class="field"><label>Comprobantes</label>
        <select name="clase">
          <option value="">Todos</option>
          <option value="facturas">Solo facturas y ND</option>
          <option value="nc">Solo notas de crédito</option>
        </select>
      </div>
      <div class="field"><label>Letra</label>
        <select name="letra"><option value="">A, B y C</option><option value="A">A</option><option value="B">B</option><option value="C">C</option></select>
      </div>
      <div class="field"><label>Punto de venta</label>
        <select name="pto">
          <option value="">Todos</option>
          ${ptoInd ? `<option value="${esc(ptoInd)}">${esc(ptoInd)} · Industrial</option>` : ""}
          ${ptoMed ? `<option value="${esc(ptoMed)}">${esc(ptoMed)} · Medicinal</option>` : ""}
        </select>
      </div>
    </form>
    <div class="iva-acciones">
      <div class="iva-acc-grupo">
        <span>Ver en pantalla</span>
        <button type="button" class="btn secondary" data-iva="ver-resumen">Resumido</button>
        <button type="button" class="btn secondary" data-iva="ver-detalle">Detallado</button>
      </div>
      <div class="iva-acc-grupo">
        <span>Descargar PDF</span>
        <button type="button" class="btn copper" data-iva="pdf-resumen">PDF resumido</button>
        <button type="button" class="btn copper" data-iva="pdf-detalle">PDF detallado</button>
      </div>
      <div class="iva-acc-grupo">
        <span>Archivos para el estudio y ARCA</span>
        <button type="button" class="btn ghost" id="btn-libro-iva">TXT estudio</button>
        <button type="button" class="btn ghost" id="btn-libro-iva-arca">TXT ARCA</button>
      </div>
    </div>
    <div id="iva-res"></div>
    <p class="muted" style="margin-top:.75rem">TXT estudio: formato COMP_LID_ALI (84 caracteres). TXT ARCA: baja los cuatro archivos del Libro IVA Digital. En las compras, si el número no trae punto de venta o el proveedor no tiene CUIT, esa línea se omite.</p>`;
  const leer = () => Object.fromEntries(new FormData($("#form-libro-iva")));
  const cargar = async () => {
    const f = leer();
    const clave = f.desde + "|" + f.hasta;
    if (!st.rows || st.clave !== clave) {
      const data = await api(`/api/caja/libro-iva-informe?desde=${encodeURIComponent(f.desde)}&hasta=${encodeURIComponent(f.hasta)}`, { label: "Armando informe de IVA" });
      st.rows = data.comprobantes || [];
      st.clave = clave;
    }
    return { f, rows: filtrarLibroIva(st.rows, f) };
  };
  const pintar = async () => {
    const { rows } = await cargar();
    $("#iva-res").innerHTML = st.vista === "detalle" ? htmlDetalleLibroIva(rows) : htmlResumenLibroIva(rows);
    document.querySelectorAll("[data-iva^=ver-]").forEach((b) => b.classList.toggle("on", b.dataset.iva === "ver-" + st.vista));
  };
  app().querySelector(".iva-acciones").onclick = (ev) => {
    const b = ev.target.closest("[data-iva]");
    if (!b) return;
    const act = b.dataset.iva;
    if (act.startsWith("ver-")) {
      st.vista = act.slice(4);
      pintar().catch((e) => toast(e.message, true));
    } else if (act.startsWith("pdf-")) {
      cargar().then(({ f, rows }) => {
        if (!rows.length) return toast("No hay comprobantes con CAE para esos filtros", true);
        return pdfLibroIva(act.slice(4), rows, f);
      }).catch((e) => toast(e.message, true));
    }
  };
  $("#form-libro-iva").onchange = () => pintar().catch((e) => toast(e.message, true));
  $("#form-libro-iva").onsubmit = (e) => e.preventDefault();
  $("#btn-libro-iva").onclick = () => {
    const f = leer();
    descargarLibroIva(f.desde, f.hasta, $("#btn-libro-iva"));
  };
  $("#btn-libro-iva-arca").onclick = () => {
    const f = leer();
    descargarLibroIvaArca(f.desde, f.hasta, $("#btn-libro-iva-arca"));
  };
  pintar().catch((e) => toast(e.message, true));
}

async function vistaMovimientos(params) {
  setNav("movimientos");
  const qs = new URLSearchParams();
  if (params.get("desde")) qs.set("desde", params.get("desde"));
  if (params.get("hasta")) qs.set("hasta", params.get("hasta"));
  if (params.get("q")) qs.set("q", params.get("q"));
  if (params.get("cliente_id")) qs.set("cliente_id", params.get("cliente_id"));
  const data = await api("/api/movimientos?" + qs.toString());
  app().innerHTML = `
    <h1>Historial de movimientos</h1>
    ${params.get("cliente_id") ? `<p class="lead">Filtrado por cliente #${esc(params.get("cliente_id"))} · <a href="#/clientes/${esc(params.get("cliente_id"))}">Ver ficha</a></p>` : ""}
    <form class="toolbar" id="f-mov">
      <div class="field"><label>Desde</label><input name="desde" type="date" value="${esc(params.get("desde") || "")}"></div>
      <div class="field"><label>Hasta</label><input name="hasta" type="date" value="${esc(params.get("hasta") || "")}"></div>
      <div class="field"><label>Buscar</label><input name="q" value="${esc(params.get("q") || "")}" placeholder="Número, lote, cliente"></div>
      <button class="btn" type="submit">Filtrar</button>
    </form>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Fecha</th><th>Movim</th><th>Código</th><th>Número</th><th>Cliente / planta</th><th>Lote</th><th>Detalle</th><th>Usuario</th><th>Vto.</th></tr></thead>
        <tbody>
          ${data.movimientos.map((m) => `
            <tr>
              <td class="mono">${fmtFecha(m.fecha)}</td>
              <td>${esc(TIPOS[m.tipo] || m.tipo)}</td>
              <td class="mono">${m.tubo_id && m.articulo_codigo ? `<a href="#/tubo/${m.tubo_id}">${esc(m.articulo_codigo)}</a>` : esc(m.articulo_codigo || "—")}</td>
              <td class="mono">${m.tubo_id ? `<a href="#/tubo/${m.tubo_id}">${esc(m.numero || "—")}</a>` : esc(m.numero || "—")}</td>
              <td>${esc(m.cliente_nombre || (["PLANSALI", "PLANENTR"].includes(m.tipo) ? (m.observaciones || "").split(" · ").slice(0, 2).join(" · ") : "") || "—")}</td>
              <td class="mono">${esc(m.lote || "—")}</td>
              <td>${esc(m.observaciones || "—")}</td>
              <td>${esc(m.usuario_nombre || "—")}</td>
              <td class="mono">${fmtFecha(m.fecha_vto)}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  $("#f-mov").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const u = new URLSearchParams();
    for (const [k, v] of fd.entries()) if (v) u.set(k, v);
    if (params.get("cliente_id")) u.set("cliente_id", params.get("cliente_id"));
    location.hash = "#/movimientos" + (u.toString() ? "?" + u.toString() : "");
  };
}

async function vistaConfig() {
  setNav("config");
  const cfg = (await api("/api/config")).config;
  app().innerHTML = `
    <h1>Datos de la empresa</h1>
    <div class="card" style="max-width:640px">
      <form id="form-cfg" class="grid form">
        <div class="field full"><label>Razón social</label><input name="empresa" value="${esc(cfg.empresa || "")}"></div>
        <div class="field"><label>CUIT</label><input name="cuit" value="${esc(cfg.cuit || "")}" placeholder="30-00000000-0"></div>
        <div class="field"><label>Condición IVA</label><input name="condicion_iva" value="${esc(cfg.condicion_iva || "")}" placeholder="Responsable inscripto"></div>
        <div class="field full"><label>Dirección</label><input name="direccion" value="${esc(cfg.direccion || "")}"></div>
        <div class="field"><label>Localidad</label><input name="localidad" value="${esc(cfg.localidad || "")}"></div>
        <div class="field"><label>Teléfono</label><input name="telefono" value="${esc(cfg.telefono || "")}"></div>
        <div class="field full"><label>Email</label><input name="email" type="email" value="${esc(cfg.email || "")}"></div>
        <div class="field"><label>Código de informe</label><input name="codigo_informe" value="${esc(cfg.codigo_informe || "")}"></div>
        <div class="field"><label>Título del listado</label><input name="titulo_informe" value="${esc(cfg.titulo_informe || "")}"></div>
        <div class="field full"><button class="btn" type="submit">Guardar</button></div>
      </form>
    </div>
    <div class="card" style="max-width:720px;margin-top:16px">
      <h2 style="margin-top:0">Credenciales del CUIT</h2>
      <p class="lead">ARCA entrega un solo certificado para el CUIT de Gasonor. No hay usuario ni certificado distinto por punto de venta. Estas credenciales firman el pedido. El número que viaja a ARCA lo elige la ficha del cliente.</p>
      <form id="form-afip" class="grid form">
        <div class="field"><label>CUIT emisor</label><input name="afip_cuit" value="${esc(cfg.afip_cuit || cfg.cuit || "")}" placeholder="30-00000000-0"></div>
        <div class="field"><label>Condición</label>
          <select name="afip_condicion">
            <option value="responsable_inscripto" ${String(cfg.afip_condicion || "").includes("mono") ? "" : "selected"}>Responsable inscripto</option>
            <option value="monotributo" ${String(cfg.afip_condicion || "").includes("mono") ? "selected" : ""}>Monotributo (factura C)</option>
          </select>
        </div>
        <div class="field"><label>Ambiente</label>
          <select name="afip_ambiente">
            <option value="homo" ${cfg.afip_ambiente === "prod" ? "" : "selected"}>Homologación (pruebas)</option>
            <option value="prod" ${cfg.afip_ambiente === "prod" ? "selected" : ""}>Producción</option>
          </select>
        </div>
        <div class="field"><label>Alícuota IVA %</label>
          <input name="iva_alicuota" inputmode="decimal" value="${esc(cfg.iva_alicuota || "21")}" placeholder="21">
        </div>
        <div class="field"><label>Precios</label>
          <select name="precios_con_iva">
            <option value="1" ${String(cfg.precios_con_iva ?? "1") !== "0" ? "selected" : ""}>Con IVA incluido</option>
            <option value="0" ${String(cfg.precios_con_iva ?? "1") === "0" ? "selected" : ""}>Neto (IVA se suma)</option>
          </select>
        </div>
        <div class="field"><label>Id alícuota ARCA (opcional)</label>
          <input name="afip_iva_id" value="${esc(cfg.afip_iva_id || "")}" placeholder="5 = 21% · vacío = auto">
          <small class="hint">3=0% · 4=10,5% · 5=21% · 6=27%</small>
        </div>
        <div class="field full"><label>Certificado (.crt)</label>
          <textarea name="afip_cert" rows="4" placeholder="${cfg.afip_cert_ok ? "Certificado cargado. Pegá otro solo si lo vas a cambiar." : "Pegá el PEM del certificado"}"></textarea>
        </div>
        <div class="field full"><label>Clave privada (.key)</label>
          <textarea name="afip_key" rows="4" placeholder="${cfg.afip_key_ok ? "Clave cargada. Pegá otra solo si la vas a cambiar." : "Pegá el PEM de la clave privada"}"></textarea>
        </div>
        <div class="field full toolbar">
          <button class="btn" type="submit">Guardar credenciales</button>
          <button class="btn secondary" type="button" id="btn-afip-probar">Probar conexión</button>
        </div>
        <p id="afip-prueba" class="lead" style="white-space:pre-wrap;margin:12px 0 0"></p>
      </form>
    </div>
    <div class="card" style="max-width:720px;margin-top:16px">
      <h2 style="margin-top:0">Punto de venta industrial</h2>
      <p class="lead">Se usa solo si la ficha del cliente dice Industrial. No se mezcla con el medicinal.</p>
      <form id="form-pto-industrial" class="grid form">
        <div class="field"><label>Número</label><input name="afip_pto_vta" value="${esc(cfg.afip_pto_vta || "")}" inputmode="numeric"></div>
        <div class="field"><label>Nombre en ARCA</label><input name="afip_pto_nombre" value="${esc(cfg.afip_pto_nombre || "")}" placeholder="GASONOR WEB"></div>
        <div class="field full"><button class="btn" type="submit">Guardar punto industrial</button></div>
      </form>
    </div>
    <div class="card" style="max-width:720px;margin-top:16px">
      <h2 style="margin-top:0">Punto de venta medicinal</h2>
      <p class="lead">Se usa solo si la ficha del cliente dice Medicinal. El número es el que figura en ARCA para oxigeno medicinal.</p>
      <form id="form-pto-medicinal" class="grid form">
        <div class="field"><label>Número</label><input name="afip_pto_vta_medicinal" value="${esc(cfg.afip_pto_vta_medicinal || "")}" inputmode="numeric" placeholder="El número que asignó ARCA"></div>
        <div class="field"><label>Nombre en ARCA</label><input name="afip_pto_nombre_medicinal" value="${esc(cfg.afip_pto_nombre_medicinal || "")}" placeholder="DROGERIA GASONOR"></div>
        <div class="field full"><button class="btn" type="submit">Guardar punto medicinal</button></div>
      </form>
      <p class="lead">Respaldo: descargue una copia de la base o un archivo JSON.</p>
      <div class="toolbar">
        <a class="btn secondary" href="/api/respaldo.db">Descargar base de datos</a>
        <a class="btn ghost" href="/api/exportar.json">Exportar JSON</a>
      </div>
    </div>`;
  $("#form-cfg").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/config", { method: "PUT", body: Object.fromEntries(new FormData(e.target)) });
      await cargarCatalogos();
      toast("Datos de empresa guardados");
    } catch (err) { toast(err.message, true); }
  };
  $("#form-afip").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/config", { method: "PUT", body: Object.fromEntries(new FormData(e.target)) });
      await cargarCatalogos();
      toast("Credenciales guardadas");
      route();
    } catch (err) { toast(err.message, true); }
  };
  const guardarPunto = (id, mensaje) => {
    const form = $(id);
    if (!form) return;
    form.onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api("/api/config", { method: "PUT", body: Object.fromEntries(new FormData(e.target)) });
        await cargarCatalogos();
        toast(mensaje);
        route();
      } catch (err) { toast(err.message, true); }
    };
  };
  guardarPunto("#form-pto-industrial", "Punto industrial guardado");
  guardarPunto("#form-pto-medicinal", "Punto medicinal guardado");
  $("#btn-afip-probar").onclick = async () => {
    try {
      const r = await api("/api/afip/probar", { method: "POST", body: {} });
      const partes = [
        r.ambiente || "",
        r.emisor === "responsable_inscripto" ? "RI (factura A/B)" : r.emisor || "",
        r.cuit ? "CUIT " + r.cuit : "",
        r.pto ? "PV " + r.pto : "",
        Array.isArray(r.puntos_venta) && r.puntos_venta.length ? "PV WS " + r.puntos_venta.join(", ") : "PV WS (ninguno)",
        r.appserver ? "WSFE " + r.appserver : "",
        r.ultimo_factura_a !== "" && r.ultimo_factura_a != null ? "última A " + r.ultimo_factura_a : "",
        r.ultimo_factura_b !== "" && r.ultimo_factura_b != null ? "última B " + r.ultimo_factura_b : "",
        r.ultimo_error || "",
      ].filter(Boolean);
      const prueba = $("#afip-prueba");
      if (prueba) prueba.textContent = partes.join("\n");
      toast("AFIP: " + partes.join(" · "));
    } catch (err) { toast(err.message, true); }
  };
}

function abrirModal(html) {
  cerrarModal();
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal card">${html}<div class="toolbar"><button class="btn ghost" type="button" id="cerrar-modal">Cerrar</button></div></div>`;
  back.addEventListener("click", (e) => { if (e.target === back) cerrarModal(); });
  document.body.appendChild(back);
  $("#cerrar-modal").onclick = cerrarModal;
}

function cerrarModal() {
  if (document.querySelector(".fac-f4-back")) f4Cliente = null;
  document.querySelector(".modal-back")?.remove();
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "") || "inicio";
  const [path, query = ""] = raw.split("?");
  return { path, params: new URLSearchParams(query) };
}

function horaInput() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

const CONDICIONES_IVA = [
  ["", "Elegir…"],
  ["responsable_inscripto", "Responsable inscripto"],
  ["monotributo", "Monotributo"],
  ["exento", "Exento"],
  ["no_responsable", "No responsable"],
  ["consumidor_final", "Consumidor final"],
  ["exterior", "Proveedor del exterior"],
];

function etiquetaCondicionIva(v) {
  return (CONDICIONES_IVA.find((x) => x[0] === v) || ["", v || "—"])[1] || "—";
}

function htmlCamposProveedor(p) {
  p = p || {};
  const opts = CONDICIONES_IVA.map(([v, l]) =>
    `<option value="${esc(v)}" ${String(p.condicion_iva || "") === v ? "selected" : ""}>${esc(l)}</option>`
  ).join("");
  return `
    <div class="field"><label>Código</label><input name="codigo" autocomplete="off" placeholder="Ej. 102 o HIPERGAS" value="${esc(p.codigo || "")}" style="text-transform:uppercase"><small class="hint">Se usa para traerlo rápido al cargar la factura de compra.</small></div>
    <div class="field"><label>Razón social</label><input name="nombre" required autocomplete="organization" value="${esc(p.nombre || "")}"></div>
    <div class="field"><label>Nombre de fantasía</label><input name="fantasia" value="${esc(p.fantasia || "")}"></div>
    <div class="field"><label>CUIT</label><input name="cuit" inputmode="numeric" autocomplete="off" placeholder="30-00000000-0" value="${esc(p.cuit || "")}"></div>
    <div class="field"><label>Condición frente al IVA</label><select name="condicion_iva">${opts}</select></div>
    <div class="field full"><label>Domicilio fiscal</label><input name="direccion" autocomplete="street-address" value="${esc(p.direccion || "")}"></div>
    <div class="field"><label>Localidad</label><input name="localidad" value="${esc(p.localidad || "")}"></div>
    <div class="field"><label>Provincia</label><input name="provincia" value="${esc(p.provincia || "")}"></div>
    <div class="field"><label>Código postal</label><input name="codigo_postal" value="${esc(p.codigo_postal || "")}"></div>
    <div class="field"><label>Teléfono</label><input name="telefono" inputmode="tel" autocomplete="tel" value="${esc(p.telefono || "")}"></div>
    <div class="field"><label>Email</label><input name="email" type="email" autocomplete="email" value="${esc(p.email || "")}"></div>
    <div class="field"><label>Ingresos brutos</label><input name="ingresos_brutos" value="${esc(p.ingresos_brutos || "")}"></div>
    <div class="field"><label>Inicio de actividades</label><input name="inicio_actividades" type="date" value="${esc(p.inicio_actividades || "")}"></div>
    <p class="lead" style="grid-column:1/-1">CUIT, condición de IVA y domicilio fiscal son los datos que va a pedir AFIP. El CUIT, si lo cargás, tiene que tener 11 números.</p>`;
}

function htmlClaseProveedor(actual) {
  const v = actual === "generico" ? "generico" : (actual === "planta" ? "planta" : "");
  return `
    <div class="field full">
      <label>Qué es</label>
      <div class="chip-row">
        <label class="chip-choice"><input type="radio" name="clase" value="planta" ${v === "planta" ? "checked" : ""} required> Planta de carga</label>
        <label class="chip-choice"><input type="radio" name="clase" value="generico" ${v === "generico" ? "checked" : ""}> Proveedor de compra</label>
      </div>
      <small class="hint">La planta recibe y devuelve tubos (despacho y recepción). El proveedor de compra es para insumos, por ejemplo una tijera, y no entra en el circuito de tubos.</small>
    </div>`;
}

function esPlantaProveedor(p) {
  return String(p?.clase || "planta") !== "generico";
}

async function vistaProveedoresMenu() {
  history.replaceState(null, "", "#/proveedores/lista?clase=generico");
  return vistaProveedoresLista(new URLSearchParams("clase=generico"));
}

async function vistaProveedorNuevo() {
  setNav("prov-compra");
  app().innerHTML = `
    ${htmlMigasCatalogo("Cargar proveedor")}
    <h1>Cargar proveedor</h1>
    <p class="lead">Elegí primero si es una planta de tubos o un proveedor de compra. Después completá la ficha.</p>
    <div class="card">
      <form id="form-prov" class="grid form">
        ${htmlClaseProveedor("")}
        ${htmlCamposProveedor()}
        <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
      </form>
    </div>`;
  $("#form-prov").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (body.clase !== "planta" && body.clase !== "generico") return toast("Elegí si es planta o proveedor de compra", true);
    try {
      const r = await api("/api/proveedores", { method: "POST", body });
      toast(body.clase === "planta" ? "Planta cargada" : "Proveedor de compra cargado");
      location.hash = "#/proveedores/" + r.proveedor.id;
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaProveedoresLista(params) {
  const clase = params.get("clase") === "planta" ? "planta" : "generico";
  setNav(clase === "planta" ? "prov-planta" : "prov-compra");
  const [data, cuentas] = await Promise.all([
    api("/api/proveedores"),
    api("/api/compras/cuentas").catch(() => ({ cuentas: [] })),
  ]);
  const todos = data.proveedores || [];
  const deClase = (c) => todos.filter((p) => (String(p.clase || "planta") === "generico" ? "generico" : "planta") === c);
  const rows = deClase(clase);
  const nCompra = deClase("generico").length;
  const nPlanta = deClase("planta").length;
  const deudaDe = Object.fromEntries((cuentas.cuentas || []).map((c) => [String(c.proveedor_id), c]));
  const titulo = clase === "planta" ? "Plantas de carga" : "Proveedores de compra";
  const sinCuit = rows.filter((p) => !fmtCuitProv(p.cuit)).length;
  app().innerHTML = `
    ${htmlMigasCatalogo(titulo)}
    <h1>${titulo}</h1>
    <div class="tabs prov-tabs no-print">
      <a class="${clase === "generico" ? "active" : ""}" href="#/proveedores/lista?clase=generico">🧾 Proveedores de compra <span class="badge">${nCompra}</span></a>
      <a class="${clase === "planta" ? "active" : ""}" href="#/proveedores/lista?clase=planta">🏭 Plantas de carga <span class="badge">${nPlanta}</span></a>
    </div>
    <p class="lead">${clase === "planta"
      ? "Plantas donde se cargan los tubos: tienen despacho, recepción y tubos en posesión."
      : "A quién le compramos insumos, servicios y otros. Se usan al cargar facturas de compra y no entran en el circuito de tubos."}
      El tipo se cambia desde la ficha de cada uno.</p>
    <div class="toolbar no-print">
      <div class="field" style="flex:1;min-width:240px"><label>Buscar</label>
        <input id="prov-q" type="search" placeholder="Código, nombre, fantasía o CUIT…" autocomplete="off"></div>
      <div class="field"><label>CUIT</label>
        <select id="prov-cuit">
          <option value="">Todos</option>
          <option value="con">Con CUIT</option>
          <option value="sin">Sin CUIT (${sinCuit})</option>
        </select></div>
      <a class="btn copper" href="#/proveedores/nuevo">+ Cargar proveedor</a>
    </div>
    <div class="card" style="margin-top:14px" id="prov-lista"></div>`;

  const pintar = () => {
    const t = sinAcentos(($("#prov-q").value || "").trim());
    const dig = ($("#prov-q").value || "").replace(/\D/g, "");
    const fc = $("#prov-cuit").value;
    const vis = rows.filter((p) => {
      const tiene = !!fmtCuitProv(p.cuit);
      if (fc === "con" && !tiene) return false;
      if (fc === "sin" && tiene) return false;
      if (!t) return true;
      return sinAcentos(`${p.codigo || ""} ${p.nombre} ${p.fantasia || ""}`).includes(t)
        || (dig.length >= 3 && String(p.cuit || "").includes(dig));
    });
    $("#prov-lista").innerHTML = vis.length ? `
      <p class="lead" style="margin:0 0 8px">${vis.length} de ${rows.length}</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Código</th><th>Razón social</th><th>CUIT</th><th>IVA</th><th>Deuda</th>${clase === "planta" ? "<th>Tubos en planta</th>" : ""}<th></th></tr></thead>
        <tbody>
          ${vis.map((p) => {
            const cc = deudaDe[String(p.id)] || {};
            const cuit = fmtCuitProv(p.cuit);
            return `
            <tr>
              <td class="mono">${esc(p.codigo || "—")}</td>
              <td><a href="#/proveedores/${p.id}"><strong>${esc(p.nombre)}</strong></a>${p.fantasia ? `<br><small>${esc(p.fantasia)}</small>` : ""}</td>
              <td class="mono">${cuit ? esc(cuit) : `<span class="badge vacio">Sin CUIT</span>`}</td>
              <td>${esc(p.condicion_iva ? etiquetaCondicionIva(p.condicion_iva) : "—")}</td>
              <td class="mono"><a href="#/compras/cuenta/${p.id}">${money(cc.deuda || 0)}</a></td>
              ${clase === "planta" ? `<td class="mono">${Number(p.tubos_en_planta || 0)}</td>` : ""}
              <td><a class="btn" href="#/proveedores/${p.id}">Abrir ficha</a></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>` : `<p class="empty">${rows.length ? "Sin coincidencias." : `Todavía no hay ${clase === "planta" ? "plantas" : "proveedores de compra"}.`}</p>`;
  };
  $("#prov-q").oninput = pintar;
  $("#prov-cuit").onchange = pintar;
  pintar();
}

async function cambiarClaseProveedor(p, nueva) {
  if (nueva === "generico" && Number(p.tubos_en_planta_n || 0) > 0
    && !confirm(`${p.nombre} tiene ${p.tubos_en_planta_n} tubo(s) en planta. Si lo pasás a proveedor de compra no va a aparecer en despacho ni recepción. ¿Seguir?`)) return;
  try {
    await api("/api/proveedores/" + p.id, { method: "PUT", body: { clase: nueva } });
    toast(nueva === "planta" ? "Ahora es planta de carga" : "Ahora es proveedor de compra");
    route();
  } catch (err) { toast(err.message, true); }
}

async function vistaProveedorFicha(id, params) {
  const tab = params.get("tab") || "tubos";
  const [data, cc] = await Promise.all([
    api("/api/proveedores/" + id),
    api("/api/compras/cuentas/" + id).catch(() => null),
  ]);
  const p = data.proveedor;
  const r = data.resumen || {};
  const tubos = data.tubos || [];
  const docs = data.documentos || [];
  const movs = data.movimientos || [];
  const esPlanta = esPlantaProveedor(p);
  p.tubos_en_planta_n = tubos.length;
  setNav(esPlanta ? "prov-planta" : "prov-compra");
  app().innerHTML = `
    ${htmlMigasCatalogo(p.nombre, esPlanta ? ["#/proveedores/lista?clase=planta", "Plantas de carga"] : ["#/proveedores/lista?clase=generico", "Proveedores de compra"])}
    <h1>${esc(p.nombre)}</h1>
    <div class="prov-tipo no-print">
      <span>Tipo de proveedor:</span>
      <div class="seg">
        <button type="button" data-clase="generico" class="${esPlanta ? "" : "on"}">🧾 Proveedor de compra</button>
        <button type="button" data-clase="planta" class="${esPlanta ? "on" : ""}">🏭 Planta de carga</button>
      </div>
      <small>${esPlanta ? "Aparece en despacho y recepción de tubos." : "Se usa para facturas de compra; no entra en el circuito de tubos."}</small>
    </div>
    <p class="lead">
      ${p.codigo ? `Código <b class="mono">${esc(p.codigo)}</b> · ` : `<span class="badge vacio">Sin código</span> · `}
      ${p.fantasia ? esc(p.fantasia) + " · " : ""}
      ${fmtCuitProv(p.cuit) ? "CUIT " + esc(fmtCuitProv(p.cuit)) : `<span class="badge vacio">Sin CUIT</span> <small>cargalo con «Editar datos» para que salga en el TXT de compras ARCA</small>`}
      ${p.condicion_iva ? " · " + esc(etiquetaCondicionIva(p.condicion_iva)) : ""}
      ${p.activo ? "" : " · <em>Inactivo</em>"}
    </p>
    <p class="lead">
      ${esc([p.direccion, p.localidad, p.provincia, p.codigo_postal].filter(Boolean).join(" · ") || "Sin domicilio fiscal")}
      ${p.telefono ? " · " + esc(p.telefono) : ""}
      ${p.email ? " · " + esc(p.email) : ""}
      ${p.ingresos_brutos ? " · IIBB " + esc(p.ingresos_brutos) : ""}
    </p>
    <a class="banner-fact" href="#/compras/cuenta/${p.id}">Deuda con este proveedor: ${money(cc && cc.deuda != null ? cc.deuda : 0)}. Cargar facturas y pagos.</a>
    <div class="toolbar">
      <button class="btn copper" type="button" id="btn-edit-prov">Editar datos</button>
      <a class="btn" href="#/compras/cuenta/${p.id}">Cuenta y pagos</a>
      <a class="btn secondary" href="#/compras/factura?proveedor=${p.id}">Cargar factura de compra</a>
      ${esPlantaProveedor(p) ? `<a class="btn secondary" href="#/planta/despacho/${p.id}">Despacho a esta planta</a><a class="btn secondary" href="#/planta/recepcion/${p.id}">Recepción de esta planta</a>` : ""}
    </div>
    ${esPlantaProveedor(p) ? `
    <div class="grid stats">
      <div class="card stat en_planta"><div class="n">${r.en_posesion ?? tubos.length}</div><small>Tubos en posesión</small></div>
      <div class="card stat vacio"><div class="n">${r.tubos_enviados || 0}</div><small>Tubos enviados (hist.)</small></div>
      <div class="card stat cargado"><div class="n">${r.tubos_recibidos || 0}</div><small>Tubos recibidos (hist.)</small></div>
      <div class="card stat total"><div class="n">${(r.documentos_despacho || 0) + (r.documentos_recepcion || 0)}</div><small>Documentos planta</small></div>
    </div>
    <div class="tabs">
      <button data-tab="tubos" class="${tab === "tubos" ? "active" : ""}">En posesión (${tubos.length})</button>
      <button data-tab="docs" class="${tab === "docs" ? "active" : ""}">Documentos (${docs.length})</button>
      <button data-tab="movs" class="${tab === "movs" ? "active" : ""}">Movimientos</button>
    </div>
    <div id="prov-tab" class="card"></div>` : ""}`;

  app().querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { location.hash = "#/proveedores/" + id + "?tab=" + b.dataset.tab; };
  });
  app().querySelectorAll(".prov-tipo [data-clase]").forEach((b) => {
    b.onclick = () => { if (!b.classList.contains("on")) cambiarClaseProveedor(p, b.dataset.clase); };
  });

  const box = $("#prov-tab");
  if (box && tab === "docs") {
    box.innerHTML = docs.length ? `
      <h3>Documentos de planta</h3>
      <table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Remito</th><th>Cant.</th><th>Usuario</th><th>Estado</th></tr></thead>
        <tbody>
          ${docs.map((d) => `
            <tr>
              <td class="mono">${fmtFecha(d.fecha)}${d.hora ? " " + esc(d.hora) : ""}</td>
              <td>${d.tipo === "despacho" ? "Despacho" : "Recepción"}</td>
              <td class="mono">${esc(d.remito || "—")}</td>
              <td class="mono">${Number(d.cantidad || 0)}</td>
              <td>${esc(d.usuario_nombre || "—")}</td>
              <td>${esc(d.estado || "cerrado")}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p class="empty">Todavía no hay documentos con esta planta.</p>`;
  } else if (box && tab === "movs") {
    box.innerHTML = movs.length ? `
      <h3>Últimos movimientos (envío / retorno)</h3>
      <table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Tubo</th><th>Detalle</th></tr></thead>
        <tbody>
          ${movs.map((m) => `
            <tr>
              <td class="mono">${fmtFecha(m.fecha)}</td>
              <td>${esc(TIPOS[m.tipo] || m.tipo)}</td>
              <td class="mono">${esc(m.tubo_numero || "—")}</td>
              <td>${esc(m.observaciones || "—")}</td>
            </tr>`).join("")}
        </tbody>
      </table>` : `<p class="empty">Sin movimientos registrados para esta planta.</p>`;
  } else if (box) {
    box.innerHTML = `
      <h3>Tubos actualmente en esta planta</h3>
      <p class="lead">Cilindros con estado <b>en planta</b> asignados a ${esc(p.nombre)}.</p>
      ${tubos.length ? `
        <p class="mono" style="font-size:1.05rem;font-weight:700;margin-bottom:10px">${tubos.map((t) => esc(t.numero)).join(" · ")}</p>
        <table>
          <thead><tr><th>Número</th><th>Cód. prov.</th><th>Artículo</th><th>Propiedad</th><th>Lote</th><th>Envío</th></tr></thead>
          <tbody>
            ${tubos.map((t) => `
              <tr>
                <td class="mono"><a href="#/tubo/${t.id}">${esc(t.numero)}</a></td>
                <td class="mono">${esc(t.codigo_proveedor_mostrar || t.codigo_proveedor || "—")}</td>
                <td>${esc(t.articulo_descripcion || t.articulo_codigo || "")}</td>
                <td><span class="badge ${t.propiedad === "cliente" ? "cliente" : "empresa"}">${t.propiedad === "cliente" ? "Cliente" : "GN"}</span></td>
                <td class="mono">${esc(t.lote || "—")}</td>
                <td class="mono">${fmtFecha(t.fecha_envio_planta) || "—"}</td>
              </tr>`).join("")}
          </tbody>
        </table>` : `<p class="empty">No tiene tubos en posesión ahora.</p>`}`;
  }

  $("#btn-edit-prov").onclick = () => {
    abrirModal(`
      <h2>Editar ${esc(p.nombre)}</h2>
      <form id="form-edit-prov" class="grid form">
        ${htmlClaseProveedor(p.clase || "planta")}
        ${htmlCamposProveedor(p)}
        <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
      </form>`);
    $("#form-edit-prov").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await api("/api/proveedores/" + id, { method: "PUT", body: Object.fromEntries(new FormData(e.target)) });
        cerrarModal();
        toast("Proveedor actualizado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  };
}

function abrirModalUsuario(data, editando) {
  const modulos = data.modulos_permisos || [];
  const permisosActuales = editando?.permisos || {};
  abrirModal(`
    <h2 style="margin:0 0 12px">${editando ? "Modificar usuario" : "Nuevo usuario"}</h2>
    <form id="form-usu" class="grid form">
      <div class="field"><label>Usuario</label><input name="usuario" required value="${esc(editando?.usuario || "")}" ${editando ? "readonly" : ""}></div>
      <div class="field"><label>Nombre</label><input name="nombre" required value="${esc(editando?.nombre || "")}"></div>
      <div class="field"><label>${editando ? "Nueva clave (vacío = no cambia)" : "Clave"}</label>
        <input name="clave" type="password" ${editando ? "" : "required"} minlength="4" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true">
      </div>
      ${editando ? `<div class="field"><label>Estado</label>
        <select name="activo"><option value="1" ${editando.activo ? "selected" : ""}>Activo</option>
        <option value="0" ${!editando.activo ? "selected" : ""}>Suspendido</option></select></div>` : ""}
      <div class="field full">
        <div class="toolbar" style="margin-bottom:8px;gap:8px;flex-wrap:wrap">
          <strong>Permisos del menú</strong>
          <button type="button" class="btn ghost" id="btn-perm-todos">Marcar todos</button>
          <button type="button" class="btn ghost" id="btn-perm-ninguno">Quitar todos</button>
        </div>
        <div class="grid" id="usu-permisos" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px">
          ${modulos.map((m) => `
            <div class="card" style="margin:0;padding:10px 12px">
              <strong style="display:block;margin-bottom:6px">${esc(m.label)}</strong>
              <div style="display:flex;flex-direction:column;gap:5px">
                ${(m.permisos || []).map((p) => `
                  <label class="check-inline">
                    <input type="checkbox" data-perm="${esc(p.id)}" ${permisosActuales[p.id] ? "checked" : ""}>
                    ${esc(p.label)}
                  </label>`).join("")}
              </div>
            </div>`).join("")}
        </div>
        <p class="muted" style="margin-top:8px">Marcá qué ve cada persona en el menú. Ya no hace falta elegir un perfil o rol.</p>
      </div>
      <div class="field full toolbar">
        <button class="btn copper" type="submit">${editando ? "Guardar cambios" : "Guardar usuario"}</button>
        <button class="btn ghost" type="button" id="btn-usu-cancel">Cancelar</button>
        ${editando ? `<button class="btn danger" type="button" id="btn-usu-del">Eliminar</button>` : ""}
      </div>
    </form>`);
  const modalEl = document.querySelector(".modal-back .modal");
  if (modalEl) modalEl.style.width = "min(960px, 100%)";

  const leerPermisosForm = () => {
    const out = {};
    document.querySelectorAll("#usu-permisos [data-perm]").forEach((el) => {
      out[el.dataset.perm] = !!el.checked;
    });
    return out;
  };
  $("#btn-perm-todos").onclick = () => {
    document.querySelectorAll("#usu-permisos [data-perm]").forEach((el) => { el.checked = true; });
  };
  $("#btn-perm-ninguno").onclick = () => {
    document.querySelectorAll("#usu-permisos [data-perm]").forEach((el) => { el.checked = false; });
  };
  $("#btn-usu-cancel").onclick = () => cerrarModal();
  $("#form-usu").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const body = {
      nombre: fd.nombre,
      permisos: leerPermisosForm(),
    };
    try {
      if (editando) {
        body.activo = fd.activo !== "0";
        if (fd.clave) body.clave = fd.clave;
        await api("/api/usuarios/" + editando.id, { method: "PUT", body });
        toast("Usuario actualizado");
        if (state.usuario && Number(state.usuario.id) === Number(editando.id)) {
          state.usuario.permisos = body.permisos;
          aplicarPermisos();
        }
      } else {
        body.usuario = fd.usuario;
        body.clave = fd.clave;
        await api("/api/usuarios", { method: "POST", body });
        toast("Usuario creado");
      }
      cerrarModal();
      route();
    } catch (err) { toast(err.message, true); }
  };
  if (editando) {
    $("#btn-usu-del").onclick = async () => {
      if (!confirm("¿Eliminar este usuario?")) return;
      try {
        await api("/api/usuarios/" + editando.id, { method: "DELETE" });
        toast("Usuario eliminado");
        cerrarModal();
        route();
      } catch (err) { toast(err.message, true); }
    };
  }
}

async function vistaUsuarios() {
  setNav("usuarios");
  state._usuEdit = null;
  state._usuNuevo = false;
  const data = await api("/api/usuarios");
  const resumenPerm = (u) => {
    const p = u.permisos || {};
    const n = Object.values(p).filter(Boolean).length;
    return n ? n + " permisos" : "sin permisos";
  };
  app().innerHTML = `
    <h1>Usuarios y permisos</h1>
    <p class="lead">Listado de cuentas. Creá o editá y marcá qué puede ver cada persona en el menú.</p>
    <div class="toolbar" style="margin-bottom:12px">
      <button type="button" class="btn copper" id="btn-usu-nuevo">＋ Crear usuario</button>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>Usuario</th><th>Nombre</th><th>Permisos</th><th>Estado</th><th></th></tr></thead>
        <tbody>${data.usuarios.map((u) => `
          <tr>
            <td class="mono">${esc(u.usuario)}</td>
            <td>${esc(u.nombre)}</td>
            <td class="muted">${esc(resumenPerm(u))}</td>
            <td>${u.activo ? "Activo" : "Suspendido"}</td>
            <td><button class="btn ghost" type="button" data-edit="${u.id}">Editar</button></td>
          </tr>`).join("")}</tbody>
      </table>
    </div>`;

  $("#btn-usu-nuevo").onclick = () => abrirModalUsuario(data, null);
  document.querySelectorAll("[data-edit]").forEach((b) => {
    b.onclick = () => {
      const u = data.usuarios.find((x) => Number(x.id) === Number(b.dataset.edit));
      if (u) abrirModalUsuario(data, u);
    };
  });
}

function labelSeccionWeb(id) {
  return ({
    inicio: "Inicio",
    oxigenoterapia: "Oxigenoterapia",
    gases: "Gases industriales",
    helio: "Helio",
    sanatorios: "Sanatorios",
    contacto: "Contacto",
    trabajar: "Trabajar / empleo",
    otra: "Otras",
    interno: "Interno",
  })[id] || id;
}

function nombrePaisWeb(code) {
  const c = String(code || "").toUpperCase();
  return ({
    AR: "Argentina", BR: "Brasil", UY: "Uruguay", CL: "Chile", PY: "Paraguay", BO: "Bolivia",
    PE: "Perú", CO: "Colombia", VE: "Venezuela", MX: "México", US: "Estados Unidos", CA: "Canadá",
    ES: "España", IT: "Italia", FR: "Francia", DE: "Alemania", PT: "Portugal", GB: "Reino Unido",
    CN: "China", JP: "Japón", IN: "India", AU: "Australia", NZ: "Nueva Zelanda", ZA: "Sudáfrica",
    RU: "Rusia", NL: "Países Bajos", BE: "Bélgica", CH: "Suiza", AT: "Austria", SE: "Suecia",
    NO: "Noruega", DK: "Dinamarca", FI: "Finlandia", PL: "Polonia", IE: "Irlanda", IL: "Israel",
    AE: "Emiratos Árabes", SA: "Arabia Saudita", EG: "Egipto", MA: "Marruecos", CR: "Costa Rica",
    PA: "Panamá", EC: "Ecuador", GT: "Guatemala", HN: "Honduras", SV: "El Salvador", NI: "Nicaragua",
    DO: "Rep. Dominicana", CU: "Cuba", PR: "Puerto Rico", XX: "Desconocido",
  })[c] || c || "—";
}

function fmtSegundos(s) {
  const n = Math.max(0, Number(s) || 0);
  if (n < 60) return n + " s";
  const m = Math.floor(n / 60);
  const r = n % 60;
  return m + " min" + (r ? " " + r + " s" : "");
}

function barrasWeb(dias) {
  const max = Math.max(1, ...dias.map((d) => Math.max(d.personas || 0, d.bots || 0, d.total || 0)));
  return `<div class="web-bars" style="display:flex;align-items:flex-end;gap:4px;min-height:140px;padding:8px 0">
    ${dias.map((d) => {
      const hP = Math.round(((d.personas || 0) / max) * 120);
      const hB = Math.round(((d.bots || 0) / max) * 120);
      const tip = `${d.fecha}: ${d.personas || 0} personas · ${d.bots || 0} bots · WA ${d.whatsapp || 0}`;
      return `<div title="${esc(tip)}" style="flex:1;min-width:6px;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:2px">
        <div style="width:100%;display:flex;align-items:flex-end;gap:1px;height:120px">
          <div style="flex:1;background:#2f6b4f;height:${hP}px;border-radius:3px 3px 0 0"></div>
          <div style="flex:1;background:#b0b8c0;height:${hB}px;border-radius:3px 3px 0 0"></div>
        </div>
      </div>`;
    }).join("")}
  </div>
  <p class="muted" style="margin:0"><span style="display:inline-block;width:10px;height:10px;background:#2f6b4f;border-radius:2px;margin-right:4px"></span>Personas
    <span style="display:inline-block;width:10px;height:10px;background:#b0b8c0;border-radius:2px;margin:0 4px 0 12px"></span>Bots</p>`;
}

function cargarJsVectorMap() {
  if (window.jsVectorMap) return Promise.resolve();
  if (!document.querySelector("link[data-jsvectormap]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://cdn.jsdelivr.net/npm/jsvectormap@1.5.3/dist/css/jsvectormap.min.css";
    link.dataset.jsvectormap = "1";
    document.head.appendChild(link);
  }
  const load = (src) => new Promise((resolve, reject) => {
    if ([...document.scripts].some((s) => s.src === src)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar el mapa mundial"));
    document.head.appendChild(s);
  });
  return load("https://cdn.jsdelivr.net/npm/jsvectormap@1.5.3/dist/js/jsvectormap.min.js")
    .then(() => load("https://cdn.jsdelivr.net/npm/jsvectormap@1.5.3/dist/maps/world.js"));
}

function pintarMapaWebMundial(paises, ciudades) {
  const el = $("#web-world-map");
  if (!el || !window.jsVectorMap) return;
  el.innerHTML = "";
  const values = {};
  (paises || []).forEach((p) => {
    if (p.id && p.id !== "—") values[String(p.id).toUpperCase()] = Number(p.personas || p.total || 0);
  });
  const markers = (ciudades || [])
    .filter((c) => Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng)))
    .slice(0, 40)
    .map((c) => ({
      name: `${c.ciudad || "Ciudad"} (${nombrePaisWeb(c.pais)}) · ${c.personas || 0}`,
      coords: [Number(c.lat), Number(c.lng)],
      personas: Number(c.personas || 0),
    }));
  try {
    new window.jsVectorMap({
      selector: "#web-world-map",
      map: "world",
      backgroundColor: "transparent",
      draggable: true,
      zoomButtons: true,
      zoomOnScroll: false,
      regionStyle: {
        initial: { fill: "#1a3d32", stroke: "#0d1f1a", strokeWidth: 0.4, fillOpacity: 1 },
        hover: { fill: "#3d9b6e", fillOpacity: 0.95 },
        selected: { fill: "#c4a35a" },
      },
      markerStyle: {
        initial: { fill: "#e8c56a", stroke: "#1a2e26", strokeWidth: 1, r: 4 },
        hover: { fill: "#fff3c4", stroke: "#1a2e26" },
      },
      series: {
        regions: [{
          attribute: "fill",
          scale: ["#234f42", "#2f6b4f", "#3f9a6a", "#7bc49a", "#c4e6d2"],
          values,
          min: 0,
          max: Math.max(1, ...Object.values(values), 1),
        }],
      },
      markers,
      onRegionTooltipShow(event, tip, code) {
        const n = values[String(code).toUpperCase()] || 0;
        tip.text(`${nombrePaisWeb(code)} · ${n} visita${n === 1 ? "" : "s"} (personas)`);
      },
      onMarkerTooltipShow(event, tip, index) {
        const m = markers[index];
        if (m) tip.text(m.name);
      },
    });
  } catch (err) {
    el.innerHTML = `<p class="empty">No se pudo dibujar el mapa: ${esc(err.message || err)}</p>`;
  }
}

async function vistaWebAdmin(params) {
  setNav("web");
  if (!puede("admin") && !puedePermiso("administracion.web", "administracion.empresa")) {
    app().innerHTML = `<p class="empty">Sin permiso.</p>`;
    return;
  }
  const todo = params.get("todo") === "1";
  const hasta = params.get("hasta") || hoyInput();
  let desde = params.get("desde") || "";
  const qs = new URLSearchParams();
  if (todo) qs.set("todo", "1");
  if (desde) qs.set("desde", desde);
  if (hasta) qs.set("hasta", hasta);
  const data = await api("/api/web/stats?" + qs.toString());
  desde = data.desde || desde;
  const hastaOk = data.hasta || hasta;
  const r = data.resumen || {};
  const hist = data.historico || {};
  const secciones = data.por_seccion || [];
  const paises = data.por_pais || [];
  const regiones = data.por_region || [];
  const ciudades = data.por_ciudad || [];
  const maxSec = Math.max(1, ...secciones.map((s) => s.personas || 0));
  const maxPais = Math.max(1, ...paises.map((p) => p.personas || 0));
  app().innerHTML = `
    <h1>Web</h1>
    <p class="lead">Visitas al sitio público, mapa de procedencia, secciones y WhatsApp. Personas vs bots.</p>
    <form id="f-web" class="toolbar">
      <div class="field"><label>Desde</label><input name="desde" type="date" value="${esc(desde)}" required></div>
      <div class="field"><label>Hasta</label><input name="hasta" type="date" value="${esc(hastaOk)}" required></div>
      <button class="btn copper" type="submit">Actualizar</button>
      <a class="btn ghost" href="#/web?todo=1">Todo el histórico</a>
    </form>
    <div class="card web-hist-banner" style="margin-top:12px">
      <h3 style="margin-top:0">Histórico desde el inicio del registro</h3>
      <p class="lead" style="margin:0 0 8px">${esc(hist.nota || "")}</p>
      <div class="grid stats">
        <div class="card stat"><div class="n">${hist.pageviews_personas || 0}</div><small>Personas (histórico)</small></div>
        <div class="card stat vacio"><div class="n">${hist.pageviews_bots || 0}</div><small>Bots (histórico)</small></div>
        <div class="card stat total"><div class="n">${hist.pageviews_total || 0}</div><small>Visitas totales</small></div>
        <div class="card stat"><div class="n">${hist.whatsapp_personas || 0}</div><small>WhatsApp (histórico)</small></div>
      </div>
      <p class="muted" style="margin:8px 0 0">Primer registro: ${hist.primer_registro ? fmtFecha(hist.primer_registro) : "—"}
        · Último: ${hist.ultimo_registro ? fmtFecha(hist.ultimo_registro) : "—"}</p>
    </div>
    <div class="grid stats" style="margin-top:12px">
      <div class="card stat"><div class="n">${r.hoy?.personas || 0}</div><small>Personas hoy</small></div>
      <div class="card stat"><div class="n">${r.semana?.personas || 0}</div><small>Personas esta semana</small></div>
      <div class="card stat"><div class="n">${r.mes?.personas || 0}</div><small>Personas este mes</small></div>
      <div class="card stat"><div class="n">${fmtSegundos(r.tiempo_promedio_seg)}</div><small>Tiempo promedio</small></div>
    </div>
    <div class="grid stats">
      <div class="card stat cargado"><div class="n">${r.pageviews_personas || 0}</div><small>Visitas personas (período)</small></div>
      <div class="card stat vacio"><div class="n">${r.pageviews_bots || 0}</div><small>Visitas bots (período)</small></div>
      <div class="card stat total"><div class="n">${r.pageviews_total || 0}</div><small>Visitas totales</small></div>
      <div class="card stat"><div class="n">${r.whatsapp_personas || 0}</div><small>Clics WhatsApp (personas)</small></div>
    </div>
    <div class="card web-world-card" style="margin-top:12px">
      <h3 style="margin-top:0">Mapa de entradas</h3>
      <p class="lead">Intensidad por país y puntos por ciudad (geolocalización de la visita en Vercel).</p>
      <div id="web-world-map" class="web-world-map" aria-label="Mapa mundial de visitas"></div>
      <div class="grid form" style="margin-top:14px;gap:12px">
        <div class="table-wrap">
          <h4 style="margin:0 0 8px">Países</h4>
          <table>
            <thead><tr><th>País</th><th>Personas</th><th>Bots</th><th></th></tr></thead>
            <tbody>
              ${paises.length ? paises.slice(0, 12).map((p) => `<tr>
                <td>${esc(nombrePaisWeb(p.id))} <span class="muted mono">${esc(p.id)}</span></td>
                <td class="mono">${p.personas || 0}</td>
                <td class="mono">${p.bots || 0}</td>
                <td style="min-width:90px"><div class="web-meter"><div style="width:${Math.round(((p.personas || 0) / maxPais) * 100)}%"></div></div></td>
              </tr>`).join("") : `<tr><td colspan="4" class="empty">Sin datos de país todavía.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="table-wrap">
          <h4 style="margin:0 0 8px">Regiones</h4>
          <table>
            <thead><tr><th>Región</th><th>Personas</th><th>Bots</th></tr></thead>
            <tbody>
              ${regiones.length ? regiones.slice(0, 12).map((p) => {
                const [cc, reg] = String(p.id).split("-");
                return `<tr>
                  <td>${esc(nombrePaisWeb(cc))} · ${esc(reg || "—")}</td>
                  <td class="mono">${p.personas || 0}</td>
                  <td class="mono">${p.bots || 0}</td>
                </tr>`;
              }).join("") : `<tr><td colspan="3" class="empty">Sin regiones todavía.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="table-wrap">
          <h4 style="margin:0 0 8px">Ciudades</h4>
          <table>
            <thead><tr><th>Ciudad</th><th>País</th><th>Personas</th></tr></thead>
            <tbody>
              ${ciudades.length ? ciudades.slice(0, 12).map((c) => `<tr>
                <td>${esc(c.ciudad || "—")}</td>
                <td>${esc(nombrePaisWeb(c.pais))}</td>
                <td class="mono">${c.personas || 0}</td>
              </tr>`).join("") : `<tr><td colspan="3" class="empty">Sin ciudades todavía.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:12px">
      <h3>Visitas por día</h3>
      ${barrasWeb(data.por_dia || [])}
    </div>
    <div class="card" style="margin-top:12px">
      <h3>Secciones exploradas (personas)</h3>
      ${secciones.length ? `<table>
        <thead><tr><th>Sección</th><th>Personas</th><th>Bots</th><th></th></tr></thead>
        <tbody>${secciones.map((s) => `
          <tr>
            <td>${esc(labelSeccionWeb(s.id))}</td>
            <td class="mono">${s.personas || 0}</td>
            <td class="mono">${s.bots || 0}</td>
            <td style="min-width:120px">
              <div style="background:#e8eee9;border-radius:4px;height:10px;overflow:hidden">
                <div style="height:100%;width:${Math.round(((s.personas || 0) / maxSec) * 100)}%;background:#2f6b4f"></div>
              </div>
            </td>
          </tr>`).join("")}
        </tbody>
      </table>` : `<p class="empty">Todavía no hay visitas registradas en este período.</p>`}
      <p class="muted" style="margin-top:8px">Sesiones distintas: ${r.sesiones_personas || 0} personas · ${r.sesiones_bots || 0} bots</p>
    </div>
    <div class="card" style="margin-top:12px">
      <h3>Mensaje de WhatsApp (lead)</h3>
      <p class="lead">Se agrega al final de los mensajes que envían los clientes desde el sitio (p. ej. «Hola Gasonor…»).</p>
      <form id="f-wa-msg" class="grid form">
        <div class="field full">
          <label>Texto del lead</label>
          <textarea name="wa_mensaje" rows="3" required maxlength="280">${esc(data.wa_mensaje || "")}</textarea>
        </div>
        <div class="field full toolbar">
          <button class="btn copper" type="submit">Guardar mensaje</button>
        </div>
      </form>
      <p class="muted">Ejemplo actual: Hola Gasonor, quisiera consultar sobre oxigenoterapia o gases. ${esc(data.wa_mensaje || "")}</p>
    </div>`;

  $("#f-web").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    location.hash = `#/web?desde=${fd.get("desde")}&hasta=${fd.get("hasta")}`;
  };
  $("#f-wa-msg").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/web/config", { method: "PUT", body: fd });
      toast("Mensaje de WhatsApp actualizado");
    } catch (err) { toast(err.message, true); }
  };
  try {
    await cargarJsVectorMap();
    pintarMapaWebMundial(paises, ciudades);
  } catch (err) {
    const box = $("#web-world-map");
    if (box) box.innerHTML = `<p class="empty">${esc(err.message || "No se pudo cargar el mapa")}</p>`;
  }
}

async function elegirProveedor(modo) {
  setNav("envios-planta");
  if (modo === "recepcion") {
    const data = await api("/api/planta/resumen");
    app().innerHTML = `
      <h1>Recepción de planta</h1>
      <p class="lead">${rolActual() === "despacho"
        ? "En el celular: escaneá los tubos que vuelven. Se guarda un registro pendiente; administración completa los lotes en la PC."
        : "Escaneá los tubos recibidos. Podés cerrar con lotes al confirmar, o usar Completar recepciones para lo que escaneó despacho."}</p>
      ${rolActual() === "admin" ? `<p><a class="btn copper" href="#/planta/completar">Ver recepciones pendientes de completar</a></p>` : ""}
      <div class="grid stats">
        <div class="card stat cargado"><div class="n">${data.total || 0}</div><small>Total en todas las plantas</small></div>
        ${data.sin_planta ? `<div class="card stat vacio"><div class="n">${data.sin_planta}</div><small>En planta sin proveedor</small></div>` : ""}
      </div>
      <div class="grid form plantas-resumen">
        ${(data.plantas || []).map((p) => `
          <a class="card plant-pick ${Number(p.cantidad) ? "" : "vacia"}" href="#/planta/recepcion/${p.id}">
            <strong>${esc(p.nombre)}</strong>
            <div class="n">${p.cantidad}</div>
            <small>${Number(p.cantidad) === 1 ? "tubo cargándose" : "tubos cargándose"}</small>
          </a>`).join("") || `<p class="empty">No hay plantas cargadas. Cargá un proveedor primero.</p>`}
      </div>
      ${puede("admin") ? `<p><a href="#/proveedores">Administrar proveedores</a> · <a href="#/envios/planta">← Volver</a></p>` : `<p><a href="#/envios/planta">← Volver</a></p>`}`;
    return;
  }
  const data = await api("/api/proveedores?clase=planta");
  app().innerHTML = `
    <h1>Despacho a planta</h1>
    <p class="lead">Seleccione el proveedor al que envía los tubos.</p>
    <div class="grid form">
      ${data.proveedores.map((p) => `
        <a class="card" href="#/planta/despacho/${p.id}" style="text-decoration:none">
          <strong>${esc(p.nombre)}</strong>
          <p class="lead">${esc(p.telefono || "Sin teléfono")}</p>
        </a>`).join("") || `<p class="empty">Cargue un proveedor primero.</p>`}
    </div>
    ${puede("admin") ? `<p><a href="#/proveedores">Administrar proveedores</a> · <a href="#/envios/planta">← Volver</a></p>` : `<p><a href="#/envios/planta">← Volver</a></p>`}`;
}

function esMovil() {
  const ua = navigator.userAgent || "";
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua)) return true;
  if (navigator.maxTouchPoints > 1 && Math.min(window.screen.width, window.screen.height) <= 1024) return true;
  if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches && window.innerWidth <= 900) return true;
  return false;
}

function scanSafe(fn, ...args) {
  try {
    if (window.GasonorScan && typeof window.GasonorScan[fn] === "function") {
      return window.GasonorScan[fn](...args);
    }
  } catch (_) {}
  return undefined;
}

function persistScanLista() {
  try {
    sessionStorage.setItem("gasonor_scan", JSON.stringify({
      lista: state.scanLista || [],
      modo: state.scanModo || null,
      proveedor: state.scanProveedor || null,
      cliente: state.scanCliente || null,
    }));
  } catch (_) {}
}

function restoreScanLista(esperado) {
  try {
    const raw = sessionStorage.getItem("gasonor_scan");
    if (!raw) return;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.lista)) return;
    if (esperado) {
      if (esperado.modo != null && String(data.modo) !== String(esperado.modo)) return;
      if (esperado.proveedor != null && String(data.proveedor) !== String(esperado.proveedor)) return;
      if (esperado.cliente != null && String(data.cliente) !== String(esperado.cliente)) return;
    }
    if (!(state.scanLista && state.scanLista.length) && data.lista.length) {
      state.scanLista = data.lista;
      state.scanModo = data.modo;
      state.scanProveedor = data.proveedor;
      state.scanCliente = data.cliente;
    }
  } catch (_) {}
}

function clearScanPersist() {
  try { sessionStorage.removeItem("gasonor_scan"); } catch (_) {}
}

/** Confirmación en pantalla (no usa window.confirm: en celular con cámara se cuelga). */
function pedirConfirmacion(mensaje) {
  return new Promise(async (resolve) => {
    try { await scanSafe("stop"); } catch (_) {}
    const prev = document.getElementById("modal-confirm-scan");
    if (prev) prev.remove();
    const wrap = document.createElement("div");
    wrap.id = "modal-confirm-scan";
    wrap.className = "modal-back modal-confirm-scan";
    wrap.innerHTML = `
      <div class="modal card" role="dialog" aria-modal="true">
        <h2>Advertencia</h2>
        <p class="lead" style="white-space:pre-wrap">${esc(mensaje)}</p>
        <div class="toolbar" style="margin-top:14px;flex-wrap:wrap;gap:8px">
          <button type="button" class="btn copper" id="confirm-si">Sí, proseguir</button>
          <button type="button" class="btn ghost" id="confirm-no">Cancelar</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const done = (ok) => {
      wrap.remove();
      resolve(!!ok);
    };
    wrap.querySelector("#confirm-si").onclick = () => done(true);
    wrap.querySelector("#confirm-no").onclick = () => done(false);
    wrap.addEventListener("click", (e) => { if (e.target === wrap) done(false); });
  });
}

function debeConfirmarDespacho(r) {
  return !!(r && (r.requiere_confirmacion || (r.avisos && r.avisos.length) || r.resultado === "advertencia"));
}

async function confirmarAdvertenciaDespacho(r) {
  const avisos = (r && r.avisos) || [];
  const base = (r && r.mensaje) || (avisos.length ? avisos.join(" ") : "");
  if (!base && !(r && r.requiere_confirmacion)) return true;
  const msg = base
    ? (String(base).includes("Proseguir") ? base : `${base}\n\n¿Proseguir igual?`)
    : "Este tubo no está en el estado habitual.\n\n¿Proseguir igual?";
  return pedirConfirmacion(msg);
}

function scanClave(t) {
  if (t.nuevo || t.id == null || t.id === "") return "n:" + (t.codigo_proveedor || t.numero);
  return "id:" + t.id;
}

function quitarDeLista(clave) {
  state.scanLista = state.scanLista.filter((t) => scanClave(t) !== String(clave));
  persistScanLista();
  pintarListaScan();
}

function htmlPropiedadScan(t) {
  if (t.nuevo) {
    return `<button type="button" class="prop-warn" data-reg="${esc(scanClave(t))}" title="Registrar en la base">
      <span class="warn-tri" aria-hidden="true">⚠</span> No registrado
    </button>`;
  }
  const cli = t.propiedad === "cliente";
  return `<span class="badge ${cli ? "cliente" : "empresa"}">${cli ? "Cliente" : "GN"}</span>`;
}

function htmlListaScan() {
  if (!state.scanLista.length) return `<p class="empty">Todavía no hay tubos en la lista.</p>`;
  return `
    <div class="table-wrap">
      <table class="scan-table">
        <thead>
          <tr><th>Nº tubo</th><th>Cód. proveedor</th><th>Propiedad</th><th>Artículo</th><th></th></tr>
        </thead>
        <tbody>
          ${state.scanLista.map((t) => `
            <tr class="${t.nuevo ? "scan-row-nuevo" : ""}">
              <td class="mono">${esc(t.numero || "—")}</td>
              <td class="mono">${esc(t.codigo_proveedor || "—")}</td>
              <td>${htmlPropiedadScan(t)}</td>
              <td>${esc(t.articulo_descripcion || t.articulo_codigo || "")}</td>
              <td><button type="button" class="btn ghost" onclick="quitarDeLista('${esc(scanClave(t))}')">Quitar</button></td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
}

function pintarListaScan() {
  const ul = $("#lista-scan");
  if (ul) ul.innerHTML = htmlListaScan();
  const n = $("#scan-n");
  if (n) n.textContent = String(state.scanLista.length);
  ul?.querySelectorAll("[data-reg]").forEach((btn) => {
    btn.onclick = () => {
      const clave = btn.getAttribute("data-reg");
      const t = state.scanLista.find((x) => scanClave(x) === clave);
      if (t) modalRegistrarDesdeScan(t.codigo_leido || t.codigo_proveedor || t.numero, clave, {
        contexto: String(state.scanModo || "").startsWith("cli-") ? "cliente" : "planta",
      });
    };
  });
}

function htmlBloqueCamara(hint) {
  if (!esMovil()) {
    return `<p class="scan-pc-hint">Estás en <b>PC</b>: usá la carga manual con el <b>número de tubo</b> o el <b>código de proveedor</b>. La cámara solo se muestra en el celular.</p>`;
  }
  return `
    <div class="scan-cam-panel" id="scan-cam-panel" data-activo="0">
      <button class="btn copper btn-cam-lg" type="button" id="btn-cam">Activar escáner continuo</button>
      <p class="scan-hint scan-hint-idle">La cámara queda apagada hasta que la actives. Mientras tanto podés cargar códigos a mano.</p>
      <div class="scan-stage-wrap" id="scan-stage-wrap" hidden>
        <div class="scan-stage">
          <div id="lector"></div>
          <div class="scan-aim" aria-hidden="true">
            <div class="shade"></div>
            <div class="scan-window"></div>
            <div class="scan-laser"></div>
          </div>
        </div>
        <p class="scan-hint">${hint}</p>
        <div class="toolbar" style="margin-top:8px;gap:8px;flex-wrap:wrap">
          <button class="btn secondary" type="button" id="btn-refocus">Reenfocar</button>
          <button class="btn secondary btn-cam-lg" type="button" id="btn-stop">Detener escáner</button>
        </div>
        <p class="scan-hint" style="margin-top:6px;opacity:.85">Si se ve borroso: <b>tocá la imagen</b> o el botón <b>Reenfocar</b>.</p>
      </div>
    </div>`;
}

function enlazarCamaraScan(onCode) {
  if (!esMovil()) return;
  const btnCam = $("#btn-cam");
  const btnStop = $("#btn-stop");
  const btnFocus = $("#btn-refocus");
  const wrap = $("#scan-stage-wrap");
  const panel = $("#scan-cam-panel");
  const idle = $(".scan-hint-idle");
  const mostrar = (on) => {
    if (wrap) wrap.hidden = !on;
    if (panel) panel.dataset.activo = on ? "1" : "0";
    if (btnCam) btnCam.hidden = !!on;
    if (idle) idle.hidden = !!on;
  };
  if (btnCam) {
    btnCam.onclick = async () => {
      mostrar(true);
      try {
        scanSafe("unlockAudio");
        await scanSafe("start", "lector", onCode);
        toast("Escáner activo — pasá los tubos por la línea roja");
      } catch (err) {
        mostrar(false);
        toast(err.message || "No se pudo abrir la cámara. Usá carga manual.", true);
      }
    };
  }
  if (btnFocus) {
    btnFocus.onclick = async () => {
      try {
        toast("Reenfocando…");
        await scanSafe("refocus", true);
      } catch (_) {}
    };
  }
  if (btnStop) {
    btnStop.onclick = async () => {
      try { await scanSafe("stop"); } catch (_) {}
      mostrar(false);
      toast("Escáner detenido");
    };
  }
}

function agregarALista(tubo, codigo) {
  const code = String(codigo || "").trim();
  if (state.scanLista.some((t) => scanClave(t) === scanClave(tubo) || String(t.codigo_proveedor) === code || String(t.numero) === code)) {
    scanSafe("beep", "dup");
    scanSafe("showLast", "Ya está: " + code, "dup");
    toast("Ya está en la lista", true);
    return false;
  }
  scanSafe("beep", "ok");
  const etiqueta = tubo.nuevo ? "No registrado: " : "Agregado: ";
  const detalle = [tubo.numero, tubo.codigo_proveedor].filter(Boolean).join(" · ") || code;
  scanSafe("showLast", etiqueta + detalle, tubo.nuevo ? "read" : "ok");
  tubo.codigo_leido = code;
  state.scanLista.unshift(tubo);
  persistScanLista();
  pintarListaScan();
  return true;
}

function gasesPorRubro(rubro) {
  if (rubro === "medicinal") {
    return ["Oxígeno", "Aire medicinal", "Óxido nitroso", "Mezcla"];
  }
  return ["Oxígeno", "Nitrógeno", "Argón", "CO2", "Helio", "Athal"];
}

function capacidadesTuboOpts() {
  return ["3/4", "1", "1.5", "2", "2.5", "3", "4", "5", "6", "8", "10"];
}

function modalRegistrarDesdeScan(codigoLeido, claveLista, opts = {}) {
  const leido = String(codigoLeido || "").trim();
  const contexto = opts.contexto === "cliente" ? "cliente" : "planta";
  const estadoAlta = contexto === "cliente" ? "cargado" : "vacio";
  const caps = capacidadesTuboOpts();
  abrirModal(`
    <h2 class="modal-warn-title"><span class="warn-tri" aria-hidden="true">⚠</span> Tubo no registrado</h2>
    <p class="lead">Escaneaste <span class="mono">${esc(leido)}</span>. Por defecto vinculalo a un tubo GN existente. Solo usá <b>Crear nuevo</b> si hace falta darlo de alta.</p>

    <div class="field full">
      <label>¿Qué escaneaste?</label>
      <div class="toolbar" id="reg-tipo-leido">
        <label class="chip"><input type="radio" name="tipo_leido" value="proveedor" checked> Código de proveedor / barras</label>
        <label class="chip"><input type="radio" name="tipo_leido" value="numero"> Número de tubo GN</label>
      </div>
    </div>

    <div class="tabs" id="reg-tabs">
      <button type="button" class="active" data-reg-tab="vincular">Vincular existente</button>
      <button type="button" data-reg-tab="crear">Crear nuevo</button>
    </div>

    <div id="reg-pane-vincular">
      <div class="field full">
        <label id="reg-busca-label">Número de tubo GN a vincular</label>
        <div class="cli-suggest">
          <input id="reg-busca-tubo" placeholder="Ej: 7162" autocomplete="off" inputmode="search">
          <ul id="reg-lista-tubos" hidden></ul>
        </div>
        <p class="lead" style="margin:6px 0 0" id="reg-busca-hint">Buscá el tubo de Gasonor y vinculá el código escaneado. El nº de trazabilidad de planta se carga cuando vuelve.</p>
      </div>
      <div id="reg-tubo-sel" class="card" hidden style="margin:10px 0;padding:10px"></div>
      <div class="field full toolbar">
        <button class="btn copper" type="button" id="reg-vincular">Vincular y sumar a la lista</button>
      </div>
    </div>

    <form id="form-reg-scan" class="grid form" hidden>
      <div class="field" id="reg-wrap-numero">
        <label>Número de tubo GN</label>
        <input name="numero" id="reg-numero" required placeholder="Obligatorio. No uses el código del proveedor" autocomplete="off">
        <small class="hint">Si el tubo no está en la base, el número nuestro es obligatorio.</small>
      </div>
      <div class="field" id="reg-wrap-codp">
        <label>Código proveedor</label>
        <input name="codigo_proveedor" id="reg-codp" value="${esc(leido)}" autocomplete="off">
      </div>
      <div class="field full"><label>Uso</label>
        <div class="chip-row">
          <label class="chip-choice"><input type="radio" name="rubro" value="medicinal" checked> Medicinal</label>
          <label class="chip-choice"><input type="radio" name="rubro" value="industrial"> Industrial</label>
        </div>
      </div>
      <div class="field full"><label>Tipo de gas</label>
        <select name="grupo" id="reg-gas" required></select>
      </div>
      <div class="field full"><label>Capacidad</label>
        <div class="chip-row" id="reg-caps">
          ${caps.map((c) => `<label class="chip-choice"><input type="radio" name="capacidad_opt" value="${esc(c)}"> ${esc(c)}</label>`).join("")}
          <label class="chip-choice"><input type="radio" name="capacidad_opt" value="__manual"> Otra</label>
        </div>
        <input name="capacidad" id="reg-capacidad" placeholder="Ej: 1.5 o 3/4" autocomplete="off" style="margin-top:8px" hidden>
      </div>
      ${contexto === "cliente" ? `
      <div class="field"><label>Lote</label><input name="lote" id="reg-lote" placeholder="Obligatorio si va cargado" autocomplete="off"></div>
      <div class="field"><label>Estado</label>
        <select name="estado"><option value="cargado" selected>Cargado</option><option value="vacio">Vacío</option></select>
      </div>` : `
      <input type="hidden" name="estado" value="vacio">
      <div class="field full"><label>Propiedad</label>
        <select name="propiedad" id="reg-prop">
          <option value="empresa" selected>GN (Gasonor)</option>
          <option value="cliente">Del cliente</option>
        </select>
      </div>
      <div class="field full" id="reg-wrap-cli" hidden>
        <label>Cliente propietario</label>
        <div class="cli-suggest">
          <input id="reg-cli-busca" placeholder="Escribí para buscar…" autocomplete="off">
          <input type="hidden" name="cliente_id" id="reg-cli-id">
          <ul id="reg-cli-lista" hidden></ul>
        </div>
      </div>`}
      <div class="field full toolbar">
        <button class="btn copper" type="submit">Crear y sumar</button>
      </div>
    </form>

    <div class="field full toolbar" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
      <button class="btn ghost" type="button" id="reg-solo-lista">Enviar sin registrar</button>
    </div>`);

  const paneVinc = $("#reg-pane-vincular");
  const formCrear = $("#form-reg-scan");
  let tuboSel = null;
  let tubosHallados = [];
  let tBus;

  const tipoLeido = () => document.querySelector('input[name="tipo_leido"]:checked')?.value || "proveedor";

  const syncTipoLeido = () => {
    const tipo = tipoLeido();
    const busca = $("#reg-busca-tubo");
    const hint = $("#reg-busca-hint");
    const label = $("#reg-busca-label");
    if (tipo === "numero") {
      if (label) label.textContent = "Confirmá el número de tubo GN";
      if (hint) hint.textContent = "Escaneaste un nº de tubo. Si ya existe en la base, tocalo y vinculá. Si no, pasá a Crear nuevo.";
      if (busca && !busca.value) busca.value = leido;
      if ($("#reg-numero")) $("#reg-numero").value = leido;
      if ($("#reg-codp")) { $("#reg-codp").value = ""; $("#reg-codp").placeholder = "Código proveedor (opcional)"; }
    } else {
      if (label) label.textContent = "Número de tubo GN a vincular";
      if (hint) hint.textContent = "Escaneaste un código de proveedor. Buscá el tubo GN (ej. 7162) y vinculalo. El nº de trazabilidad se carga cuando vuelve de planta.";
      if (busca && busca.value === leido) busca.value = "";
      if ($("#reg-codp")) { $("#reg-codp").value = leido; $("#reg-codp").placeholder = "Código proveedor"; }
      if ($("#reg-numero") && $("#reg-numero").value === leido) $("#reg-numero").value = "";
    }
    if (tipo === "numero" && busca?.value) {
      clearTimeout(tBus);
      tBus = setTimeout(() => buscarTubos().catch((e) => toast(e.message, true)), 80);
    }
  };

  document.querySelectorAll('input[name="tipo_leido"]').forEach((r) => { r.onchange = syncTipoLeido; });

  $("#reg-tabs")?.querySelectorAll("[data-reg-tab]").forEach((btn) => {
    btn.onclick = () => {
      $("#reg-tabs").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      const tab = btn.dataset.regTab;
      paneVinc.hidden = tab !== "vincular";
      formCrear.hidden = tab !== "crear";
      if (tab === "crear") syncTipoLeido();
    };
  });

  const pintarGas = () => {
    const rubro = document.querySelector('input[name="rubro"]:checked')?.value || "medicinal";
    const sel = $("#reg-gas");
    if (!sel) return;
    const gases = gasesPorRubro(rubro);
    sel.innerHTML = gases.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join("");
  };
  document.querySelectorAll('input[name="rubro"]').forEach((r) => { r.onchange = pintarGas; });
  pintarGas();

  const syncCapacidad = () => {
    const opt = document.querySelector('input[name="capacidad_opt"]:checked')?.value || "";
    const inp = $("#reg-capacidad");
    if (!inp) return;
    if (opt === "__manual") {
      inp.hidden = false;
    } else if (opt) {
      inp.hidden = true;
      inp.value = opt;
    } else {
      inp.hidden = true;
      inp.value = "";
    }
  };
  document.querySelectorAll('input[name="capacidad_opt"]').forEach((r) => { r.onchange = syncCapacidad; });
  syncCapacidad();

  if ($("#reg-prop")) {
    const syncProp = () => { $("#reg-wrap-cli").hidden = $("#reg-prop").value !== "cliente"; };
    $("#reg-prop").onchange = syncProp;
    syncProp();
    let tcli;
    const buscarCli = async () => {
      const q = $("#reg-cli-busca").value.trim();
      const ul = $("#reg-cli-lista");
      if (q.length < 2) { ul.hidden = true; ul.innerHTML = ""; return; }
      const data = await api("/api/clientes?q=" + encodeURIComponent(q));
      ul.innerHTML = (data.clientes || []).slice(0, 15).map((c) => `<li data-id="${c.id}">${esc(c.nombre)}</li>`).join("") || `<li>Sin coincidencias</li>`;
      ul.hidden = false;
      ul.querySelectorAll("li[data-id]").forEach((li) => {
        li.onclick = () => {
          $("#reg-cli-id").value = li.dataset.id;
          $("#reg-cli-busca").value = li.textContent;
          ul.hidden = true;
        };
      });
    };
    $("#reg-cli-busca").oninput = () => { clearTimeout(tcli); tcli = setTimeout(() => buscarCli().catch(() => {}), 200); };
  }

  const aplicarTuboLista = (tubo, msg) => {
    const actualizado = {
      ...tubo,
      nuevo: false,
      codigo_leido: leido,
      codigo_proveedor: tubo.codigo_proveedor || (tipoLeido() === "proveedor" ? leido : (tubo.codigo_proveedor || "")),
    };
    const idx = state.scanLista.findIndex((t) => scanClave(t) === claveLista);
    if (idx >= 0) state.scanLista[idx] = actualizado;
    else state.scanLista.unshift(actualizado);
    persistScanLista();
    cerrarModal();
    pintarListaScan();
    toast(msg || "Tubo sumado a la lista");
  };

  const pintarSel = () => {
    const box = $("#reg-tubo-sel");
    const btn = $("#reg-vincular");
    const q = ($("#reg-busca-tubo")?.value || "").trim();
    if (!tuboSel) {
      box.hidden = true;
      box.innerHTML = "";
      btn.disabled = q.length < 1;
      return;
    }
    box.hidden = false;
    box.innerHTML = `<strong class="mono">${esc(tuboSel.numero)}</strong>
      <div>${esc(tuboSel.articulo_descripcion || tuboSel.grupo || "")}</div>
      <small>Estado: ${esc(ESTADOS[tuboSel.estado] || tuboSel.estado || "—")} · Cód. actual: ${esc(tuboSel.codigo_proveedor || "—")}</small>`;
    btn.disabled = false;
  };

  const buscarTubos = async () => {
    const q = ($("#reg-busca-tubo").value || "").trim();
    const ul = $("#reg-lista-tubos");
    if (q.length < 1) { ul.hidden = true; ul.innerHTML = ""; tubosHallados = []; return; }
    const qs = new URLSearchParams({ q, propiedad: "empresa" });
    if (contexto === "cliente") qs.set("estado", "cargado");
    const data = await api("/api/tubos?" + qs.toString());
    tubosHallados = (data.tubos || []).slice(0, 20);
    if (!tubosHallados.length) {
      ul.innerHTML = `<li>No hay tubos GN con ese número</li>`;
      ul.hidden = false;
      return;
    }
    const exacto = tubosHallados.find((t) => String(t.numero).toUpperCase() === q.toUpperCase()
      || String(t.numero).replace(/^0+/, "") === q.replace(/^0+/, ""));
    if (exacto && tubosHallados.length === 1) {
      tuboSel = exacto;
      pintarSel();
    }
    ul.innerHTML = tubosHallados.map((t) => `
      <li data-id="${t.id}">
        <strong class="mono">${esc(t.numero)}</strong>
        · ${esc(t.articulo_descripcion || t.grupo || "")}
        <small style="display:block;opacity:.75">${esc(ESTADOS[t.estado] || t.estado)} · prov ${esc(t.codigo_proveedor || "—")}</small>
      </li>`).join("");
    ul.hidden = false;
    ul.querySelectorAll("li[data-id]").forEach((li) => {
      li.onclick = () => {
        tuboSel = tubosHallados.find((t) => String(t.id) === String(li.dataset.id)) || null;
        $("#reg-busca-tubo").value = tuboSel?.numero || q;
        ul.hidden = true;
        pintarSel();
      };
    });
  };
  $("#reg-busca-tubo").oninput = () => {
    tuboSel = null;
    pintarSel();
    clearTimeout(tBus);
    tBus = setTimeout(() => buscarTubos().catch((e) => toast(e.message, true)), 220);
  };
  $("#reg-busca-tubo").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#reg-vincular")?.click();
    }
  };

  const resolverTuboSel = async () => {
    if (tuboSel?.id) return tuboSel;
    const q = ($("#reg-busca-tubo").value || "").trim();
    if (!q) return null;
    if (!tubosHallados.length) {
      try { await buscarTubos(); } catch (_) {}
    }
    const exacto = tubosHallados.find((t) => String(t.numero).toUpperCase() === q.toUpperCase()
      || String(t.numero).replace(/^0+/, "") === q.replace(/^0+/, ""));
    if (exacto) {
      tuboSel = exacto;
      pintarSel();
      return tuboSel;
    }
    if (tubosHallados.length === 1) {
      tuboSel = tubosHallados[0];
      pintarSel();
      return tuboSel;
    }
    return null;
  };

  $("#reg-vincular").onclick = async () => {
    const sel = await resolverTuboSel();
    if (!sel?.id) return toast("Elegí un tubo de la lista (tocá el resultado)", true);
    try {
      if (tipoLeido() === "numero") {
        // Escaneamos el nº de tubo: ya está en la base, solo sumarlo.
        aplicarTuboLista(sel, "Tubo " + (sel.numero || "") + " sumado a la lista");
        return;
      }
      const r = await api("/api/tubos/vincular", {
        method: "POST",
        body: { tubo_id: sel.id, codigo_proveedor: leido, contexto },
      });
      aplicarTuboLista(r.tubo || r, "Vinculado al tubo " + (r.tubo?.numero || sel.numero || ""));
    } catch (err) { toast(err.message, true); }
  };

  $("#reg-solo-lista").onclick = () => {
    cerrarModal();
    toast("Queda en la lista como no registrado");
  };

  syncTipoLeido();

  formCrear.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const tipo = tipoLeido();
    let numero = String(fd.numero || "").trim();
    let codigo_proveedor = String(fd.codigo_proveedor || "").trim();
    if (tipo === "proveedor") {
      codigo_proveedor = codigo_proveedor || leido;
    } else {
      numero = numero || leido;
    }
    if (!numero) return toast("Ingresá el número de tubo GN. No se usa el código del proveedor.", true);
    if (!codigo_proveedor && tipo === "proveedor") return toast("Falta el código de proveedor", true);
    if (!codigo_proveedor) codigo_proveedor = numero;
    const grupo = String(fd.grupo || "").trim();
    const rubro = String(fd.rubro || "medicinal");
    const capacidad = String(fd.capacidad || "").trim();
    if (!grupo) return toast("Elegí el tipo de gas", true);
    if (!capacidad) return toast("Elegí o escribí la capacidad", true);
    if (fd.propiedad === "cliente" && !fd.cliente_id) return toast("Asigná el cliente propietario", true);
    const estado = String(fd.estado || estadoAlta);
    const lote = String(fd.lote || "").trim().toUpperCase();
    if (estado === "cargado" && !lote) return toast("Si va cargado, ingresá el lote", true);
    const desc = `${grupo} ${capacidad} ${rubro === "medicinal" ? "MEDICINAL" : "INDUSTRIAL"}`.trim().toUpperCase();
    try {
      const r = await api("/api/tubos", {
        method: "POST",
        body: {
          numero,
          codigo: numero,
          codigo_proveedor,
          grupo,
          capacidad,
          descripcion: desc,
          propiedad: fd.propiedad || "empresa",
          cliente_id: fd.cliente_id || null,
          estado,
          lote,
        },
      });
      aplicarTuboLista(r.tubo || r, "Tubo creado y sumado a la lista");
    } catch (err) { toast(err.message, true); }
  };
}

async function procesarCodigo(codigo, modo, proveedorId) {
  codigo = String(codigo || "").trim();
  if (!codigo) return;
  if (state.scanLista.some((t) => String(t.codigo_proveedor) === codigo || String(t.numero) === codigo)) {
    scanSafe("beep", "dup");
    scanSafe("showLast", "Ya está: " + codigo, "dup");
    toast("Ya está en la lista", true);
    return;
  }
  try {
    const r = await api("/api/planta/identificar", { method: "POST", body: { codigo, modo, proveedor_id: proveedorId } });
    if (modo === "despacho" && (r.resultado === "nuevo" || r.resultado === "no_encontrado")) {
      const clave = "n:" + codigo;
      const ok = agregarALista(
        {
          id: null,
          nuevo: true,
          numero: "",
          codigo_proveedor: codigo,
          articulo_descripcion: "No registrado en la base",
          propiedad: "empresa",
          estado: "vacio",
          codigo_leido: codigo,
        },
        codigo,
      );
      if (ok) modalRegistrarDesdeScan(codigo, clave, { contexto: "planta" });
      return;
    }
    if ((r.resultado === "ok" || r.resultado === "advertencia") && r.tubo) {
      if (modo === "despacho" && debeConfirmarDespacho(r)) {
        const sigue = await confirmarAdvertenciaDespacho(r);
        if (!sigue) {
          scanSafe("beep", "fail");
          scanSafe("showLast", codigo + " — cancelado", "fail");
          return;
        }
      }
      agregarALista(r.tubo, codigo);
      if (debeConfirmarDespacho(r)) toast("Sumado con advertencia");
      return;
    }
    if (modo === "despacho" && r.tubo && ["estado_invalido", "ya_en_planta", "esta_vacio", "en_planta", "otro_cliente", "ya_en_cliente"].includes(r.resultado)) {
      const avisos = r.avisos || [r.mensaje || ("Estado: " + (ESTADOS[r.tubo.estado] || r.tubo.estado))];
      const sigue = await confirmarAdvertenciaDespacho({ ...r, avisos, mensaje: avisos.join(" ") + " ¿Proseguir igual?" });
      if (!sigue) {
        scanSafe("beep", "fail");
        return;
      }
      agregarALista(r.tubo, codigo);
      toast("Sumado con advertencia");
      return;
    }
    scanSafe("beep", "fail");
    const msgs = {
      no_encontrado: modo === "recepcion"
        ? "No está despachado a planta. Solo se recepcionan tubos que ya se enviaron."
        : "No está en el sistema",
      ya_en_planta: "Ese tubo ya está en planta",
      estado_invalido: "El tubo no está en empresa",
      no_en_planta: "Ese tubo no figura en planta: hay que despacharlo primero",
      otro_proveedor: "Está en " + (r.tubo?.proveedor_nombre || "otra planta") + ". Entrá a recepción de esa planta.",
      ya_escaneado: "Ya está en un escaneo pendiente" + (r.remito ? " (remito " + r.remito + ")" : "") + ". Administración debe completar los lotes.",
    };
    const msg = msgs[r.resultado] || r.mensaje || "No se pudo leer";
    scanSafe("showLast", codigo + " — " + msg, "fail");
    toast(msg, true);
  } catch (err) {
    scanSafe("beep", "fail");
    scanSafe("showLast", codigo + " — " + (err.message || "Error"), "fail");
    toast(err.message, true);
  }
}

async function vistaScan(modo, proveedorId) {
  setNav("envios-planta");
  restoreScanLista({ modo, proveedor: proveedorId });
  if (state.scanModo !== modo || String(state.scanProveedor) !== String(proveedorId)) {
    state.scanLista = [];
    state.scanModo = modo;
    state.scanProveedor = proveedorId;
    clearScanPersist();
  }
  const provs = (await api("/api/proveedores")).proveedores;
  const prov = provs.find((p) => String(p.id) === String(proveedorId));
  let deuda = [];
  if (modo === "recepcion") {
    deuda = (await api("/api/planta/deuda?proveedor_id=" + proveedorId)).tubos;
  }
  const movil = esMovil();
  app().innerHTML = `
    <h1>${modo === "despacho" ? "Despacho a planta" : "Recepción de planta"}</h1>
    <p class="lead">${esc(prov ? prov.nombre : "Proveedor")} — cargá los tubos a mano o activá el escáner continuo cuando lo necesites.</p>
    ${modo === "despacho"
      ? `<p class="lead">Podés despachar <b>cualquier</b> tubo. Si no está en depósito vacíos o está asignado a un cliente, te pide confirmación.</p>`
      : ""}
    ${modo === "recepcion" ? `<p class="lead">En esta planta hay ${deuda.length} tubo(s) despachado(s) pendientes de recepción.</p>` : ""}
    ${modo === "recepcion" && deuda.length ? `
      <div class="card" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Pendientes en esta planta</h3>
        <p class="lead" style="margin:0 0 10px">Tocá <b>Sumar</b> o cargá el código. Al confirmar te pide el <b>número de lote</b>.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Nº tubo</th><th>Cód. proveedor</th><th>Artículo</th><th></th></tr></thead>
          <tbody>
            ${deuda.map((t) => `
              <tr>
                <td class="mono">${esc(t.numero)}</td>
                <td class="mono">${esc(t.codigo_proveedor || "—")}</td>
                <td>${esc(t.articulo_descripcion || t.articulo_codigo || "")}</td>
                <td><button type="button" class="btn secondary" data-add-deuda="${esc(t.codigo_proveedor || t.numero)}">Sumar</button></td>
              </tr>`).join("")}
          </tbody>
        </table></div>
      </div>` : ""}
    <div class="card scan-wrap">
      ${htmlBloqueCamara(modo === "despacho"
        ? "Tocá <b>Iniciar cámara</b>. Sirve número de tubo o código de proveedor. Si no está en la base, vas a poder registrarlo. Si se desenfoca, <b>tocá la imagen</b> para reenfocar."
        : "Tocá <b>Iniciar cámara</b>. Solo se aceptan tubos <b>ya despachados</b> a este proveedor. Si se desenfoca, <b>tocá la imagen</b> para reenfocar.")}
      <div id="scan-last" class="scan-last" hidden></div>
      <form id="manual" class="toolbar">
        <div class="field" style="flex:1"><label>Carga manual</label>
          <input name="codigo" placeholder="Número de tubo o código de proveedor" autocomplete="off" autofocus>
        </div>
        <button class="btn" type="submit">Agregar</button>
      </form>
      <div class="scan-count">En lista: <span id="scan-n">${state.scanLista.length}</span></div>
      <div id="lista-scan">${htmlListaScan()}</div>
      <div class="toolbar">
        <button class="btn copper" type="button" id="btn-seguir">${esMovil() || rolActual() === "despacho" ? "Enviar a completar en la PC" : "Siguiente: confirmar"}</button>
      </div>
    </div>`;
  pintarListaScan();
  enlazarCamaraScan((code) => procesarCodigo(code, modo, proveedorId));
  $("#manual").onsubmit = (e) => {
    e.preventDefault();
    const c = e.target.codigo.value.trim();
    e.target.codigo.value = "";
    if (c) procesarCodigo(c, modo, proveedorId);
  };
  document.querySelectorAll("[data-add-deuda]").forEach((btn) => {
    btn.onclick = () => procesarCodigo(btn.getAttribute("data-add-deuda"), modo, proveedorId);
  });
  $("#btn-seguir").onclick = async () => {
    if (!state.scanLista.length) return toast("La lista está vacía", true);
    const directo = movil || rolActual() === "despacho";
    if (!directo) {
      persistScanLista();
      scanSafe("stop");
      location.hash = `#/planta/${modo}/${proveedorId}/confirmar`;
      return;
    }
    const btn = $("#btn-seguir");
    if (btn.disabled) return;
    btn.disabled = true;
    btn.textContent = "Enviando a la PC…";
    scanSafe("stop");
    persistScanLista();
    const tubo_ids = [];
    const codigos_nuevos = [];
    for (const t of state.scanLista) {
      if (t.id && !t.nuevo) tubo_ids.push(Number(t.id));
      else {
        const c = String(t.codigo_proveedor || t.numero || t.codigo_leido || "").trim();
        if (c) codigos_nuevos.push(c);
      }
    }
    if (!tubo_ids.length && !codigos_nuevos.length) {
      btn.disabled = false;
      btn.textContent = "Enviar a completar en la PC";
      toast("No hay tubos para enviar", true);
      return;
    }
    try {
      const url = modo === "recepcion" ? "/api/planta/recepcion" : "/api/planta/despacho";
      const r = await api(url, {
        method: "POST",
        body: {
          proveedor_id: Number(proveedorId),
          tubo_ids,
          codigos_nuevos,
          borrador: true,
          remito: "",
          fecha: hoyInput(),
          hora: horaInput(),
        },
      });
      toast(`Enviado: ${r.cantidad || tubo_ids.length} tubo(s). En la PC entrá a Completar despachos y recepciones.`);
      state.scanLista = [];
      state.scanModo = null;
      state.scanProveedor = null;
      clearScanPersist();
      location.hash = "#/inicio";
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Enviar a completar en la PC";
      toast(err.message || "No se pudo enviar", true);
    }
  };
}

async function vistaConfirmarPlanta(modo, proveedorId) {
  setNav("envios-planta");
  restoreScanLista({ modo, proveedor: proveedorId });
  const provs = (await api("/api/proveedores")).proveedores;
  const prov = provs.find((p) => String(p.id) === String(proveedorId));
  if (!state.scanLista.length) {
    location.hash = `#/planta/${modo}/${proveedorId}`;
    return;
  }
  const esAdmin = rolActual() === "admin";
  const recep = modo === "recepcion";
  const movil = esMovil();
  // Celular: solo deja el escaneo listo. La PC completa remito, lotes y factura.
  const soloBorrador = movil || rolActual() === "despacho";
  const pideLotes = recep && esAdmin && !soloBorrador;
  app().innerHTML = `
    <h1>Confirmar ${recep ? "recepción" : "despacho"}</h1>
    <p class="lead">${esc(prov ? prov.nombre : "")} · ${state.scanLista.length} tubo(s)
      ${soloBorrador ? " · Se enviará a administración" : ""}</p>
    ${soloBorrador ? `<p class="scan-pc-hint">No hace falta el comprobante acá. Queda preparado para <b>Completar despachos y recepciones</b> en la PC.</p>` : ""}
    <div class="card">
      <form id="form-doc" class="grid form" novalidate>
        ${soloBorrador ? "" : `<div class="field"><label>Nº remito</label><input name="remito" required placeholder="Como en el papel"></div>`}
        <div class="field"><label>Quién despacha / recibe</label><input value="${esc(state.usuario?.nombre || "")}" disabled></div>
        <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}" ${esAdmin && !soloBorrador ? "" : "readonly"}></div>
        <div class="field"><label>Hora</label><input name="hora" type="time" value="${horaInput()}" ${esAdmin && !soloBorrador ? "" : "readonly"}></div>
        ${pideLotes ? `
          <div class="field full lote-pregunta">
            <label>¿El número de lote es el mismo para todos los cilindros?</label>
            <div class="toolbar">
              <label class="chip"><input type="radio" name="lote_igual" value="si" checked> Sí, el mismo</label>
              <label class="chip"><input type="radio" name="lote_igual" value="no"> No, son distintos</label>
            </div>
          </div>
          <div class="field" id="lote-unico-wrap">
            <label>Número de lote / trazabilidad de carga</label>
            <input name="lote" required placeholder="Ej: C012-943" autocomplete="off">
          </div>
          <div class="field"><label>Vto. (opcional, a todos)</label><input name="fecha_vto" type="date"></div>
        ` : ""}
        <div class="field full"><label>Observaciones</label><textarea name="observaciones" rows="2" placeholder="${soloBorrador ? "Opcional" : ""}"></textarea></div>
        <div class="field full" id="lotes-lista" hidden>
          <label>Lote de cada tubo</label>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Código</th><th>Artículo</th><th>Lote</th></tr></thead>
              <tbody>
                ${state.scanLista.map((t) => `
                  <tr>
                    <td class="mono">${esc(t.numero || "—")}${t.codigo_proveedor && t.codigo_proveedor !== t.numero ? ` · ${esc(t.codigo_proveedor)}` : ""}</td>
                    <td>${esc(t.articulo_descripcion || "")}</td>
                    <td><input data-lote-id="${t.id}" placeholder="Lote" autocomplete="off"></td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="field full">
          <button class="btn copper" type="submit">${soloBorrador ? "Enviar a completar en la PC" : `Guardar ${recep ? "recepción" : "despacho"}`}</button>
        </div>
      </form>
      <div id="lista-scan">${htmlListaScan()}</div>
    </div>`;
  pintarListaScan();
  const aplicarLoteIgual = () => {
    if (!pideLotes) return;
    const igual = ($("#form-doc").lote_igual.value === "si");
    $("#lote-unico-wrap").hidden = !igual;
    $("#lotes-lista").hidden = igual;
    const unico = $("#form-doc").lote;
    if (unico) unico.required = igual;
    document.querySelectorAll("[data-lote-id]").forEach((inp) => { inp.required = !igual; });
  };
  if (pideLotes) {
    document.querySelectorAll("input[name=lote_igual]").forEach((r) => { r.onchange = aplicarLoteIgual; });
    aplicarLoteIgual();
  }
  $("#form-doc").onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]");
    if (btn && btn.disabled) return;
    const textoBtn = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Enviando…";
    }
    const restaurarBtn = () => {
      if (!btn) return;
      btn.disabled = false;
      btn.textContent = textoBtn;
    };
    const fd = Object.fromEntries(new FormData(e.target).entries());
    fd.proveedor_id = Number(proveedorId);
    fd.tubo_ids = state.scanLista.filter((t) => t.id && !t.nuevo).map((t) => t.id);
    fd.codigos_nuevos = state.scanLista.filter((t) => t.nuevo || !t.id).map((t) => t.codigo_proveedor || t.numero);
    if (soloBorrador) {
      fd.borrador = true;
      fd.remito = "";
    }
    if (recep) {
      if (!fd.tubo_ids.length) { restaurarBtn(); return toast("Solo se recepcionan tubos ya despachados.", true); }
      if (!soloBorrador) {
        const igual = fd.lote_igual === "si";
        const lotes = {};
        if (igual) {
          const lote = String(fd.lote || "").trim();
          if (!lote) { restaurarBtn(); return toast("Ingresá el número de lote.", true); }
          fd.tubo_ids.forEach((id) => { lotes[id] = lote.toUpperCase(); });
          fd.lote = lote.toUpperCase();
        } else {
          let falta = false;
          document.querySelectorAll("[data-lote-id]").forEach((inp) => {
            const v = inp.value.trim();
            if (!v) falta = true;
            lotes[inp.dataset.loteId] = v.toUpperCase();
          });
          if (falta) { restaurarBtn(); return toast("Completá el lote de cada tubo.", true); }
          fd.lote = "";
        }
        fd.lotes = lotes;
        fd.borrador = false;
      }
    }
    try {
      const url = recep ? "/api/planta/recepcion" : "/api/planta/despacho";
      const r = await api(url, { method: "POST", body: fd });
      if (r.borrador || r.estado === "borrador") {
        toast(`Escaneo guardado: ${r.cantidad} tubo(s). Quedó para completar en la PC.`);
      } else {
        toast(`Guardado: ${r.cantidad} tubo(s)`);
      }
      state.scanLista = [];
      state.scanModo = null;
      state.scanProveedor = null;
      clearScanPersist();
      location.hash = "#/inicio";
    } catch (err) {
      restaurarBtn();
      toast(err.message, true);
    }
  };
}

async function vistaCompletarRecepciones() {
  setNav("planta");
  if (rolActual() !== "admin") {
    toast("Solo administración completa las recepciones", true);
    location.hash = "#/inicio";
    return;
  }
  const tab = (parseHash().params.get("tab") || "pendientes");
  const [pend, hist] = await Promise.all([
    api("/api/planta/documentos?estado=borrador"),
    api("/api/planta/documentos?estado=cerrado"),
  ]);
  const pendientes = pend.documentos || [];
  const historial = hist.documentos || [];
  const filas = (docs, modo) => docs.length
    ? docs.map((d) => `
      <tr>
        <td class="mono">${fmtFecha(d.fecha)} ${esc(d.hora || "")}</td>
        <td>${d.tipo === "despacho" ? "Despacho" : "Recepción"}</td>
        <td class="mono">${esc(d.remito || "—")}</td>
        <td>${esc(d.proveedor_nombre || "")}</td>
        <td>${esc(d.usuario_nombre || "—")}</td>
        <td class="mono">${d.cantidad || 0}</td>
        <td class="mono">${modo === "hist" ? (fmtFecha(d.cerrado_en) || "—") : "—"}</td>
        <td>
          <a class="btn ${modo === "hist" ? "secondary" : "copper"} btn-accion"
             href="#/planta/completar/${d.id}">${modo === "hist" ? "Editar" : "Completar"}</a>
          ${modo === "hist" ? "" : `<button type="button" class="btn danger" data-del-doc="${d.id}">Eliminar</button>`}
        </td>
      </tr>`).join("")
    : `<tr><td colspan="8" class="empty">${modo === "hist" ? "Todavía no hay documentos completados." : "No hay escaneos pendientes."}</td></tr>`;
  app().innerHTML = `
    <h1>Completar despachos y recepciones</h1>
    <p class="lead">Despacho: el número de comprobante que deja el proveedor queda cargado en Compras. Recepción: lote, trazabilidad y la factura con importe, que entra en la cuenta corriente.</p>
    <p><a class="btn secondary" href="#/compras">Compras a proveedores</a></p>
    <div class="tabs">
      <button type="button" data-tab="pendientes" class="${tab === "pendientes" ? "active" : ""}">Pendientes (${pendientes.length})</button>
      <button type="button" data-tab="historial" class="${tab === "historial" ? "active" : ""}">Historial (${historial.length})</button>
    </div>
    <div class="card table-wrap" ${tab === "pendientes" ? "" : "hidden"}>
      <table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th>Planta</th><th>Escaneó</th><th>Tubos</th><th>Cerrada</th><th></th></tr></thead>
        <tbody>${filas(pendientes, "pend")}</tbody>
      </table>
    </div>
    <div class="card table-wrap" ${tab === "historial" ? "" : "hidden"}>
      <table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th>Planta</th><th>Escaneó</th><th>Tubos</th><th>Cerrada</th><th></th></tr></thead>
        <tbody>${filas(historial, "hist")}</tbody>
      </table>
    </div>
    <p class="lead">El escaneo se hace desde el celular. Acá solo se completa.</p>`;
  app().querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { location.hash = "#/planta/completar?tab=" + b.dataset.tab; };
  });
  app().querySelectorAll("[data-del-doc]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("¿Eliminar este comprobante pendiente? Los tubos no se mueven.")) return;
      try {
        await api("/api/planta/documentos/" + b.dataset.delDoc, { method: "DELETE" });
        toast("Comprobante eliminado");
        vistaCompletarRecepciones();
      } catch (err) { toast(err.message, true); }
    };
  });
}

function htmlFacturaRecepcion() {
  return `
    <div class="field full" style="margin-top:8px"><h3 style="margin:0">Factura del proveedor</h3>
      <p class="lead" style="margin:4px 0 0">Entra a la cuenta corriente del proveedor. Solo si la pagaron en el momento, marcalo abajo.</p>
    </div>
    <div class="field"><label>Nº de factura</label><input name="compra_numero" required placeholder="Ej: 0001-00001234" autocomplete="off"></div>
    <div class="field"><label>Importe</label><input name="compra_importe" required inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
    <div class="field"><label>Fecha de la factura</label><input name="compra_fecha" type="date" value="${hoyInput()}"></div>
    <div class="field full"><label>Archivo (opcional, máx. 700 KB)</label><input id="compra-archivo" type="file" accept="image/*,application/pdf"></div>
    <div class="field full">
      <label>Condición</label>
      <div class="toolbar">
        <label class="chip"><input type="radio" name="condicion_pago" value="cuenta" checked> Cuenta corriente</label>
        <label class="chip"><input type="radio" name="condicion_pago" value="contado"> Pagado en el momento</label>
      </div>
    </div>
    <div class="field" id="wrap-pago-ya" hidden>
      <label>Cómo se pagó</label>
      <select name="medio_pago">
        <option value="efectivo">Efectivo</option>
        <option value="transferencia">Transferencia</option>
      </select>
    </div>`;
}

function leerArchivoCompra(input) {
  const f = input && input.files && input.files[0];
  if (!f) return Promise.resolve(null);
  if (f.size > 700000) return Promise.reject(new Error("El comprobante no puede pesar más de 700 KB"));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const dataUrl = String(r.result || "");
      const i = dataUrl.indexOf(",");
      resolve({
        archivo_nombre: f.name,
        archivo_mime: f.type || "application/octet-stream",
        archivo_b64: i >= 0 ? dataUrl.slice(i + 1) : dataUrl,
      });
    };
    r.onerror = () => reject(new Error("No se pudo leer el archivo"));
    r.readAsDataURL(f);
  });
}

function compraDesdeForm(fd, archivo) {
  const numero = String(fd.compra_numero || "").trim();
  if (!numero && !(archivo && archivo.archivo_b64)) return null;
  return {
    tipo_comprobante: fd.compra_tipo || "factura",
    numero,
    fecha: fd.compra_fecha || "",
    importe: fd.compra_importe || "",
    observaciones: fd.compra_obs || "",
    ...(archivo || {}),
  };
}

async function vistaCerrarDespacho(docId, d, items) {
  const editando = d.estado === "cerrado";
  app().innerHTML = `
    <h1>${editando ? "Despacho cerrado" : "Completar despacho"} #${d.id}</h1>
    <p class="lead">${esc(d.proveedor_nombre || "")} · Escaneó ${esc(d.usuario_nombre || "")} el ${fmtFecha(d.fecha)} · ${items.length} tubo(s). El número del comprobante queda en Compras. El importe de la factura se carga ahí, no acá.</p>
    <div class="card">
      <form id="form-cerrar-desp" class="grid form">
        <div class="field"><label>Nº de comprobante del proveedor</label><input name="remito" required value="${esc(d.remito || "")}" placeholder="El que deja la planta" ${editando ? "readonly" : ""}></div>
        <div class="field full">
          <div class="table-wrap"><table>
            <thead><tr><th>Nº tubo</th><th>Cód. proveedor</th><th>Artículo</th><th>Capacidad</th>${editando ? "" : "<th></th>"}</tr></thead>
            <tbody>
              ${items.map((t) => `<tr data-tubo="${t.id}">
                <td>${editando ? `<span class="mono"><a href="#/tubo/${t.id}">${esc(t.numero || "—")}</a></span>` : `<input class="fila-numero" value="${esc(t.numero || "")}" autocomplete="off">`}</td>
                <td>${editando ? `<span class="mono">${esc(t.codigo_proveedor || t.codigo_leido || "—")}</span>` : `<input class="fila-codp" value="${esc(t.codigo_proveedor || t.codigo_leido || "")}" autocomplete="off">`}</td>
                <td>${t.articulo_codigo ? `<a href="#/tubo/${t.id}">${esc(t.articulo_codigo)}</a>` : "—"} ${esc(t.articulo_descripcion || "")}</td>
                <td class="mono">${esc(t.capacidad || "—")}</td>
                ${editando ? "" : `<td class="toolbar">
                  <button type="button" class="btn secondary" data-guardar-fila="${t.id}">Guardar</button>
                  <button type="button" class="btn danger" data-quitar-fila="${t.id}">Quitar</button>
                </td>`}
              </tr>`).join("")}
            </tbody>
          </table></div>
        </div>
        ${editando ? "" : `
        <div class="field full">
          <label>Agregar un tubo que no se escaneó</label>
          <div class="toolbar">
            <input id="agregar-tubo" placeholder="Número de tubo o código de proveedor" autocomplete="off">
            <button type="button" class="btn" id="btn-agregar-tubo">Agregar</button>
          </div>
          <ul id="agregar-tubo-lista" hidden></ul>
        </div>`}
        <div class="field full toolbar">
          ${editando ? "" : `<button class="btn copper" type="submit">Cerrar despacho (${items.length})</button>`}
          ${editando ? "" : `<button type="button" class="btn danger" id="btn-borrar-doc">Eliminar comprobante</button>`}
          <a class="btn ghost" href="#/planta/completar${editando ? "?tab=historial" : ""}">Volver</a>
        </div>
      </form>
    </div>`;
  if (!editando) {
    const recargar = () => vistaCerrarRecepcion(docId);
    app().querySelectorAll("[data-guardar-fila]").forEach((b) => {
      b.onclick = async () => {
        const tr = b.closest("tr");
        const numero = tr.querySelector(".fila-numero")?.value.trim() || "";
        const codigo_proveedor = tr.querySelector(".fila-codp")?.value.trim() || "";
        if (!numero) return toast("El número de tubo es obligatorio", true);
        try {
          await api("/api/planta/documentos/" + docId + "/items/" + b.dataset.guardarFila, {
            method: "PUT",
            body: { numero, codigo_proveedor },
          });
          toast("Fila actualizada");
          recargar();
        } catch (err) { toast(err.message, true); }
      };
    });
    app().querySelectorAll("[data-quitar-fila]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("¿Quitar este tubo del comprobante?")) return;
        try {
          await api("/api/planta/documentos/" + docId + "/items/" + b.dataset.quitarFila, { method: "DELETE" });
          toast("Tubo quitado");
          recargar();
        } catch (err) { toast(err.message, true); }
      };
    });
    const buscarAgregar = async () => {
      const q = ($("#agregar-tubo")?.value || "").trim();
      const ul = $("#agregar-tubo-lista");
      if (!q) return toast("Escribí un número o un código de proveedor", true);
      try {
        const data = await api("/api/tubos?q=" + encodeURIComponent(q));
        const tubos = (data.tubos || []).slice(0, 12);
        if (!tubos.length) return toast("No hay un tubo con ese código", true);
        const exacto = tubos.find((t) => String(t.numero).toUpperCase() === q.toUpperCase() || String(t.codigo_proveedor || "").toUpperCase() === q.toUpperCase());
        const elegido = exacto || (tubos.length === 1 ? tubos[0] : null);
        if (elegido) {
          await api("/api/planta/documentos/" + docId + "/items", { method: "POST", body: { tubo_id: elegido.id } });
          toast("Tubo agregado");
          recargar();
          return;
        }
        ul.hidden = false;
        ul.innerHTML = tubos.map((t) => `<li data-id="${t.id}"><strong class="mono">${esc(t.numero)}</strong> · prov ${esc(t.codigo_proveedor || "—")} · ${esc(t.articulo_descripcion || "")}</li>`).join("");
        ul.querySelectorAll("li[data-id]").forEach((li) => {
          li.onclick = async () => {
            try {
              await api("/api/planta/documentos/" + docId + "/items", { method: "POST", body: { tubo_id: Number(li.dataset.id) } });
              toast("Tubo agregado");
              recargar();
            } catch (err) { toast(err.message, true); }
          };
        });
      } catch (err) { toast(err.message, true); }
    };
    $("#btn-agregar-tubo").onclick = buscarAgregar;
    $("#btn-borrar-doc").onclick = async () => {
      if (!confirm("¿Eliminar este comprobante? Los tubos escaneados no se mueven.")) return;
      try {
        await api("/api/planta/documentos/" + docId, { method: "DELETE" });
        toast("Comprobante eliminado");
        location.hash = "#/planta/completar";
      } catch (err) { toast(err.message, true); }
    };
  }
  if (editando) return;
  $("#form-cerrar-desp").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const remito = String(fd.remito || "").trim();
    if (!remito) return toast("Ingresá el número de comprobante del proveedor", true);
    try {
      await api("/api/planta/documentos/" + docId + "/cerrar", {
        method: "POST",
        body: { remito },
      });
      toast("Despacho cerrado. El comprobante quedó en Compras.");
      location.hash = "#/planta/completar";
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaCerrarRecepcion(docId) {
  setNav("planta");
  if (rolActual() !== "admin") {
    location.hash = "#/inicio";
    return;
  }
  const data = await api("/api/planta/documentos/" + docId);
  const d = data.documento;
  const items = data.items || [];
  if (!d) {
    toast("Documento no encontrado", true);
    location.hash = "#/planta/completar";
    return;
  }
  if (d.tipo === "despacho") return vistaCerrarDespacho(docId, d, items);
  const editando = d.estado === "cerrado";
  if (d.estado !== "borrador" && !editando) {
    toast("Ese documento no se puede abrir", true);
    location.hash = "#/planta/completar";
    return;
  }
  const lotesPrev = items.map((t) => String(t.lote_doc || t.lote || "").trim().toUpperCase());
  const lotesOk = lotesPrev.filter(Boolean);
  const mismoLote = lotesOk.length > 0 && lotesOk.every((l) => l === lotesOk[0]);
  const loteComunInit = mismoLote ? lotesOk[0] : "";
  const loteIgualInit = editando ? mismoLote || lotesOk.length === 0 : true;
  const vtos = items.map((t) => String(t.fecha_vto || "").trim()).filter(Boolean);
  const vtoComun = vtos.length && vtos.every((v) => v === vtos[0]) ? vtos[0] : "";

  app().innerHTML = `
    <h1>${editando ? "Editar recepción" : "Completar recepción"} #${d.id}</h1>
    <p class="lead">${esc(d.proveedor_nombre || "")} · Escaneó ${esc(d.usuario_nombre || "")} el ${fmtFecha(d.fecha)}
      ${editando ? ` · <span class="badge empresa">Cerrada ${fmtFecha(d.cerrado_en)}</span>` : " · La factura entra en la cuenta corriente del proveedor."}</p>
    <div class="card">
      <form id="form-cerrar" class="grid form">
        ${editando ? `<div class="field"><label>Nº de factura</label><input name="remito" required value="${esc(d.remito || "")}"></div>` : ""}
        <div class="field"><label>Vto. hidráulica (opcional)</label><input name="fecha_vto" type="date" value="${esc(vtoComun)}"></div>
        <div class="field full lote-pregunta">
          <label>¿El lote de carga es el mismo para todos?</label>
          <div class="chip-row">
            <label class="chip chip-choice"><input type="radio" name="lote_igual" value="si" ${loteIgualInit ? "checked" : ""}> Sí, el mismo lote</label>
            <label class="chip chip-choice"><input type="radio" name="lote_igual" value="no" ${loteIgualInit ? "" : "checked"}> No, uno por tubo</label>
          </div>
        </div>
        <div class="field" id="lote-unico-wrap">
          <label>Lote de carga (aplica a todos)</label>
          <input name="lote" id="lote-comun-cerrar" required placeholder="Ej: C012-943" autocomplete="off" value="${esc(loteComunInit)}">
          <small class="hint">Es el lote del gas / carga, no el número de tubo.</small>
        </div>
        <div class="field full">
          <label>Tubos de esta recepción</label>
          <div class="table-wrap" id="wrap-lineas-cerrar">
            <table class="tabla-cerrar-recep">
              <thead>
                <tr>
                  <th>Cód. proveedor</th>
                  <th>Fecha envío a planta</th>
                  <th>Nº trazabilidad</th>
                  <th>Lote de carga</th>
                </tr>
              </thead>
              <tbody>
                ${items.map((t) => `
                  <tr>
                    <td class="mono">${esc(t.codigo_proveedor_mostrar || t.codigo_proveedor || t.codigo_leido || "—")}</td>
                    <td class="mono">${fmtFecha(t.fecha_envio_planta) || "—"}</td>
                    <td>
                      <input class="inp-traza" data-num-id="${t.id}" required
                        value="${editando ? esc(t.numero || "") : ""}"
                        placeholder="Completar a mano" autocomplete="off"
                        title="Número de trazabilidad (obligatorio)">
                    </td>
                    <td class="celda-lote">
                      <input class="inp-lote" data-lote-id="${t.id}" placeholder="Lote" autocomplete="off"
                        value="${esc(t.lote_doc || t.lote || "")}" title="Lote de carga / gas">
                    </td>
                  </tr>`).join("")}
              </tbody>
            </table>
          </div>
          <p class="hint" id="hint-lineas"></p>
        </div>
        ${editando ? "" : htmlFacturaRecepcion()}
        <div class="field full toolbar actions-iguales">
          <button class="btn copper btn-accion" type="submit">${editando ? `Guardar cambios (${items.length})` : `Cerrar recepción (${items.length})`}</button>
          <a class="btn ghost btn-accion" href="#/planta/completar${editando ? "?tab=historial" : ""}">Volver</a>
        </div>
      </form>
    </div>`;

  const aplicar = () => {
    const igual = (document.querySelector('input[name="lote_igual"]:checked')?.value === "si");
    const wrapUnico = $("#lote-unico-wrap");
    const wrapLineas = $("#wrap-lineas-cerrar");
    const unico = $("#lote-comun-cerrar");
    wrapUnico.hidden = !igual;
    wrapLineas.classList.toggle("lotes-bloqueados", igual);
    if (unico) {
      unico.required = igual;
      unico.disabled = !igual;
    }
    document.querySelectorAll(".inp-lote").forEach((inp) => {
      inp.disabled = igual;
      inp.required = !igual;
    });
    // Nº trazabilidad: siempre editable y obligatorio
    document.querySelectorAll(".inp-traza").forEach((inp) => {
      inp.disabled = false;
      inp.readOnly = false;
      inp.required = true;
    });
    const hint = $("#hint-lineas");
    if (hint) {
      hint.innerHTML = igual
        ? "El <b>nº de trazabilidad</b> se completa a mano en cada línea (obligatorio). El <b>lote</b> es único y se aplica a todos desde arriba."
        : "Completá a mano el <b>nº de trazabilidad</b> y el <b>lote de carga</b> en cada fila (ambos obligatorios).";
    }
  };
  document.querySelectorAll('input[name="lote_igual"]').forEach((r) => { r.onchange = aplicar; });
  aplicar();
  document.querySelectorAll('input[name="condicion_pago"]').forEach((r) => {
    r.onchange = () => {
      const wrap = $("#wrap-pago-ya");
      if (wrap) wrap.hidden = r.value !== "contado" || !r.checked;
    };
  });

  $("#form-cerrar").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const lotes = {};
    const numeros = {};
    const igual = fd.lote_igual === "si";
    if (igual) {
      const lote = String(fd.lote || "").trim().toUpperCase();
      if (!lote) return toast("Ingresá el lote de carga", true);
      items.forEach((t) => { lotes[t.id] = lote; });
    } else {
      let falta = false;
      document.querySelectorAll("[data-lote-id]").forEach((inp) => {
        const v = inp.value.trim().toUpperCase();
        if (!v) falta = true;
        lotes[inp.dataset.loteId] = v;
      });
      if (falta) return toast("Completá el lote de carga de cada tubo", true);
    }
    let faltaNum = false;
    document.querySelectorAll("[data-num-id]").forEach((inp) => {
      const v = inp.value.trim();
      if (!v) faltaNum = true;
      else numeros[inp.dataset.numId] = v;
    });
    if (faltaNum) return toast("El número de trazabilidad es obligatorio en cada tubo", true);
    const factura = String(fd.compra_numero || d.remito || "").trim();
    if (!editando && !factura) return toast("Ingresá el número de factura del proveedor", true);
    if (!editando && !String(fd.compra_importe || "").trim()) return toast("Ingresá el importe de la factura", true);
    const url = editando
      ? "/api/planta/documentos/" + docId + "/editar"
      : "/api/planta/documentos/" + docId + "/cerrar";
    try {
      const archivo = editando ? null : await leerArchivoCompra($("#compra-archivo"));
      const contado = fd.condicion_pago === "contado";
      const body = {
        lotes,
        numeros,
        lote: igual ? (fd.lote || "") : "",
        fecha_vto: fd.fecha_vto || "",
        remito: editando ? String(fd.remito || d.remito || "").trim() : factura,
      };
      if (!editando) {
        body.compra = {
          tipo_comprobante: "factura",
          numero: factura,
          fecha: fd.compra_fecha || "",
          importe: fd.compra_importe || "",
          ...(archivo || {}),
        };
        body.pago_contado = contado;
        body.medio_pago = fd.medio_pago || "efectivo";
      }
      const r = await api(url, { method: "POST", body });
      toast(editando
        ? `Recepción actualizada: ${r.cantidad} tubo(s)`
        : contado
          ? `Recepción cerrada. La factura quedó pagada en el momento`
          : `Recepción cerrada. La factura quedó en cuenta corriente`);
      location.hash = editando ? "#/planta/completar?tab=historial" : "#/planta/completar";
    } catch (err) { toast(err.message, true); }
  };
}

async function elegirClienteOp(modo) {
  setNav("envios-cliente");
  const recep = modo === "recepcion";
  app().innerHTML = `
    <h1>${recep ? "Recepción de cliente" : "Despacho a cliente"}</h1>
    <p class="lead">${recep
      ? "Solo aparecen clientes que tienen tubos en su poder. Tocá uno para cargar / escanear."
      : "Buscá por nombre, CUIT o dirección y tocá el cliente."}</p>
    <div class="card">
      <div class="toolbar cliente-busca-bar">
        <div class="field"><label>Nombre</label>
          <input id="opcli-nombre" placeholder="Escribí el nombre…" autocomplete="off">
        </div>
        <div class="field"><label>CUIT</label>
          <input id="opcli-cuit" placeholder="20-…" autocomplete="off">
        </div>
        <div class="field field-dir"><label>Dirección</label>
          <input id="opcli-dir" placeholder="Calle, barrio…" autocomplete="off">
        </div>
      </div>
      <div id="cli-op-res" class="cli-pick-list" style="margin-top:12px"></div>
    </div>
    <p><a href="#/envios/cliente">← Volver</a></p>`;
  const ir = (id) => {
    location.hash = `#/cliente/${modo}/${id}`;
  };
  const pintarCards = (rows) => {
    const box = $("#cli-op-res");
    if (!box) return;
    if (!rows.length) {
      box.innerHTML = `<p class="empty">${recep
        ? "No hay clientes con tubos en su poder" + (($("#opcli-nombre")?.value || $("#opcli-cuit")?.value || $("#opcli-dir")?.value) ? " para esa búsqueda." : ".")
        : "Sin coincidencias. Seguí escribiendo o probá por dirección."}</p>`;
      return;
    }
    box.innerHTML = rows.map((c) => {
      const n = Number(c.tubos || 0);
      return `
        <button type="button" class="cli-pick" data-cid="${c.id}">
          <span class="cli-pick-main">
            <strong>${esc(c.nombre)}</strong>
            <small>${esc(c.cuit || "Sin CUIT")}${recep ? ` · ${n} tubo${n === 1 ? "" : "s"}` : ""}</small>
            <span class="cli-dir">${esc(c.direccion || "Sin dirección")}</span>
          </span>
          <span class="cli-pick-go">${recep ? "Recibir →" : "Despachar →"}</span>
        </button>`;
    }).join("");
    box.querySelectorAll("[data-cid]").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        ir(btn.dataset.cid);
      };
    });
  };
  let t;
  const refrescar = async () => {
    const nombre = ($("#opcli-nombre").value || "").trim();
    const cuit = ($("#opcli-cuit").value || "").trim();
    const direccion = ($("#opcli-dir").value || "").trim();
    const qs = new URLSearchParams();
    if (nombre) qs.set("q", nombre);
    if (cuit) qs.set("cuit", cuit);
    if (direccion) qs.set("direccion", direccion);
    if (recep) qs.set("en_cliente", "1");
    const data = await api("/api/clientes" + (qs.toString() ? "?" + qs.toString() : ""));
    pintarCards((data.clientes || []).slice(0, 40));
  };
  ["opcli-nombre", "opcli-cuit", "opcli-dir"].forEach((id) => {
    const el = $("#" + id);
    if (!el) return;
    el.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => refrescar().catch((e) => toast(e.message, true)), 200);
    });
  });
  await refrescar().catch((e) => toast(e.message, true));
}

async function procesarCodigoCliente(codigo, modo, clienteId) {
  codigo = String(codigo || "").trim();
  if (!codigo) return;
  if (state.scanLista.some((t) => String(t.codigo_proveedor) === codigo || String(t.numero) === codigo)) {
    scanSafe("beep", "dup");
    scanSafe("showLast", "Ya está: " + codigo, "dup");
    toast("Ya está en la lista", true);
    return;
  }
  try {
    const r = await api("/api/cliente/identificar", {
      method: "POST",
      body: { codigo, modo, cliente_id: Number(clienteId) },
    });
    if ((r.resultado === "ok" || r.resultado === "advertencia") && r.tubo) {
      if (modo === "despacho" && debeConfirmarDespacho(r)) {
        const sigue = await confirmarAdvertenciaDespacho(r);
        if (!sigue) {
          scanSafe("beep", "fail");
          scanSafe("showLast", codigo + " — cancelado", "fail");
          return;
        }
      }
      agregarALista(r.tubo, codigo);
      if (debeConfirmarDespacho(r)) toast("Sumado con advertencia");
      return;
    }
    if (modo === "despacho" && r.tubo && ["estado_invalido", "ya_en_cliente", "otro_cliente", "esta_vacio", "en_planta"].includes(r.resultado)) {
      const avisos = r.avisos || [r.mensaje || ("Estado: " + (ESTADOS[r.tubo.estado] || r.tubo.estado))];
      const sigue = await confirmarAdvertenciaDespacho({ ...r, avisos, mensaje: avisos.join(" ") + " ¿Proseguir igual?" });
      if (!sigue) {
        scanSafe("beep", "fail");
        return;
      }
      agregarALista(r.tubo, codigo);
      toast("Sumado con advertencia");
      return;
    }
    if (modo === "despacho" && (r.resultado === "no_encontrado" || r.resultado === "nuevo")) {
      const clave = "n:" + codigo;
      const ok = agregarALista(
        {
          id: null,
          nuevo: true,
          numero: "",
          codigo_proveedor: codigo,
          articulo_descripcion: "No registrado en la base",
          propiedad: "empresa",
          estado: "cargado",
          codigo_leido: codigo,
        },
        codigo,
      );
      if (ok) modalRegistrarDesdeScan(codigo, clave, { contexto: "cliente" });
      return;
    }
    scanSafe("beep", "fail");
    const msgs = {
      no_encontrado: "No está en el sistema",
      ya_en_cliente: r.mensaje || ("Ese tubo ya está en " + (r.tubo?.cliente_nombre || "un cliente")),
      otro_cliente: r.mensaje || ("Está asignado a " + (r.tubo?.cliente_nombre || "otro cliente")),
      esta_vacio: r.mensaje || "Ese tubo está vacío: hay que cargarlo antes",
      en_planta: r.mensaje || "Ese tubo está en planta: no se puede despachar a cliente",
      estado_invalido: r.mensaje || (modo === "despacho"
        ? "Solo se despachan tubos cargados en empresa (estado: " + (ESTADOS[r.tubo?.estado] || r.tubo?.estado || "?") + ")"
        : "Estado inválido"),
      no_en_cliente: "Ese tubo no figura en cliente",
    };
    const msg = msgs[r.resultado] || r.mensaje || "No se pudo leer";
    scanSafe("showLast", codigo + " — " + msg, "fail");
    toast(msg, true);
  } catch (err) {
    scanSafe("beep", "fail");
    scanSafe("showLast", codigo + " — " + (err.message || "Error"), "fail");
    toast(err.message, true);
  }
}

async function vistaScanCliente(modo, clienteId) {
  setNav("envios-cliente");
  const modoKey = "cli-" + modo;
  restoreScanLista({ modo: modoKey, cliente: clienteId });
  if (state.scanModo !== modoKey || String(state.scanCliente) !== String(clienteId)) {
    state.scanLista = [];
    state.scanModo = modoKey;
    state.scanCliente = clienteId;
    clearScanPersist();
  }
  let cli = null;
  try {
    const cliData = await api("/api/clientes/" + clienteId);
    cli = cliData?.cliente || null;
  } catch (err) {
    toast(err.message || "Cliente no encontrado", true);
    location.hash = `#/cliente/${modo}`;
    return;
  }
  if (!cli) {
    toast("Cliente no encontrado", true);
    location.hash = `#/cliente/${modo}`;
    return;
  }
  let deuda = [];
  if (modo === "recepcion") {
    try {
      deuda = (await api("/api/cliente/deuda?cliente_id=" + clienteId)).tubos || [];
    } catch (err) {
      toast(err.message || "No se pudo cargar la deuda del cliente", true);
      deuda = [];
    }
  }
  const recep = modo === "recepcion";
  app().innerHTML = `
    <h1>${recep ? "Recepción de cliente" : "Despacho a cliente"}</h1>
    <p class="lead">${esc(cli.nombre)} — cargá los tubos a mano o activá el escáner continuo cuando lo necesites.</p>
    ${recep
      ? `<p class="lead">Este cliente tiene <strong>${deuda.length}</strong> tubo(s) en su poder. Solo se aceptan esos.</p>`
      : `<p class="lead">Podés despachar <b>cualquier</b> tubo. Si no está cargado o está en otro cliente, te pide confirmación.</p>`}
    ${recep && deuda.length ? `
      <div class="card" style="margin-bottom:12px">
        <h3 style="margin:0 0 8px">Tubos en su poder</h3>
        <p class="lead" style="margin:0 0 10px">Tocá <b>Sumar</b> o escaneá / cargá el código.</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Nº tubo</th><th>Cód.</th><th>Artículo</th><th></th></tr></thead>
          <tbody>
            ${deuda.map((t) => `
              <tr>
                <td class="mono">${esc(t.numero)}</td>
                <td class="mono">${esc(t.codigo_proveedor || "—")}</td>
                <td>${esc(t.articulo_descripcion || t.articulo_codigo || "")}</td>
                <td><button type="button" class="btn secondary" data-add-deuda="${esc(t.codigo_proveedor || t.numero)}">Sumar</button></td>
              </tr>`).join("")}
          </tbody>
        </table></div>
      </div>` : ""}
    <div class="card scan-wrap">
      ${htmlBloqueCamara("Tocá <b>Activar escáner continuo</b> si querés leer con la cámara. Si se desenfoca, tocá la imagen para reenfocar.")}
      <div id="scan-last" class="scan-last" hidden></div>
      <form id="manual" class="toolbar">
        <div class="field" style="flex:1"><label>Carga manual</label>
          <input name="codigo" placeholder="Número de tubo o código de proveedor" autocomplete="off" autofocus>
        </div>
        <button class="btn" type="submit">Agregar</button>
      </form>
      <div class="scan-count">En lista: <span id="scan-n">${state.scanLista.length}</span></div>
      <div id="lista-scan">${htmlListaScan()}</div>
      <div class="toolbar">
        <button class="btn copper" type="button" id="btn-seguir">Siguiente: confirmar</button>
        <a class="btn ghost" href="#/cliente/${modo}">Cambiar cliente</a>
      </div>
    </div>`;
  pintarListaScan();
  enlazarCamaraScan((code) => procesarCodigoCliente(code, modo, clienteId));
  $("#manual").onsubmit = (e) => {
    e.preventDefault();
    const c = e.target.codigo.value.trim();
    e.target.codigo.value = "";
    if (c) procesarCodigoCliente(c, modo, clienteId);
  };
  document.querySelectorAll("[data-add-deuda]").forEach((btn) => {
    btn.onclick = () => procesarCodigoCliente(btn.getAttribute("data-add-deuda"), modo, clienteId);
  });
  $("#btn-seguir").onclick = async () => {
    if (!state.scanLista.length) return toast("La lista está vacía", true);
    persistScanLista();
    if (esMovil()) {
      try { await scanSafe("stop"); } catch (_) {}
    }
    location.hash = `#/cliente/${modo}/${clienteId}/confirmar`;
  };
}

async function vistaConfirmarCliente(modo, clienteId) {
  setNav("envios-cliente");
  const recep = modo === "recepcion";
  restoreScanLista({ modo: "cli-" + modo, cliente: clienteId });
  if (!state.scanLista.length) {
    location.hash = `#/cliente/${modo}/${clienteId}`;
    return;
  }
  const cliData = await api("/api/clientes/" + clienteId).catch(() => null);
  const cli = cliData?.cliente;
  app().innerHTML = `
    <h1>Confirmar ${recep ? "recepción" : "despacho"}</h1>
    <p class="lead">${esc(cli?.nombre || "")} · ${state.scanLista.length} tubo(s)</p>
    <div class="card">
      <form id="form-cli-doc" class="grid form">
        <div class="field"><label>Nº remito / nota</label><input name="remito" placeholder="Opcional"></div>
        <div class="field"><label>Quién opera</label><input value="${esc(state.usuario?.nombre || "")}" disabled></div>
        <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}"></div>
        <div class="field full"><label>Observaciones</label><textarea name="observaciones" rows="2"></textarea></div>
        <div class="field full"><button class="btn copper" type="submit">Guardar ${recep ? "recepción" : "despacho"}</button></div>
      </form>
      <div id="lista-scan">${htmlListaScan()}</div>
    </div>`;
  pintarListaScan();
  $("#form-cli-doc").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const tubo_ids = state.scanLista.filter((t) => t.id).map((t) => t.id);
    if (!tubo_ids.length) return toast("No hay tubos válidos en la lista", true);
    const obs = [fd.remito ? "Remito " + fd.remito : "", fd.observaciones || ""].filter(Boolean).join(" · ");
    try {
      const url = recep ? "/api/operaciones/recibir-cliente" : "/api/operaciones/enviar-cliente";
      const body = { tubo_ids, fecha: fd.fecha, observaciones: obs };
      if (!recep) body.cliente_id = Number(clienteId);
      const r = await api(url, { method: "POST", body });
      toast(`Guardado: ${r.cantidad} tubo(s)`);
      state.scanLista = [];
      state.scanModo = null;
      state.scanCliente = null;
      clearScanPersist();
      location.hash = "#/inicio";
    } catch (err) { toast(err.message, true); }
  };
}

const TAREA_REP = {
  dejar: "Dejar",
  retirar: "Retirar",
  cargar: "Cargar",
  tarea: "Tarea",
  recarga_propios: "Recarga envases propios",
  recambio_gn: "Recambio GN",
  retiro_equipo: "Retiro de equipo",
  entrega_equipo: "Entrega de equipo",
};

function labelTareaRep(tipo) {
  return TAREA_REP[tipo] || tipo || "Tarea";
}

function avanceReparto(r) {
  const hechas = Number(r.paradas_hechas || 0);
  const total = Number(r.paradas_total || 0);
  if (!total) return { ok: true, texto: "Sin paradas", clase: "", faltan: 0 };
  if (hechas >= total) return { ok: true, texto: "Completo", clase: "badge-okfact", faltan: 0 };
  return {
    ok: false,
    texto: hechas ? `Incompleto (${hechas}/${total})` : `Sin marcar (0/${total})`,
    clase: "badge-warn-rep",
    faltan: total - hechas,
  };
}

function htmlTrackingChoferes(data) {
  const lista = data?.choferes || [];
  if (!lista.length) {
    return `<div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">Choferes</h3><p class="empty">No hay usuarios con rol reparto.</p></div>`;
  }
  return `<div class="card" style="margin-bottom:14px">
    <h3 style="margin-top:0">Dónde están los repartidores</h3>
    <p class="lead">Cada vez que el chofer usa la app queda la hora y la posición. El listado es el recorrido del ${esc(fmtFecha(data.fecha))}.</p>
    ${lista.map((c) => {
      const u = c.ultimo;
      const deEsteDia = String(u?.registrado_en || "").slice(0, 10) === String(data.fecha || "");
      const mapa = u ? `https://www.google.com/maps?q=${encodeURIComponent(u.lat + "," + u.lng)}` : "";
      const puntos = c.puntos || [];
      return `<div style="margin-top:12px">
        <strong>${esc(c.nombre)}</strong>
        <p class="lead" style="margin:4px 0">${c.uso
          ? `Abrió la app: ${esc(fmtFecha(c.uso.registrado_en))} ${esc(String(c.uso.registrado_en).slice(11, 16))}`
          : "Todavía no abrió la app."}</p>
        <p class="lead" style="margin:4px 0">${u
          ? `Última ubicación: ${esc(fmtFecha(u.registrado_en))} ${esc(String(u.registrado_en).slice(11, 16))}${deEsteDia ? "" : " · no es de esta fecha"}`
          : "Abrió la app, pero el celular no mandó la posición."}</p>
        <p><a class="btn copper" href="#/reparto/mapa?chofer=${c.id}&fecha=${esc(data.fecha || "")}">Ver recorrido en el mapa</a>
        ${mapa ? `<a class="btn secondary" href="${esc(mapa)}" target="_blank" rel="noopener">Última posición en Maps</a>` : ""}</p>
        ${puntos.length
          ? `<p class="lead" style="margin:6px 0">${c.n} registro${c.n === 1 ? "" : "s"} en el día</p>
             ${puntos.slice(-8).map((p) => `<div class="track-punto"><span class="mono">${esc(String(p.registrado_en).slice(11, 16))}</span><a href="https://www.google.com/maps?q=${encodeURIComponent(p.lat + "," + p.lng)}" target="_blank" rel="noopener">Ver punto</a></div>`).join("")}`
          : `<p class="empty">Sin recorrido en esta fecha.</p>`}
      </div>`;
    }).join("")}
  </div>`;
}

function htmlRepartoSubnav(activo) {
  if (!puede("admin")) return "";
  return `
    <div class="tabs repto-tabs">
      <a class="${activo === "lista" ? "active" : ""}" href="#/reparto">📋 Hoy</a>
      <a class="${activo === "historial" ? "active" : ""}" href="#/reparto/historial">🕘 Historial</a>
      <a class="${activo === "mapa" ? "active" : ""}" href="#/reparto/mapa">📍 Localizar camión</a>
      <a class="${activo === "permisos" ? "active" : ""}" href="#/reparto/permisos">⚙️ Qué ve el chofer</a>
      <a class="${activo === "nuevo" ? "active" : ""}" href="#/reparto/nuevo">➕ Armar del día</a>
    </div>`;
}

async function vistaReparto(params) {
  setNav("reparto");
  const id = params.get("ver");
  if (id) return vistaRepartoDetalle(id);
  if (params.get("editar")) return vistaRepartoNuevo(params.get("editar"));
  const [data, track] = await Promise.all([
    api("/api/repartos"),
    puede("admin") ? api("/api/reparto/tracking?fecha=" + hoyInput()).catch(() => null) : Promise.resolve(null),
  ]);
  const hoy = hoyInput();
  const delDia = (data.repartos || []).filter((r) => String(r.fecha || "").slice(0, 10) === hoy);
  const incompletos = delDia.filter((r) => !avanceReparto(r).ok);
  app().innerHTML = `
    <h1>Reparto de hoy</h1>
    ${htmlRepartoSubnav("lista")}
    ${puede("admin") && track ? `
      <div class="card" style="margin-bottom:12px">
        <div class="toolbar" style="justify-content:space-between;align-items:center">
          <div>
            <strong>📍 Camión / chofer</strong>
            <p class="lead" style="margin:4px 0 0">Últimas ubicaciones de hoy. Abrí el mapa para ver el recorrido.</p>
          </div>
          <a class="btn copper" href="#/reparto/mapa">Localizar en el mapa</a>
        </div>
        ${(track.choferes || []).slice(0, 3).map((c) => {
          const u = c.ultimo;
          return `<p style="margin:8px 0 0"><b>${esc(c.nombre)}</b> · ${u
            ? `última posición ${esc(fmtFecha(u.registrado_en))} ${esc(String(u.registrado_en).slice(11, 16))}`
            : "sin GPS todavía"} · <a href="#/reparto/mapa?chofer=${c.id}">Ver</a></p>`;
        }).join("") || `<p class="empty">No hay choferes de reparto.</p>`}
      </div>` : ""}
    ${puede("admin") ? `<div class="toolbar"><a class="btn copper" href="#/reparto/nuevo">Armar reparto del día</a><a class="btn secondary" href="#/reparto/historial">Historial de repartos</a></div>` : ""}
    ${incompletos.length
      ? `<div class="alerta-reparto" role="alert">⚠ Hoy hay ${incompletos.length} reparto(s) con paradas sin marcar.</div>`
      : ""}
    <div class="card table-wrap">
      ${delDia.length ? `<table>
        <thead><tr><th>Fecha</th><th>Chofer</th><th>Estado</th><th>Paradas</th><th>Avance</th><th></th></tr></thead>
        <tbody>${delDia.map((r) => {
          const av = avanceReparto(r);
          return `
          <tr class="${av.ok ? "" : "fila-reparto-pend"}">
            <td class="mono">${fmtFecha(r.fecha)}</td>
            <td>${esc(r.chofer || "Sin asignar")}</td>
            <td>${esc(r.estado)}</td>
            <td class="mono">${Number(r.paradas_hechas || 0)}/${Number(r.paradas_total || 0)}</td>
            <td><span class="badge ${av.clase}">${esc(av.texto)}</span></td>
            <td class="actions">
              <a class="btn" href="#/reparto?ver=${r.id}">Abrir</a>
              ${puede("admin") ? `<a class="btn ghost" href="#/reparto/editar/${r.id}">Editar</a>` : ""}
              ${puede("admin") && !av.ok ? `<button type="button" class="btn secondary" data-rep-ok="${r.id}">✓ Completar</button>` : ""}
            </td>
          </tr>`;
        }).join("")}</tbody>
      </table>` : `<p class="empty">${puede("admin") ? "Hoy no hay un reparto armado." : "Hoy no tenés tareas asignadas."}</p>`}
    </div>`;
  app().querySelectorAll("[data-rep-ok]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("¿Marcar todo el reparto como completado?")) return;
      try {
        await api("/api/repartos/" + b.dataset.repOk + "/completar", { method: "PUT", body: { completado: true } });
        toast("Reparto marcado como completado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

async function vistaRepartoHistorial(params) {
  setNav("reparto");
  const desde = params.get("desde") || "";
  const hasta = params.get("hasta") || "";
  const q = new URLSearchParams();
  if (desde) q.set("desde", desde);
  if (hasta) q.set("hasta", hasta);
  const data = await api("/api/repartos" + (q.toString() ? "?" + q.toString() : ""));
  const lista = data.repartos || [];
  const incompletos = lista.filter((r) => !avanceReparto(r).ok && Number(r.paradas_total || 0) > 0);
  app().innerHTML = `
    <h1>Historial de repartos</h1>
    ${htmlRepartoSubnav("historial")}
    <p class="lead">Cada fila dice si el chofer marcó todas las paradas o si quedó alguna sin hacer.</p>
    <p><a href="#/reparto">← Reparto de hoy</a></p>
    <form id="form-hist-rep" class="toolbar">
      <div class="field"><label>Desde</label><input name="desde" type="date" value="${esc(desde)}"></div>
      <div class="field"><label>Hasta</label><input name="hasta" type="date" value="${esc(hasta)}"></div>
      <button class="btn" type="submit">Ver período</button>
      <a class="btn ghost" href="#/reparto/historial">Quitar fechas</a>
    </form>
    ${incompletos.length ? `<div class="alerta-reparto" role="alert">⚠ ${incompletos.length} reparto(s) con paradas sin marcar.</div>` : `<div class="ok-reparto">En este listado no hay paradas pendientes.</div>`}
    <div class="card table-wrap">
      ${lista.length ? `<table>
        <thead><tr><th>Fecha</th><th>Chofer</th><th>Paradas</th><th>Faltan</th><th>Estado</th><th></th></tr></thead>
        <tbody>${lista.map((r) => {
          const av = avanceReparto(r);
          return `<tr class="${av.ok ? "" : "fila-reparto-pend"}">
            <td class="mono">${fmtFecha(r.fecha)}</td>
            <td>${esc(r.chofer || "Sin asignar")}</td>
            <td class="mono">${Number(r.paradas_hechas || 0)}/${Number(r.paradas_total || 0)}</td>
            <td class="mono">${av.faltan}</td>
            <td><span class="badge ${av.clase}">${esc(av.texto)}</span></td>
            <td><a class="btn" href="#/reparto?ver=${r.id}">Ver paradas</a></td>
          </tr>`;
        }).join("")}</tbody>
      </table>` : `<p class="empty">No hay repartos en ese período.</p>`}
    </div>`;
  $("#form-hist-rep").onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = new URLSearchParams();
    if (fd.get("desde")) p.set("desde", fd.get("desde"));
    if (fd.get("hasta")) p.set("hasta", fd.get("hasta"));
    location.hash = "#/reparto/historial" + (p.toString() ? "?" + p.toString() : "");
  };
}

function horaCorta(ts) {
  const s = String(ts || "");
  if (s.length >= 16) return s.slice(11, 16);
  return s || "—";
}

function direccionMaps(p) {
  return [p.direccion, p.localidad].map((x) => String(x || "").trim()).filter(Boolean).join(", ");
}

function urlMapsAbrir(q) {
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
}

function urlMapsEmbed(q) {
  return "https://maps.google.com/maps?q=" + encodeURIComponent(q) + "&z=15&output=embed";
}

function htmlMapaParada(p) {
  const q = direccionMaps(p);
  if (!q) return `<p class="lead" style="margin:8px 0">Sin dirección cargada para el mapa.</p>`;
  return `
    <div class="parada-mapa">
      <iframe title="Mapa" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
        src="${esc(urlMapsEmbed(q))}"></iframe>
      <a class="btn secondary btn-maps" href="${esc(urlMapsAbrir(q))}" target="_blank" rel="noopener">Abrir en Maps</a>
    </div>`;
}

function htmlResumenTubosParada(p) {
  const gn = Number(p.tubos_gn || 0);
  const propios = Number(p.tubos_propios || 0);
  if (!gn && !propios) return `<p class="parada-tubos-resumen">Sin tubos en el cliente ahora</p>`;
  return `<p class="parada-tubos-resumen"><strong>${gn}</strong> GN · <strong>${propios}</strong> propios</p>`;
}

async function vistaRepartoDetalle(id) {
  const data = await api("/api/repartos/" + id);
  const r = data.reparto;
  const pintar = () => {
    const hechas = (data.paradas || []).filter((p) => p.completada).length;
    const total = (data.paradas || []).length;
    const faltan = Math.max(0, total - hechas);
    const completo = total > 0 && faltan === 0;
    app().innerHTML = `
      <h1>Hoja de ruta ${fmtFecha(r.fecha)}</h1>
      <p class="lead">${esc(r.chofer || "Sin chofer asignado")}${r.observaciones ? " · " + esc(r.observaciones) : ""}</p>
      <p class="lead"><strong>${hechas}/${total}</strong> paradas hechas · ${esc(r.estado || "")}</p>
      ${!esCelular() ? `<p class="lead">El despacho y la recepción de cada parada los hace el chofer desde el celular.</p>` : ""}
      ${total && !completo
        ? `<div class="alerta-reparto" role="alert">⚠ Advertencia: ${esc(r.chofer || "el chofer")} no marcó todas las paradas. Faltan <strong>${faltan}</strong> de ${total}.</div>`
        : completo
          ? `<div class="ok-reparto">✓ Todas las paradas fueron marcadas como hechas.</div>`
          : ""}
      <p><a href="${puede("admin") && String(r.fecha || "").slice(0, 10) !== hoyInput() ? "#/reparto/historial" : "#/reparto"}">← Volver</a></p>
      ${(data.paradas || []).map((p, i) => `
        <div class="card parada-card ${p.completada ? "hecha" : "pendiente"}" style="margin-bottom:12px">
          <div class="parada-top">
            <h3>${i + 1}. ${esc(p.nombre)}</h3>
            ${p.completada
              ? `<span class="badge badge-okfact">Hecha ${horaCorta(p.completada_en)}</span>`
              : `<span class="badge badge-warn-rep">Pendiente</span>`}
          </div>
          ${!p.completada ? `<p class="parada-aviso-pend">Esta parada aún no fue marcada como completada.</p>` : ""}
          ${Number(p.cliente_id) > 0 ? htmlResumenTubosParada(p) : ""}
          ${p.direccion ? `<p>${esc(p.direccion)} ${esc(p.localidad || "")}</p>` : ""}
          ${p.telefono ? `<p>Tel: <a href="tel:${esc(p.telefono)}">${esc(p.telefono)}</a></p>` : ""}
          ${htmlMapaParada(p)}
          ${p.cliente_id && esCelular() && puede("admin", "reparto") ? `
            <div class="parada-ops">
              <a class="btn btn-parada-despacho" href="#/cliente/despacho/${p.cliente_id}">Despacho a este cliente</a>
              ${(Number(p.tubos_gn || 0) + Number(p.tubos_propios || 0)) > 0
                ? `<a class="btn btn-parada-recepcion" href="#/cliente/recepcion/${p.cliente_id}">Recepción de este cliente</a>`
                : `<span class="btn btn-parada-recepcion off" title="Sin tubos en su poder">Sin tubos para recibir</span>`}
            </div>` : ""}
          <ul>${(p.tareas || []).map((t) => `<li>${esc(labelTareaRep(t.tipo))}${t.detalle ? " — " + esc(t.detalle) : ""}</li>`).join("")}</ul>
          ${p.tubos && p.tubos.length ? `<p class="lead">Detalle: ${p.tubos.map((t) => esc(t.numero)).join(", ")}</p>` : ""}
          <div class="field parada-comentario">
            <label>Comentario / nota (opcional)</label>
            <textarea data-comentario="${p.id}" rows="2" placeholder="Ej: no había nadie, dejé en portería…">${esc(p.comentario || "")}</textarea>
            <button type="button" class="btn ghost" data-guardar-nota="${p.id}">Guardar nota</button>
          </div>
          ${p.completada
            ? `<div class="parada-ok-box">Completada a las <strong>${horaCorta(p.completada_en)}</strong>
                <button type="button" class="btn ghost" data-parada="${p.id}" data-ok="0">Desmarcar</button>
               </div>`
            : `<button type="button" class="btn btn-parada-ok" data-parada="${p.id}" data-ok="1">✓ Ya pasé · Hecho</button>`}
        </div>`).join("") || `<p class="empty">Sin paradas.</p>`}`;
    const leerNota = (pid) => {
      const ta = app().querySelector(`textarea[data-comentario="${pid}"]`);
      return ta ? String(ta.value || "").trim() : "";
    };
    app().querySelectorAll("[data-guardar-nota]").forEach((b) => {
      b.onclick = async () => {
        const pid = b.dataset.guardarNota;
        try {
          const res = await api(`/api/repartos/${id}/paradas/${pid}`, {
            method: "PUT",
            body: { comentario: leerNota(pid) },
          });
          const idx = data.paradas.findIndex((x) => String(x.id) === String(pid));
          if (idx >= 0 && res.parada) data.paradas[idx] = res.parada;
          toast("Nota guardada");
          pintar();
        } catch (err) { toast(err.message, true); }
      };
    });
    app().querySelectorAll("[data-parada]").forEach((b) => {
      b.onclick = async () => {
        try {
          const body = { completada: b.dataset.ok === "1" };
          if (b.dataset.ok === "1") body.comentario = leerNota(b.dataset.parada);
          const res = await api(`/api/repartos/${id}/paradas/${b.dataset.parada}`, {
            method: "PUT",
            body,
          });
          const idx = data.paradas.findIndex((x) => String(x.id) === String(b.dataset.parada));
          if (idx >= 0 && res.parada) data.paradas[idx] = res.parada;
          r.estado = res.estado || r.estado;
          if (navigator.vibrate) navigator.vibrate(40);
          toast(b.dataset.ok === "1" ? "Parada marcada" : "Parada desmarcada");
          pintar();
        } catch (err) { toast(err.message, true); }
      };
    });
  };
  pintar();
}

function dirEntregaCliente(c) {
  return String(c?.direccion_reparto || c?.direccion || "").trim();
}

function abrirF4ClienteReparto(onPick) {
  const st = { campo: "nombre", q: "", hits: [], idx: 0 };
  abrirModal(`
    <h2>Buscar cliente</h2>
    <p class="lead">Código, nombre, dirección o CUIT. Enter elige · Esc cierra.</p>
    <div class="fac-f4-filtros">
      <div class="field">
        <label>Buscar por</label>
        <select id="rep-f4-campo">
          <option value="nombre">Nombre</option>
          <option value="codigo">Código</option>
          <option value="direccion">Dirección</option>
          <option value="cuit">CUIT</option>
        </select>
      </div>
      <div class="field">
        <label>Texto</label>
        <input id="rep-f4-q" type="search" autocomplete="off" placeholder="Escribí para filtrar…">
      </div>
    </div>
    <div id="rep-f4-hits"></div>`);
  document.querySelector(".modal-back")?.classList.add("fac-f4-back");
  const pintar = () => {
    const box = $("#rep-f4-hits");
    if (!box) return;
    box.innerHTML = htmlTablaClientesFacturar(st.hits, st.idx);
    box.querySelectorAll("[data-fac=pick-cli]").forEach((btn) => {
      btn.onclick = () => {
        const c = st.hits.find((x) => String(x.id) === String(btn.dataset.id));
        if (c) {
          onPick(c);
          cerrarModal();
        }
      };
    });
  };
  const buscar = async () => {
    const campo = $("#rep-f4-campo")?.value || "nombre";
    const term = ($("#rep-f4-q")?.value || "").trim();
    st.campo = campo;
    st.q = term;
    if (term.length < 1) {
      st.hits = [];
      st.idx = 0;
      pintar();
      return;
    }
    try {
      const data = await api("/api/clientes?campo=" + encodeURIComponent(campo) + "&q=" + encodeURIComponent(term));
      st.hits = (data.clientes || []).slice(0, 40);
      st.idx = 0;
      pintar();
    } catch (e) { toast(e.message, true); }
  };
  let t;
  $("#rep-f4-campo").onchange = () => { $("#rep-f4-q")?.focus(); buscar(); };
  $("#rep-f4-q").oninput = () => { clearTimeout(t); t = setTimeout(buscar, 140); };
  $("#rep-f4-q").onkeydown = (ev) => {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (st.hits.length) { st.idx = Math.min(st.hits.length - 1, st.idx + 1); pintar(); }
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (st.hits.length) { st.idx = Math.max(0, st.idx - 1); pintar(); }
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const c = st.hits[st.idx];
      if (c) { onPick(c); cerrarModal(); }
    }
  };
  pintar();
  $("#rep-f4-q")?.focus();
}

async function vistaRepartoNuevo(editId) {
  setNav("reparto");
  const editando = !!editId;
  const [usus, existente] = await Promise.all([
    api("/api/usuarios").catch(() => ({ usuarios: [] })),
    editando ? api("/api/repartos/" + editId) : Promise.resolve(null),
  ]);
  if (editando && !existente?.reparto) {
    app().innerHTML = `<div class="card"><h2>No se pudo abrir el reparto</h2><p><a href="#/reparto">← Volver</a></p></div>`;
    return;
  }
  const choferes = (usus.usuarios || []).filter((u) => u.rol === "reparto" || u.rol === "admin");
  const rep = existente?.reparto || {};
  state._paradas = (existente?.paradas || []).map((p) => ({
    cliente_id: Number(p.cliente_id) || 0,
    nombre: p.nombre || p.lugar || "Parada",
    lugar: Number(p.cliente_id) > 0 ? "" : (p.lugar || p.nombre || ""),
    direccion: String(p.direccion || "").trim(),
    telefono: String(p.telefono || "").trim(),
    tareas: (p.tareas || []).map((t) => ({ tipo: t.tipo, detalle: t.detalle || "" })),
  }));
  const borrador = {
    cliente_id: 0,
    codigo: "",
    nombre: "",
    direccion: "",
    registrado: false,
    dejar: false,
    retirar: false,
    cargar: false,
    nota: "",
  };

  const tareasBorrador = () => {
    const nota = String(borrador.nota || "").trim();
    const tareas = [];
    ["dejar", "retirar", "cargar"].forEach((tipo) => {
      if (borrador[tipo]) tareas.push({ tipo, detalle: "" });
    });
    if (nota) tareas.push({ tipo: "tarea", detalle: nota });
    return tareas;
  };

  const resetBorrador = () => {
    borrador.cliente_id = 0;
    borrador.codigo = "";
    borrador.nombre = "";
    borrador.direccion = "";
    borrador.registrado = false;
    borrador.dejar = false;
    borrador.retirar = false;
    borrador.cargar = false;
    borrador.nota = "";
  };

  const aplicarCliente = (c) => {
    borrador.cliente_id = Number(c.id) || 0;
    borrador.codigo = String(c.codigo || "");
    borrador.nombre = String(c.nombre || "");
    borrador.direccion = dirEntregaCliente(c);
    borrador.registrado = true;
    pintarBorrador();
    $("#rep-dejar")?.focus();
  };

  const pintarLista = () => {
    const box = $("#paradas");
    if (!box) return;
    box.innerHTML = state._paradas.map((p, i) => `
      <div class="card" style="margin:8px 0">
        <strong>${i + 1}. ${esc(p.nombre)}</strong>
        ${p.cliente_id ? `<small class="lead"> · cliente #${esc(p.cliente_id)}</small>` : `<small class="lead"> · sin ficha</small>`}
        ${p.direccion ? `<div class="lead">${esc(p.direccion)}</div>` : ""}
        <div class="toolbar" style="margin-top:8px">
          ${["dejar", "retirar", "cargar"].map((tipo) => {
            const on = (p.tareas || []).some((t) => t.tipo === tipo);
            return `<button type="button" class="btn ${on ? "" : "ghost"}" data-tog="${i}" data-tipo="${tipo}">${on ? "✓ " : ""}${labelTareaRep(tipo)}</button>`;
          }).join("")}
          <button type="button" class="btn ghost" data-quitar="${i}">Quitar</button>
        </div>
        ${(p.tareas || []).filter((t) => t.tipo === "tarea" || !["dejar", "retirar", "cargar"].includes(t.tipo)).map((t) => `
          <div class="lead">${esc(labelTareaRep(t.tipo))}${t.detalle ? " — " + esc(t.detalle) : ""}
            <button type="button" class="btn ghost" data-del-tar="${i}" data-j="${(p.tareas || []).indexOf(t)}">Quitar tarea</button>
          </div>`).join("")}
      </div>`).join("") || `<p class="empty">Todavía no hay paradas en la lista.</p>`;
    box.querySelectorAll("[data-tog]").forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.tog);
        const tipo = b.dataset.tipo;
        const lista = state._paradas[i].tareas || [];
        const ya = lista.findIndex((t) => t.tipo === tipo);
        if (ya >= 0) lista.splice(ya, 1);
        else lista.push({ tipo, detalle: "" });
        state._paradas[i].tareas = lista;
        pintarLista();
      };
    });
    box.querySelectorAll("[data-quitar]").forEach((b) => {
      b.onclick = () => {
        state._paradas.splice(Number(b.dataset.quitar), 1);
        pintarLista();
      };
    });
    box.querySelectorAll("[data-del-tar]").forEach((b) => {
      b.onclick = () => {
        state._paradas[Number(b.dataset.delTar)].tareas.splice(Number(b.dataset.j), 1);
        pintarLista();
      };
    });
  };

  const pintarBorrador = () => {
    const cod = $("#rep-cli-cod");
    const nom = $("#rep-cli-nom");
    const dir = $("#rep-cli-dir");
    if (cod) cod.value = borrador.codigo;
    if (nom) {
      nom.value = borrador.nombre;
      nom.readOnly = !!borrador.registrado;
    }
    if (dir) {
      dir.value = borrador.direccion;
      dir.readOnly = !!borrador.registrado;
    }
    const hint = $("#rep-cli-hint");
    if (hint) {
      hint.textContent = borrador.registrado
        ? "Cliente de ficha. La dirección es la de entrega. Marcá las actividades y apretá Agregar a la lista."
        : "Código + Enter, F4 para buscar, o escribí un nombre genérico sin ficha.";
    }
    ["dejar", "retirar", "cargar"].forEach((k) => {
      const el = $("#rep-" + k);
      if (el) el.checked = !!borrador[k];
    });
    const nota = $("#rep-nota");
    if (nota) nota.value = borrador.nota;
  };

  app().innerHTML = `
    <h1>${editando ? "Editar reparto" : "Armar reparto del día"}</h1>
    ${htmlRepartoSubnav(editando ? "lista" : "nuevo")}
    <p><a href="#/reparto">← Reparto de hoy</a></p>
    <form id="form-rep" class="card grid form">
      <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${esc(String(rep.fecha || hoyInput()).slice(0, 10))}"></div>
      <div class="field"><label>Chofer</label>
        <select name="usuario_id">
          <option value="">Sin asignar</option>
          ${choferes.map((u) => `<option value="${u.id}" ${String(rep.usuario_id || "") === String(u.id) ? "selected" : ""}>${esc(u.nombre)}</option>`).join("")}
        </select>
      </div>
    </form>
    <div class="card">
      <h3 style="margin-top:0">Cargar parada</h3>
      <p class="lead" id="rep-cli-hint">Código + Enter, F4 para buscar, o escribí un nombre genérico sin ficha.</p>
      <div class="toolbar">
        <div class="field" style="flex:0 0 140px"><label>Código</label><input id="rep-cli-cod" autocomplete="off" placeholder="Código"></div>
        <button type="button" class="btn secondary" id="rep-f4">F4 Buscar</button>
        <div class="field" style="flex:1"><label>Nombre</label><input id="rep-cli-nom" autocomplete="off" placeholder="Cliente o lugar"></div>
      </div>
      <div class="field" style="margin-top:8px"><label>Dirección de entrega</label><input id="rep-cli-dir" autocomplete="off" placeholder="Se completa desde la ficha"></div>
      <div class="toolbar" style="margin-top:10px">
        <label><input type="checkbox" id="rep-dejar"> Dejar</label>
        <label><input type="checkbox" id="rep-retirar"> Retirar</label>
        <label><input type="checkbox" id="rep-cargar"> Cargar</label>
      </div>
      <div class="field" style="margin-top:8px"><label>Tarea extra (opcional)</label><input id="rep-nota" placeholder="Texto libre"></div>
      <div class="toolbar" style="margin-top:12px">
        <button type="button" class="btn copper" id="rep-add">Agregar a la lista</button>
        <button type="button" class="btn ghost" id="rep-limpiar">Limpiar</button>
      </div>
    </div>
    <div class="card" style="margin-top:12px">
      <h3 style="margin-top:0">Lista del reparto</h3>
      <div id="paradas"></div>
      <button class="btn copper" type="button" id="guardar-rep">${editando ? "Guardar cambios" : "Guardar reparto"}</button>
    </div>`;

  pintarLista();
  pintarBorrador();

  const buscarCodigo = async () => {
    const cod = ($("#rep-cli-cod")?.value || "").trim();
    if (!cod) {
      toast("Poné el código o apretá F4", true);
      return;
    }
    try {
      const data = await api("/api/clientes?codigo_exacto=" + encodeURIComponent(cod));
      const hit = elegirClientePorCodigo(data.clientes, cod);
      if (hit.error) { toast(hit.error, true); return; }
      if (!hit.cli) {
        toast("No hay cliente con ese código. F4 para buscar o usá un nombre genérico.", true);
        borrador.registrado = false;
        borrador.cliente_id = 0;
        borrador.codigo = cod;
        pintarBorrador();
        $("#rep-cli-nom")?.focus();
        return;
      }
      aplicarCliente(hit.cli);
    } catch (e) { toast(e.message, true); }
  };

  $("#rep-cli-cod").onkeydown = (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      buscarCodigo();
    } else if (ev.key === "F4") {
      ev.preventDefault();
      abrirF4ClienteReparto(aplicarCliente);
    }
  };
  $("#rep-cli-nom").onkeydown = (ev) => {
    if (ev.key === "F4") {
      ev.preventDefault();
      abrirF4ClienteReparto(aplicarCliente);
    }
  };
  $("#rep-f4").onclick = () => abrirF4ClienteReparto(aplicarCliente);
  $("#rep-cli-nom").oninput = () => {
    if (borrador.registrado) return;
    borrador.nombre = $("#rep-cli-nom").value;
  };
  $("#rep-cli-dir").oninput = () => {
    if (borrador.registrado) return;
    borrador.direccion = $("#rep-cli-dir").value;
  };
  ["dejar", "retirar", "cargar"].forEach((k) => {
    $("#rep-" + k).onchange = () => { borrador[k] = !!$("#rep-" + k).checked; };
  });
  $("#rep-nota").oninput = () => { borrador.nota = $("#rep-nota").value; };
  $("#rep-limpiar").onclick = () => {
    resetBorrador();
    pintarBorrador();
    $("#rep-cli-cod")?.focus();
  };
  $("#rep-add").onclick = () => {
    const nombre = String($("#rep-cli-nom")?.value || borrador.nombre || "").trim();
    const direccion = String($("#rep-cli-dir")?.value || borrador.direccion || "").trim();
    if (!nombre) {
      toast("Elegí un cliente o escribí un nombre", true);
      return;
    }
    const tareas = tareasBorrador();
    if (!tareas.length) {
      toast("Marcá al menos una actividad o escribí una tarea", true);
      return;
    }
    const cid = Number(borrador.cliente_id) || 0;
    state._paradas.push({
      cliente_id: cid,
      nombre,
      lugar: cid ? "" : nombre,
      direccion,
      telefono: "",
      tareas,
    });
    resetBorrador();
    pintarBorrador();
    pintarLista();
    $("#rep-cli-cod")?.focus();
  };
  $("#guardar-rep").onclick = async () => {
    const fd = new FormData($("#form-rep"));
    if (!state._paradas.length) {
      toast("Agregá al menos una parada a la lista", true);
      return;
    }
    try {
      const body = {
        fecha: fd.get("fecha"),
        usuario_id: fd.get("usuario_id"),
        observaciones: "",
        paradas: state._paradas,
      };
      if (editando) {
        await api("/api/repartos/" + editId, { method: "PUT", body });
        toast("Reparto actualizado");
      } else {
        await api("/api/repartos", { method: "POST", body });
        toast("Reparto guardado");
      }
      location.hash = "#/reparto";
    } catch (err) { toast(err.message, true); }
  };

  const onF4Global = (ev) => {
    if (ev.key !== "F4") return;
    if (!(location.hash || "").includes("/reparto/")) return;
    if (document.querySelector(".modal-back")) return;
    ev.preventDefault();
    abrirF4ClienteReparto(aplicarCliente);
  };
  document.addEventListener("keydown", onF4Global);
  state._repF4Handler = onF4Global;
}

async function vistaRepartoPermisos() {
  const data = await api("/api/reparto/campos");
  const c = data.campos || {};
  app().innerHTML = `
    <h1>Información visible para reparto</h1>
    <form id="form-cam" class="card">
      ${["direccion", "telefono", "localidad", "tubos"].map((k) => `
        <label style="display:block;margin:8px 0"><input type="checkbox" name="${k}" ${c[k] ? "checked" : ""}> ${k}</label>
      `).join("")}
      <button class="btn" type="submit">Guardar</button>
    </form>`;
  $("#form-cam").onsubmit = async (e) => {
    e.preventDefault();
    const body = {};
    ["direccion", "telefono", "localidad", "tubos"].forEach((k) => { body[k] = !!e.target[k].checked; });
    await api("/api/reparto/campos", { method: "PUT", body });
    toast("Permisos de reparto actualizados");
  };
}

async function vistaRepartoUbicacion() {
  setNav("reparto-ubicacion");
  const activo = trackingUbicacionActivo();
  const httpsOk = !!window.isSecureContext;
  app().innerHTML = `
    <h1>Ubicación del camión</h1>
    <p class="lead">El envío es silencioso: no aparece cartel cada vez que se manda la posición. Activá o desactivá desde acá.</p>
    <div class="card" style="max-width:520px">
      <p><b>Estado:</b> ${activo ? "Envío activo (discreto)" : "Envío apagado"}</p>
      <p class="lead" id="estado-ubicacion">${httpsOk
        ? (activo ? "La oficina recibe la posición sin avisos en el celular." : "Todavía no se está enviando ubicación.")
        : textoErrorGps()}</p>
      <div class="toolbar" style="margin-top:12px">
        <button type="button" class="btn copper" id="btn-track-on" ${activo ? "disabled" : ""}>Activar envío de ubicación</button>
        <button type="button" class="btn secondary" id="btn-track-off" ${activo ? "" : "disabled"}>Desactivar</button>
      </div>
    </div>
    <p style="margin-top:12px"><a href="#/inicio">← Volver al inicio</a></p>`;
  $("#btn-track-on").onclick = () => {
    setTrackingUbicacionActivo(true);
    pedirUbicacion(true);
    toast("Ubicación activada · el envío queda silencioso");
    vistaRepartoUbicacion();
  };
  $("#btn-track-off").onclick = () => {
    setTrackingUbicacionActivo(false);
    detenerTrackingUbicacion();
    ponerEstadoGps("Envío apagado.", false, false);
    toast("Ubicación desactivada");
    vistaRepartoUbicacion();
  };
}

function money(n) {
  const v = Number(n) || 0;
  return v.toLocaleString("es-AR", { style: "currency", currency: "ARS" });
}

function cajaInicial() {
  return {
    modo: "gas",
    gas: null,
    cantidad: 1,
    facturar: false,
    cliente: null,
    nuevo: false,
    descripcion: "",
    monto: "",
    totalOverride: null,
    precioOverride: null,
    medioPago: "efectivo",
    chequeId: null,
    chequesCartera: null,
    filtroHoy: "",
    histAbierto: false,
    ultimaId: null,
    items: [],
    fiscal: "negro",
    cbte: "remito_interno",
    doc: "remito_interno",
    tipo_cbte: "",
    condicion_pago_id: "",
    libreAbierto: false,
    libreDesc: "",
    libreCant: "1",
    librePrecio: "",
    libreArticuloId: null,
    precios: [],
    medios: [],
    ventas: [],
    resumen: {},
    recientes: [],
  };
}

function etiquetaMedio(m) {
  const k = String(m || "efectivo").toLowerCase();
  const lista = state.caja?.medios || [];
  const hit = lista.find((x) => String(x.clave) === k);
  if (hit) return hit.nombre;
  if (k === "transferencia") return "Transferencia";
  if (k === "tarjeta") return "Tarjeta";
  if (k === "cheque") return "Cheque";
  if (k === "echeq") return "ECHEQ";
  if (k === "mixto") return "Mixto";
  if (k === "cuenta_corriente" || k === "cuenta" || k === "cc") return "Cuenta corriente";
  if (!k) return "";
  return k === "efectivo" ? "Efectivo" : k;
}

function mediosPagoDisponibles(modo) {
  const lista = (state.caja?.medios || []).filter((m) => Number(m.activo) !== 0);
  if (lista.length) {
    return lista
      .filter((m) => modo === "salida" ? Number(m.en_salida) : Number(m.en_cobro))
      .map((m) => [m.clave, modo === "salida" && m.clave === "cheque" ? "Cheque en cartera" : m.nombre]);
  }
  return modo === "salida"
    ? [["efectivo", "Efectivo"], ["transferencia", "Transfer."], ["cheque", "Cheque en cartera"]]
    : [["efectivo", "Efectivo"], ["transferencia", "Transfer."], ["tarjeta", "Tarjeta"], ["cheque", "Cheque"], ["echeq", "ECHEQ"]];
}

function htmlMedioPago() {
  const c = state.caja;
  const medios = mediosPagoDisponibles(c.modo);
  if (c.modo !== "salida" && c.cliente?.id) medios.push(["cuenta_corriente", "Cuenta corriente"]);
  return `
    <div class="caja-medios-inline">
      ${medios.map(([id, nom]) => `
        <button type="button" class="btn big-soft ${c.medioPago === id ? "on" : ""}" data-act="medio" data-medio="${id}">${esc(nom)}</button>
      `).join("")}
    </div>`;
}

function htmlChequesSalida() {
  const c = state.caja;
  const lista = c.chequesCartera || [];
  const elegido = lista.find((ch) => Number(ch.id) === Number(c.chequeId));
  return `
    <p class="caja-label">Cheque en cartera</p>
    ${lista.length ? `<div class="cant-rapida clientes-rapidos">${lista.map((ch) => `
      <button type="button" class="btn big-soft ${Number(c.chequeId) === Number(ch.id) ? "on" : ""}" data-act="cheque-salida" data-id="${ch.id}" data-monto="${esc(ch.monto)}">
        ${esc(ch.tipo === "echeq" ? "ECHEQ" : "Cheque")} ${esc(ch.numero)} · ${money(ch.monto)}
        ${ch.cliente_nombre ? `<br><small>${esc(ch.cliente_nombre)}</small>` : ""}
      </button>`).join("")}</div>` : `<p class="empty">No hay cheques en cartera.</p>`}
    ${elegido ? `<p class="lead">Sale ${money(elegido.monto)} con el cheque ${esc(elegido.numero)}.</p>` : `<p class="lead">Elegí cuál cheque se entrega.</p>`}`;
}

function precioCaja(tipo, gas) {
  const clave = (tipo === "regulador" ? "reg:" : "gas:") + gas;
  return (state.caja?.precios || []).find((p) => p.clave === clave) || null;
}

function unidadGasCaja(p) {
  const u = String(p?.unidad || "m3").toLowerCase();
  if (u === "kg" || u === "kilo" || u === "kilos") return "kg";
  return "m³";
}

const CANT_GAS_RAPIDA = [0.5, 1, 2, 3, 4, 6, 10];

function parseMonto(valor) {
  let s = String(valor ?? "").trim().replace(/\s/g, "").replace("$", "");
  if (!s) return NaN;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function precioSelCaja() {
  const c = state.caja;
  if (!c) return 0;
  if (c.precioOverride != null && String(c.precioOverride).trim() !== "") {
    const n = parseMonto(c.precioOverride);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  const p = precioCaja(c.modo, c.gas);
  return p ? Number(p.precio) || 0 : 0;
}

function cargaMinimaGas(gas) {
  const p = precioCaja("gas", gas);
  return Number(p?.precio_minimo || 0) || 0;
}

function totalListaCaja() {
  const c = state.caja;
  if (!c || (c.modo !== "gas" && c.modo !== "regulador")) return 0;
  if (!c.gas) return 0;
  const qty = Number(c.cantidad) || 0;
  if (c.modo === "gas" && qty > 0 && qty < 1) {
    const min = cargaMinimaGas(c.gas);
    if (min > 0 && (c.precioOverride == null || String(c.precioOverride).trim() === "")) {
      return Math.round(min * 100) / 100;
    }
  }
  return Math.round(qty * precioSelCaja() * 100) / 100;
}

function totalItemsCaja() {
  return Math.round(((state.caja && state.caja.items) || []).reduce((s, it) => s + Number(it.total || 0), 0) * 100) / 100;
}

function totalSeleccionCaja() {
  const c = state.caja;
  if (!c || !c.gas || (c.modo !== "gas" && c.modo !== "regulador")) return 0;
  const qty = Number(c.cantidad) || 0;
  if (c.modo === "gas" && qty > 0 && qty < 1) {
    const min = cargaMinimaGas(c.gas);
    if (min > 0 && (c.precioOverride == null || String(c.precioOverride).trim() === "")) {
      return Math.round(min * 100) / 100;
    }
  }
  return Math.round(qty * precioSelCaja() * 100) / 100;
}

function totalCaja() {
  const c = state.caja;
  if (!c) return 0;
  if ((c.items || []).length && (c.modo === "gas" || c.modo === "regulador")) {
    if (c.totalOverride != null && String(c.totalOverride).trim() !== "") {
      const n = parseMonto(c.totalOverride);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return Math.round((totalItemsCaja() + totalSeleccionCaja()) * 100) / 100;
  }
  if (c.modo === "gas" || c.modo === "regulador") {
    if (c.totalOverride != null && String(c.totalOverride).trim() !== "") {
      const n = parseMonto(c.totalOverride);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return totalListaCaja();
  }
  return parseMonto(c.monto) || 0;
}

function leerCajaDom() {
  const c = state.caja;
  if (!c) return;
  const d = $("#caja-desc");
  if (d) c.descripcion = d.value;
  const t = $("#caja-total");
  if (t && (c.modo === "gas" || c.modo === "regulador")) {
    const raw = String(t.value || "").trim();
    c.totalOverride = raw || null;
  }
  const cbte = $("#caja-cbte");
  if (cbte) c.cbte = cbte.value;
  const cant = $("#caja-cant");
  if (cant && (c.modo === "gas" || c.modo === "regulador")) {
    const n = parseMonto(cant.value);
    if (Number.isFinite(n) && n > 0) c.cantidad = n;
  }
  const pu = $("#caja-pu");
  if (pu && (c.modo === "gas" || c.modo === "regulador")) {
    c.precioOverride = String(pu.value || "").trim() || null;
  }
  const cae = $("#caja-cae");
  if (cae && c.modo !== "salida") {
    const on = cae.checked || !!c.cliente?.mostrador;
    c.fiscal = on ? "blanco" : "negro";
    c.facturar = on;
    c.doc = on ? "factura" : "remito_interno";
  }
}

function htmlGases(tipo) {
  const lista = (state.caja.precios || []).filter((p) => p.tipo === tipo);
  return `<div class="gas-grid">${lista.map((p) => {
    const sel = state.caja.gas === p.gas ? "sel" : "";
    const precio = Number(p.precio) > 0 ? money(p.precio) : "Sin precio";
    const sub = tipo === "gas" ? `por ${unidadGasCaja(p)}` : "cada uno";
    const nombre = String(p.nombre || "").replace(/^Regulador\s+/i, "");
    const min = Number(p.precio_minimo || 0);
    const minHtml = tipo === "gas" && min > 0
      ? `<button type="button" class="gas-minima" data-act="minima" data-gas="${esc(p.gas)}" title="Sumar carga mínima al ticket (${money(min)})">mín.</button>`
      : "";
    const cod = String(p.codigo || "").trim();
    return `<div class="gas-card ${sel}" role="button" tabindex="0" data-act="gas" data-gas="${esc(p.gas)}">
      <span class="gn">${esc(nombre)}</span>
      <span class="precio">${esc(precio)}</span>
      <small>${cod ? `<span class="mono">${esc(cod)}</span> · ` : ""}${sub}</small>
      ${minHtml}
    </div>`;
  }).join("")}</div>`;
}

function lineaCargaMinima(gas) {
  const p = precioCaja("gas", gas);
  const min = Number(p?.precio_minimo || 0);
  if (!p || !(min > 0)) {
    toast("Ese gas no tiene carga mínima configurada", true);
    return null;
  }
  const nombre = String(p.nombre || gas);
  return {
    tipo: "gas",
    gas,
    descripcion: `${nombre} · carga mínima`,
    cantidad: 1,
    precio: min,
    total: Math.round(min * 100) / 100,
    codigo: String(p.codigo || "").trim(),
    precio_caja_clave: p.clave || ("gas:" + gas),
  };
}

function fmtCantCaja(n) {
  const x = Math.round(Number(n) * 100) / 100;
  if (!Number.isFinite(x)) return "0";
  return String(x).replace(".", ",");
}

function htmlCantidad(esGas) {
  const n = Math.round(Number(state.caja.cantidad) * 100) / 100;
  const p = esGas ? precioCaja("gas", state.caja.gas) : null;
  const unidad = esGas ? unidadGasCaja(p) : "";
  const rapidos = esGas ? CANT_GAS_RAPIDA : [1, 2, 3];
  const step = esGas ? 0.5 : 1;
  const sufijo = unidad ? ` ${unidad}` : "";
  return `
    <div class="cant-rapida cant-rapida-compact">
      ${rapidos.map((q) => `<button type="button" class="btn big-soft ${n === q ? "on" : ""}" data-act="setcant" data-n="${q}">${fmtCantCaja(q)}</button>`).join("")}
    </div>
    <div class="metro-box metro-box-compact">
      <button type="button" class="btn big-soft" data-act="cant" data-d="${-step}" aria-label="Menos">−</button>
      <label class="cant-manual">
        <input id="caja-cant" class="cant-input" inputmode="decimal" value="${esc(fmtCantCaja(n))}" aria-label="Cantidad">
        ${unidad ? `<small>${esc(unidad)}</small>` : ""}
      </label>
      <button type="button" class="btn big-soft" data-act="cant" data-d="${step}" aria-label="Más">+</button>
      <label class="cant-manual pu-manual">
        <small>P. unit.</small>
        <input id="caja-pu" class="cant-input pu-input" inputmode="decimal" value="${esc(fmtCantCaja(precioSelCaja()))}" aria-label="Precio unitario">
      </label>
    </div>
    <p class="lead caja-hint linea-calc">${esc(fmtCantCaja(n))}${sufijo} × ${money(precioSelCaja())} = <b>${money(totalListaCaja())}</b></p>`;
}

const FACTURA_TIPOS_CLIENTE = [
  ["", "Sin definir"],
  ["ri", "RI · Factura A"],
  ["c", "Monotributo · Factura B"],
  ["exento", "Exento · Factura B"],
  ["b", "Consumidor final · Factura B"],
  ["a", "Factura A"],
  ["x", "Factura X (caja)"],
];

function etiquetaFacturaTipo(v) {
  return (FACTURA_TIPOS_CLIENTE.find((x) => x[0] === v) || ["", v || "—"])[1] || "—";
}

function textoPuntoVenta(rubro) {
  const medicinal = rubro === "medicinal";
  const nro = medicinal
    ? String(state.config?.afip_pto_vta_medicinal || "").trim()
    : String(state.config?.afip_pto_vta || "").trim();
  const fantasia = medicinal
    ? String(state.config?.afip_pto_nombre_medicinal || "").trim()
    : String(state.config?.afip_pto_nombre || "").trim();
  const nombre = medicinal ? "Medicinal" : "Industrial";
  if (!nro) return medicinal ? "Medicinal · falta el punto de venta" : "Industrial";
  return fantasia ? `${nombre} · ${fantasia} · PV ${nro}` : `${nombre} · PV ${nro}`;
}

function cbteDesdeFacturaTipo(t) {
  const k = String(t || "").trim().toLowerCase();
  if (k === "ri" || k === "a" || k === "responsable_inscripto" || k === "responsable inscripto") return "factura_a";
  if (k === "x") return "factura_x";
  return "factura_b";
}

function htmlSelectCondicionPago(conds, valor, name = "condicion_pago_id") {
  const opts = (conds || []).map((c) =>
    `<option value="${c.id}" ${String(valor || "") === String(c.id) ? "selected" : ""}>${esc(c.nombre)}</option>`
  ).join("");
  return `<select name="${esc(name)}"><option value="">Sin condición</option>${opts}</select>`;
}

function htmlSelectFacturaTipo(valor, name = "factura_tipo", id = "") {
  const opts = FACTURA_TIPOS_CLIENTE.map(([v, l]) =>
    `<option value="${esc(v)}" ${String(valor || "") === v ? "selected" : ""}>${esc(l)}</option>`
  ).join("");
  return `<select name="${esc(name)}"${id ? ` id="${esc(id)}"` : ""}>${opts}</select>`;
}

function htmlCampoCuit(valor = "", extra = "") {
  return `
    <div class="field">
      <label>CUIT</label>
      <div class="cuit-row">
        <input name="cuit" value="${esc(valor)}" required inputmode="numeric" autocomplete="off" ${extra}>
        <button type="button" class="btn secondary" data-padron-cuit>Traer de AFIP</button>
      </div>
      <small class="lead" data-padron-msg>Trae nombre, domicilio e IVA si el padrón los publica. Revisá y corregí a mano si hace falta.</small>
    </div>`;
}

/** Si hay un código igual, ese gana. Si no, 16 encuentra 016. 118 y 0118 siguen siendo clientes distintos. */
function elegirClientePorCodigo(lista, cod) {
  const q = String(cod || "").trim().toLowerCase();
  const rows = lista || [];
  const exactos = rows.filter((c) => String(c.codigo || "").trim().toLowerCase() === q);
  if (exactos.length === 1) return { cli: exactos[0] };
  if (exactos.length > 1) return { error: "Hay más de un cliente con ese código. Elegilo con F4." };
  if (rows.length === 1) return { cli: rows[0] };
  if (rows.length > 1) return { error: "Hay más de un cliente con un código parecido. Escribilo completo o elegilo con F4." };
  return {};
}

function htmlCamposCliente(c = {}, conds = [], opts = {}) {
  const nNotas = Number(c.notas_count || 0);
  const dirF = c.direccion_facturacion || c.direccion || "";
  const dirR = c.direccion_reparto || "";
  return `
    ${htmlCampoCuit(c.cuit || "")}
    <div class="field full"><label>Nombre</label><input name="nombre" value="${esc(c.nombre || "")}" required autocomplete="organization"></div>
    <div class="field full"><label>Razón social</label>
      <input name="razon_social" value="${esc(c.razon_social || "")}" placeholder="Vacío = igual al nombre" autocomplete="off">
      <small class="lead">Es la que sale en la factura. Completala si es distinta del nombre.</small>
    </div>
    <div class="field"><label>Código</label>
      <input name="codigo" class="mono" value="${esc(c.codigo || "")}" placeholder="Vacío = el siguiente" autocomplete="off" spellcheck="false">
      <small class="lead">Se guarda con los ceros de adelante. 016 y 16 no son el mismo código.</small>
    </div>
    <div class="field"><label>Teléfono</label><input name="telefono" value="${esc(c.telefono || "")}"></div>
    <div class="field full"><label>Dirección de facturación</label>
      <input name="direccion_facturacion" value="${esc(dirF)}" required autocomplete="street-address">
      <small class="lead">Domicilio fiscal de ARCA. Es el que sale en la factura.</small>
    </div>
    <div class="field full"><label>Dirección de reparto</label>
      <input name="direccion_reparto" value="${esc(dirR)}" placeholder="Vacío = la misma que facturación" autocomplete="off">
      <small class="lead">Solo si el envío no coincide con el domicilio fiscal.</small>
    </div>
    <div class="field full"><label>Código postal</label>
      <input name="codigo_postal" class="mono" value="${esc(c.codigo_postal || "")}" maxlength="8" placeholder="Ej. 2000" autocomplete="postal-code" style="max-width:180px">
      <small class="lead" data-cp-msg>Al escribirlo se completan la localidad y la provincia.</small>
      <div class="cp-opciones" data-cp-opciones hidden></div>
    </div>
    <div class="field"><label>Localidad</label><input name="localidad" value="${esc(c.localidad || "")}" autocomplete="address-level2"></div>
    <div class="field"><label>Provincia</label><input name="provincia" value="${esc(c.provincia || "")}" autocomplete="address-level1"></div>
    <div class="field full">
      <div class="cli-nota-head">
        <span>Notas internas</span>
        ${htmlBadgeNotasCliente(c.id || "", nNotas, true)}
      </div>
      ${c.id ? "" : `<input type="hidden" name="notas_nuevas" value="[]">`}
    </div>
    <div class="field full"><label>Tipo de factura / IVA</label>
      ${htmlSelectFacturaTipo(c.factura_tipo || "")}
      <small class="lead">RI / Exento / A / B / C / X. Facturar y Cobrar en blanco lo toman solos.</small>
    </div>
    <div class="field full"><label>Actividad</label>
      <select name="rubro">
        <option value="industrial" ${c.rubro === "medicinal" ? "" : "selected"}>Industrial</option>
        <option value="medicinal" ${c.rubro === "medicinal" ? "selected" : ""}>Medicinal</option>
      </select>
      <small class="lead">Industrial usa el punto de venta actual. Medicinal usa el punto de venta de oxígeno medicinal.</small>
    </div>
    <div class="field full"><label>Condición de pago</label>
      ${htmlSelectCondicionPago(conds, c.condicion_pago_id || "")}
      <small class="lead">Queda precargada al facturar. Si genera deuda, la FC va a cuenta corriente sin pedir medio de pago. Altas en Catálogo → Mantenimiento.</small>
    </div>
    ${opts.activo ? `<div class="field"><label>Activo</label>
      <select name="activo"><option value="1" ${c.activo ? "selected" : ""}>Sí</option><option value="0" ${c.activo ? "" : "selected"}>No</option></select>
    </div>` : ""}`;
}

function contenidoBadgeNotas(n) {
  return `<span aria-hidden="true">📝</span><b>${n}</b><span>${n === 1 ? "nota" : "notas"}</span>`;
}

function htmlBadgeNotasCliente(id, n, siempre = false) {
  n = Number(n || 0);
  if (!n && !siempre) return "";
  return `<button type="button" class="notas-badge ${n ? "con-notas" : ""}" data-cli-notas="${esc(id)}"
    title="${n ? `Ver ${n} nota${n === 1 ? "" : "s"} interna${n === 1 ? "" : "s"}` : "Agregar una nota interna"}">${contenidoBadgeNotas(n)}</button>`;
}

function actualizarBadgeNotas(btn, n) {
  btn.classList.toggle("con-notas", n > 0);
  btn.innerHTML = contenidoBadgeNotas(n);
  btn.title = n ? `Ver ${n} nota${n === 1 ? "" : "s"} interna${n === 1 ? "" : "s"}` : "Agregar una nota interna";
}

function fechaHoraNota(v) {
  if (!v) return "Sin fecha registrada";
  const s = String(v);
  return fmtFecha(s, false) + (s.length >= 16 ? " " + s.slice(11, 16) : "");
}

/** Popup de notas internas. Va por encima de cualquier otro modal para no perder el formulario. */
async function abrirNotasCliente({ id = "", nombre = "", pendientes = null, onCambio = null } = {}) {
  document.querySelector(".notas-back")?.remove();
  let notas = [];
  if (id) {
    try {
      const r = await api(`/api/clientes/${id}/notas`);
      notas = r.notas || [];
      nombre = nombre || r.cliente?.nombre || "";
    } catch (err) { toast(err.message, true); return; }
  } else {
    notas = pendientes || [];
  }
  const puedeEscribir = puede("admin", "cobrador");
  const back = document.createElement("div");
  back.className = "notas-back";
  back.innerHTML = `
    <div class="modal card notas-modal" role="dialog" aria-modal="true" aria-label="Notas internas">
      <h2 style="margin-top:0">📝 Notas internas</h2>
      ${nombre ? `<p class="lead">${esc(nombre)}</p>` : ""}
      ${puedeEscribir ? `
        <form class="notas-form">
          <div class="field"><label>Nueva nota</label>
            <textarea rows="3" maxlength="4000" placeholder="Comentario de este cliente…"></textarea>
          </div>
          <div class="toolbar"><button type="submit" class="btn copper">Guardar nota</button>
            ${id ? "" : `<small class="lead">Se guardan al crear el cliente.</small>`}</div>
        </form>` : ""}
      <div class="notas-lista"></div>
      <div class="toolbar"><button type="button" class="btn ghost" data-notas-cerrar>Cerrar</button></div>
    </div>`;
  const lista = back.querySelector(".notas-lista");
  const cerrar = () => {
    window.removeEventListener("keydown", onKey, true);
    back.remove();
  };
  const onKey = (e) => {
    if (!back.isConnected) { window.removeEventListener("keydown", onKey, true); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); cerrar(); return; }
    e.stopPropagation();
  };
  window.addEventListener("keydown", onKey, true);
  const avisar = () => {
    if (id) $$(`[data-cli-notas="${id}"]`).forEach((b) => actualizarBadgeNotas(b, notas.length));
    if (onCambio) onCambio(notas);
  };
  const pintar = () => {
    const orden = id ? notas : [...notas].reverse();
    lista.innerHTML = orden.map((n) => {
      const borrable = !id || puede("admin") || (n.usuario_id != null && Number(n.usuario_id) === Number(state.usuario?.id));
      return `
        <div class="nota-item">
          <div class="nota-meta">
            <b>${esc(fechaHoraNota(n.creado_en))}</b>
            ${n.usuario_nombre ? `<span>· ${esc(n.usuario_nombre)}</span>` : ""}
            ${borrable ? `<button type="button" class="nota-del" data-nota-del="${esc(n.id)}" title="Borrar nota">✕</button>` : ""}
          </div>
          <p>${esc(n.texto)}</p>
        </div>`;
    }).join("") || `<p class="empty">Este cliente no tiene notas internas.</p>`;
    lista.querySelectorAll("[data-nota-del]").forEach((b) => {
      b.onclick = async () => {
        if (!confirm("¿Borrar esta nota interna?")) return;
        try {
          if (id) {
            const r = await api(`/api/clientes/${id}/notas/${b.dataset.notaDel}`, { method: "DELETE" });
            notas = r.notas || [];
          } else {
            const i = notas.findIndex((x) => String(x.id) === b.dataset.notaDel);
            if (i >= 0) notas.splice(i, 1);
          }
          pintar();
          avisar();
        } catch (err) { toast(err.message, true); }
      };
    });
  };
  const form = back.querySelector(".notas-form");
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const ta = form.querySelector("textarea");
      const texto = ta.value.trim();
      if (!texto) { toast("Escribí la nota.", true); ta.focus(); return; }
      try {
        if (id) {
          const r = await api(`/api/clientes/${id}/notas`, { method: "POST", body: { texto } });
          notas = r.notas || [];
          toast("Nota guardada");
        } else {
          notas.push({ id: Date.now() + Math.random(), texto, creado_en: `${hoyInput()} ${horaInput()}`, usuario_nombre: state.usuario?.nombre || "" });
        }
        ta.value = "";
        pintar();
        avisar();
      } catch (err) { toast(err.message, true); }
    };
  }
  back.addEventListener("click", (e) => { if (e.target === back) cerrar(); });
  back.querySelector("[data-notas-cerrar]").onclick = cerrar;
  pintar();
  document.body.appendChild(back);
  if (!notas.length) back.querySelector("textarea")?.focus();
}

function vincularNotaCliente(form) {
  const btn = form?.querySelector("[data-cli-notas]");
  if (!btn) return;
  const id = btn.dataset.cliNotas;
  const oculto = form.querySelector("input[name='notas_nuevas']");
  const pendientes = [];
  btn.onclick = () => abrirNotasCliente({
    id,
    nombre: String(form.elements.namedItem("nombre")?.value || "").trim(),
    pendientes: id ? null : pendientes,
    onCambio: id ? null : (lista) => {
      oculto.value = JSON.stringify(lista.map((n) => n.texto));
      actualizarBadgeNotas(btn, lista.length);
    },
  });
}

function vincularCodigoPostal(form) {
  const inp = form?.elements.namedItem("codigo_postal");
  if (!inp) return;
  const msg = form.querySelector("[data-cp-msg]");
  const opciones = form.querySelector("[data-cp-opciones]");
  const loc = form.elements.namedItem("localidad");
  const prov = form.elements.namedItem("provincia");
  const ayuda = msg.textContent;
  let ultimo = String(inp.value || "").trim().toUpperCase();
  let pedido = 0;
  const limpiar = (texto = ayuda) => {
    msg.textContent = texto;
    opciones.hidden = true;
    opciones.innerHTML = "";
  };
  const buscar = async () => {
    const cp = String(inp.value || "").trim().toUpperCase().replace(/\s+/g, "");
    if (cp === ultimo) return;
    ultimo = cp;
    const n = ++pedido;
    if (!/^[A-Z]?\d{4}([A-Z]{3})?$/.test(cp)) { limpiar(); return; }
    limpiar("Buscando código postal…");
    try {
      const r = await api("/api/clientes/codigo-postal?cp=" + encodeURIComponent(cp));
      if (n !== pedido) return;
      const locs = r.localidades || [];
      prov.value = r.provincia || "";
      loc.value = locs[0] || "";
      if (locs.length > 1) {
        msg.textContent = "Este código postal abarca varias localidades. Elegí la correcta:";
        opciones.innerHTML = locs.map((l, i) => `<button type="button" class="cp-op ${i ? "" : "on"}" data-loc="${esc(l)}">${esc(l)}</button>`).join("");
        opciones.hidden = false;
        opciones.querySelectorAll("[data-loc]").forEach((b) => {
          b.onclick = () => {
            loc.value = b.dataset.loc;
            opciones.querySelectorAll("[data-loc]").forEach((x) => x.classList.toggle("on", x === b));
          };
        });
      } else {
        limpiar(`${locs[0] || ""}, ${r.provincia || ""}`);
      }
    } catch {
      if (n === pedido) limpiar("No encontramos ese código postal. Completá localidad y provincia a mano.");
    }
  };
  inp.addEventListener("input", buscar);
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); buscar(); loc.focus(); }
  });
  inp.addEventListener("cp-externo", () => { ultimo = String(inp.value || "").trim().toUpperCase(); pedido++; limpiar(); });
}

function vincularCodigoCliente(form) {
  const cod = form?.elements?.namedItem("codigo");
  const rubro = form?.elements?.namedItem("rubro");
  if (!cod || !rubro) return;
  const sync = () => {
    if (String(cod.value || "").trim().startsWith("0")) rubro.value = "medicinal";
  };
  cod.addEventListener("input", sync);
  cod.addEventListener("change", sync);
}

function vincularFichaCliente(form) {
  vincularPadronCuit(form);
  vincularNotaCliente(form);
  vincularCodigoPostal(form);
  vincularCodigoCliente(form);
}

function ponerValorForm(form, name, valor) {
  if (!form || valor == null || valor === "") return;
  const el = form.elements.namedItem(name);
  if (!el) return;
  el.value = valor;
}

function vincularPadronCuit(form) {
  if (!form) return;
  const btn = form.querySelector("[data-padron-cuit]");
  const msg = form.querySelector("[data-padron-msg]");
  if (!btn) return;
  btn.onclick = async () => {
    const cuit = String(form.cuit?.value || "").replace(/\D/g, "");
    if (cuit.length !== 11) {
      toast("Poné el CUIT de 11 números y después pedí los datos.", true);
      form.cuit?.focus();
      return;
    }
    const texto = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Consultando…";
    try {
      const r = await api("/api/clientes/padron", { method: "POST", body: { cuit } });
      if (form.elements.namedItem("razon_social")) {
        ponerValorForm(form, "razon_social", r.nombre);
        if (!String(form.elements.namedItem("nombre")?.value || "").trim()) ponerValorForm(form, "nombre", r.nombre);
      } else {
        ponerValorForm(form, "nombre", r.nombre);
      }
      ponerValorForm(form, "direccion", r.direccion);
      ponerValorForm(form, "direccion_facturacion", r.direccion);
      ponerValorForm(form, "localidad", r.localidad);
      ponerValorForm(form, "provincia", r.provincia);
      const cpEl = form.elements.namedItem("codigo_postal");
      if (cpEl && r.codigo_postal) {
        cpEl.value = r.codigo_postal;
        cpEl.dispatchEvent(new Event(r.localidad || r.provincia ? "cp-externo" : "input"));
      }
      ponerValorForm(form, "cuit", r.cuit);
      if (r.factura_tipo) {
        ponerValorForm(form, "factura_tipo", form.id === "form-mostrador" && r.factura_tipo === "a" ? "ri" : r.factura_tipo);
        if (form.id === "form-mostrador") form.factura_tipo.dispatchEvent(new Event("change"));
      }
      if (msg) {
        msg.textContent = [
          r.condicion_iva || "",
          r.aviso || "",
          "Revisá y corregí si hace falta.",
        ].filter(Boolean).join(" ");
      }
      const faltan = [];
      if (!r.nombre) faltan.push("nombre");
      if (!r.direccion) faltan.push("domicilio");
      if (!r.factura_tipo) faltan.push("IVA");
      toast(
        faltan.length
          ? "AFIP trajo datos parciales. Completá " + faltan.join(", ") + "."
          : "Datos de AFIP cargados. Revisalos.",
        faltan.length > 1,
      );
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = texto;
    }
  };
}

function letraCbteDesdeTipo(t) {
  const cbte = typeof t === "string" && t.startsWith("factura_")
    ? t
    : cbteDesdeFacturaTipo(t);
  if (cbte === "factura_a") return "A";
  if (cbte === "factura_c") return "C";
  return "B";
}

function tipoCbteDesdeLetra(letra) {
  const L = String(letra || "B").toUpperCase();
  if (L === "A") return "factura_a";
  if (L === "C") return "factura_c";
  return "factura_b";
}

function facturaTipoDesdeLetra(letra) {
  const L = String(letra || "B").toUpperCase();
  if (L === "A") return "ri";
  if (L === "C") return "c";
  return "b";
}

function aplicarClienteCaja(cli, extras = {}) {
  if (!state.caja || !cli) return;
  const facturaTipo = extras.factura_tipo != null ? extras.factura_tipo : (cli.factura_tipo || "");
  const cbte = extras.tipo_cbte || (facturaTipo ? cbteDesdeFacturaTipo(facturaTipo) : state.caja.cbte);
  state.caja.cliente = {
    id: Number(cli.id),
    nombre: cli.nombre || "",
    razon_social: cli.razon_social || "",
    cuit: cli.cuit || "",
    direccion: cli.direccion || "",
    telefono: cli.telefono || "",
    codigo: cli.codigo || "",
    factura_tipo: facturaTipo || cli.factura_tipo || "",
    rubro: cli.rubro === "medicinal" ? "medicinal" : "industrial",
    condicion_pago_id: extras.condicion_pago_id != null
      ? extras.condicion_pago_id
      : (cli.condicion_pago_id || null),
  };
  state.caja.nuevo = false;
  state.caja.condicion_pago_id = extras.condicion_pago_id != null
    ? extras.condicion_pago_id
    : (cli.condicion_pago_id || state.caja.condicion_pago_id || "");
  if (cbte) state.caja.cbte = cbte;
  state.caja.tipo_cbte = cbte || state.caja.tipo_cbte || "";
  const condId = state.caja.condicion_pago_id;
  const cond = condId ? (state.caja.condiciones || []).find((x) => String(x.id) === String(condId)) : null;
  if (cond && esGeneraDeudaCond(cond)) state.caja.medioPago = "cuenta_corriente";
  else if (state.caja.medioPago === "cuenta_corriente") state.caja.medioPago = "efectivo";
}

/** Popup: confirmar condición de pago y letra A/B/C al facturar con CAE desde Caja. */
async function confirmarClienteCajaParaCae(cli) {
  if (!cli || !cli.id) return false;
  let ficha = cli;
  try {
    const det = await api("/api/clientes/" + cli.id);
    if (det.cliente) ficha = { ...cli, ...det.cliente };
  } catch { /* usamos lo que vino de la lista */ }
  const conds = (await api("/api/caja/condiciones").catch(() => ({ condiciones: [] }))).condiciones || [];
  const condDefault = ficha.condicion_pago_id
    || state.caja?.condicion_pago_id
    || (conds.find((c) => esGeneraDeudaCond(c))?.id)
    || (conds[0]?.id)
    || "";
  const letraDefault = letraCbteDesdeTipo(ficha.factura_tipo || state.caja?.cbte || "b");
  return await new Promise((resolve) => {
    abrirModal(`
      <h2>Confirmar factura con CAE</h2>
      <p class="lead"><b>${esc(ficha.codigo ? ficha.codigo + " · " : "")}${esc(ficha.razon_social || ficha.nombre || "")}</b>
        ${ficha.cuit ? `<br>CUIT ${esc(ficha.cuit)}` : ""}</p>
      <form id="form-conf-cae-caja" class="grid form">
        <div class="field full"><label>Condición de pago (sale en la factura)</label>
          <select name="condicion_pago_id" required>
            ${(conds || []).map((c) =>
              `<option value="${c.id}" ${String(c.id) === String(condDefault) ? "selected" : ""}>${esc(c.nombre)}${esGeneraDeudaCond(c) ? " · cta. cte." : " · contado"}</option>`
            ).join("") || `<option value="">Sin condiciones cargadas</option>`}
          </select>
        </div>
        <div class="field full"><label>Tipo de factura</label>
          <div class="caja-medios-inline" style="margin:0">
            ${["A", "B", "C"].map((L) => `
              <label class="chip" style="cursor:pointer">
                <input type="radio" name="letra" value="${L}" ${letraDefault === L ? "checked" : ""}>
                Factura ${L}
              </label>`).join("")}
          </div>
          <small class="lead">Confirmá si corresponde A, B o C antes de pedir el CAE.</small>
        </div>
        <div class="field full toolbar" style="margin:0;gap:8px">
          <button type="submit" class="btn copper">Confirmar</button>
          <button type="button" class="btn ghost" id="btn-conf-cae-cancel">Cancelar</button>
        </div>
      </form>`);
    const cerrar = (ok) => { cerrarModal(); resolve(ok); };
    $("#btn-conf-cae-cancel").onclick = () => cerrar(false);
    $("#form-conf-cae-caja").onsubmit = (ev) => {
      ev.preventDefault();
      const fd = Object.fromEntries(new FormData(ev.target).entries());
      const letra = String(fd.letra || "B").toUpperCase();
      const condId = fd.condicion_pago_id ? Number(fd.condicion_pago_id) : null;
      const tipoCbte = tipoCbteDesdeLetra(letra);
      const facturaTipo = facturaTipoDesdeLetra(letra);
      aplicarClienteCaja(ficha, {
        condicion_pago_id: condId,
        factura_tipo: facturaTipo,
        tipo_cbte: tipoCbte,
      });
      if (state.caja) {
        state.caja.fiscal = "blanco";
        state.caja.facturar = true;
        state.caja.doc = "";
      }
      const sinCond = !ficha.condicion_pago_id;
      const sinTipo = !String(ficha.factura_tipo || "").trim();
      if ((sinCond && condId) || (sinTipo && facturaTipo)) {
        const body = {};
        if (sinCond && condId) body.condicion_pago_id = condId;
        if (sinTipo && facturaTipo) body.factura_tipo = facturaTipo;
        api("/api/clientes/" + ficha.id, { method: "PUT", body, silent: true })
          .then((r) => {
            if (r?.cliente && state.caja?.cliente?.id === Number(ficha.id)) {
              if (sinCond && condId) {
                state.caja.cliente.condicion_pago_id = condId;
                ficha.condicion_pago_id = condId;
              }
              if (sinTipo && facturaTipo) {
                state.caja.cliente.factura_tipo = facturaTipo;
                ficha.factura_tipo = facturaTipo;
              }
            }
          })
          .catch(() => { /* no bloquear cobro */ });
      }
      cerrar(true);
      pintarCobrar();
    };
  });
}

function htmlClienteResumen() {
  const c = state.caja.cliente;
  if (!c) {
    return `<button type="button" class="btn secondary btn-cli-popup" data-act="abrir-cli">Elegir cliente…</button>`;
  }
  const letra = letraCbteDesdeTipo(state.caja.tipo_cbte || c.factura_tipo || "b");
  const condId = state.caja.condicion_pago_id || c.condicion_pago_id;
  if (c.mostrador) {
    return `<div class="cliente-elegido">
      <div>
        <strong>Mostrador · ${esc(c.nombre)}</strong>
        <br><small>${esc(c.cuit || "Sin CUIT")} · ${esc(etiquetaFacturaTipo(c.factura_tipo))} · ${textoPuntoVenta(c.rubro)}</small>
      </div>
      <button type="button" class="btn ghost" data-act="fc-mostrador">Editar datos</button>
      <button type="button" class="btn ghost" data-act="quitar-cli">Quitar</button>
    </div>`;
  }
  return `<div class="cliente-elegido">
    <div>
      <strong>${c.codigo ? esc(c.codigo) + " · " : ""}${esc(c.nombre)}</strong>
      <br><small>${esc(c.cuit || "")} · Factura <b>${esc(letra)}</b>${condId ? " · cond. #" + esc(String(condId)) : ""} · ${textoPuntoVenta(c.rubro)}</small>
    </div>
    <button type="button" class="btn ghost" data-act="abrir-cli">Cambiar</button>
    <button type="button" class="btn ghost" data-act="confirmar-cae">Condición / A-B-C</button>
  </div>`;
}

function htmlFacturarCaja() {
  if (state.caja.modo === "salida") return "";
  const f = state.caja.fiscal || "negro";
  const cli = state.caja.cliente;
  const remitoCli = f !== "blanco" && !!cli;
  const mostrador = !!cli?.mostrador;
  return `
    <div class="doc-opciones">
      <label class="cae-mini">
        <input type="checkbox" id="caja-cae" ${f === "blanco" && !mostrador ? "checked" : ""}>
        Factura con CAE
      </label>
      <button type="button" class="btn doc-opt ${mostrador ? "on" : ""}" data-act="fc-mostrador">FC Mostrador</button>
      <button type="button" class="btn doc-opt ${remitoCli ? "on" : ""}" data-act="remito-cli">Remito a cliente</button>
      <button type="button" class="btn doc-opt" data-act="presupuesto-cli">Presupuesto a cliente</button>
    </div>
    ${f === "blanco" ? `
      <div class="fiscal-blanco-row">
        ${htmlClienteResumen()}
        <p class="lead cae-aviso" style="margin:0">${mostrador
          ? `Se emite <b>Factura ${esc(letraCbteDesdeTipo(cli.factura_tipo))}</b> con CAE a ${esc(cli.nombre)} por <b>${esc(textoPuntoVenta(cli.rubro))}</b>. Los datos quedan solo en esta factura.`
          : cli
          ? `Se emite <b>Factura ${esc(letraCbteDesdeTipo(state.caja.tipo_cbte || cli.factura_tipo || "b"))}</b> a ${esc(cli.razon_social || cli.nombre)} por <b>${esc(textoPuntoVenta(cli.rubro))}</b>. Confirmá condición y letra al elegir el cliente.`
          : `Elegí el cliente: se abre un popup para confirmar condición y Factura A / B / C.`}</p>
        ${!cli ? `<button type="button" class="btn ghost btn-cli-popup" data-act="abrir-cli">Elegir cliente</button>` : ""}
      </div>
    ` : `
      <div class="fiscal-blanco-row">
        ${cli ? `<div class="cliente-elegido">
          <div>
            <strong>${cli.codigo ? esc(cli.codigo) + " · " : ""}${esc(cli.nombre)}</strong>
            <br><small>${esc(cli.cuit || "")}</small>
          </div>
          <button type="button" class="btn ghost" data-act="abrir-cli">Cambiar</button>
          <button type="button" class="btn ghost" data-act="quitar-cli">Quitar</button>
        </div>` : ""}
        <p class="lead" style="margin:0">Sale <b>Remito</b>${cli ? ` a nombre de <b>${esc(cli.nombre)}</b>` : " sin cliente (venta en negro)"}. Con <b>Presupuesto a cliente</b> sale un presupuesto${cli ? " con este cliente" : " con el cliente que elijas"}.</p>
      </div>`}
  `;
}

async function abrirModalFcMostrador() {
  const c = state.caja;
  if (!c) return;
  const prev = c.cliente?.mostrador ? c.cliente : {};
  let conds = c.condiciones || [];
  if (!conds.length) conds = (await api("/api/caja/condiciones").catch(() => ({ condiciones: [] }))).condiciones || [];
  const contado = conds.filter((x) => !esGeneraDeudaCond(x));
  const condSel = prev.condicion_pago_id || contado[0]?.id || "";
  const ivaOpts = [
    ["", "Elegí la condición…"],
    ["ri", "Responsable Inscripto · Factura A"],
    ["c", "Monotributo · Factura B"],
    ["exento", "IVA Exento · Factura B"],
    ["b", "Consumidor final · Factura B"],
  ];
  abrirModal(`
    <h2>FC Mostrador</h2>
    <p class="lead">Factura con CAE para un cliente esporádico. Estos datos salen en la factura y <b>no</b> se guardan en la base de clientes.</p>
    <form id="form-mostrador" class="grid form">
      <div class="field full"><label>Condición de IVA *</label>
        <select name="factura_tipo" required>
          ${ivaOpts.map(([v, l]) => `<option value="${v}" ${prev.factura_tipo === v ? "selected" : ""}>${l}</option>`).join("")}
        </select>
      </div>
      ${htmlCampoCuit(prev.cuit || "")}
      <div class="field full"><label>Razón social *</label>
        <input name="razon_social" value="${esc(prev.nombre || "")}" required autocomplete="off">
      </div>
      <div class="field full"><label>Domicilio *</label>
        <input name="direccion" value="${esc(prev.direccion || "")}" required autocomplete="off">
      </div>
      <div class="field"><label>Localidad</label><input name="localidad" value="${esc(prev.localidad || "")}" autocomplete="off"></div>
      <div class="field"><label>Provincia</label><input name="provincia" value="${esc(prev.provincia || "")}" autocomplete="off"></div>
      <div class="field"><label>Teléfono</label><input name="telefono" value="${esc(prev.telefono || "")}" autocomplete="off"></div>
      <div class="field"><label>Actividad</label>
        <select name="rubro">
          <option value="industrial" ${prev.rubro === "medicinal" ? "" : "selected"}>Industrial</option>
          <option value="medicinal" ${prev.rubro === "medicinal" ? "selected" : ""}>Medicinal</option>
        </select>
      </div>
      <div class="field full"><label>Condición de pago</label>
        <select name="condicion_pago_id">
          ${contado.map((x) => `<option value="${x.id}" ${String(x.id) === String(condSel) ? "selected" : ""}>${esc(x.nombre)}</option>`).join("") || `<option value="">Contado</option>`}
        </select>
        <small class="lead">FC Mostrador es de contado.</small>
      </div>
      <div class="field full"><button class="btn copper" type="submit">Usar estos datos</button></div>
    </form>`);
  const form = $("#form-mostrador");
  vincularPadronCuit(form);
  const syncCuit = () => {
    const cf = form.factura_tipo.value === "b";
    form.cuit.required = !cf;
    form.cuit.placeholder = cf ? "CUIT o DNI (opcional)" : "11 números";
  };
  form.factura_tipo.addEventListener("change", syncCuit);
  syncCuit();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(form).entries());
    const cuit = String(fd.cuit || "").replace(/\D/g, "");
    const iva = String(fd.factura_tipo || "");
    if (iva !== "b" && cuit.length !== 11) {
      toast("El CUIT tiene que tener 11 números.", true);
      form.cuit.focus();
      return;
    }
    if (cuit && ![7, 8, 11].includes(cuit.length)) {
      toast("Ingresá un CUIT de 11 números o un DNI.", true);
      form.cuit.focus();
      return;
    }
    const nombre = String(fd.razon_social || "").trim().toUpperCase();
    const direccion = String(fd.direccion || "").trim();
    if (!nombre || !direccion) {
      toast("Completá razón social y domicilio.", true);
      return;
    }
    const condId = fd.condicion_pago_id ? Number(fd.condicion_pago_id) : "";
    c.cliente = {
      id: null,
      mostrador: true,
      nombre,
      cuit,
      factura_tipo: iva,
      direccion,
      localidad: String(fd.localidad || "").trim(),
      provincia: String(fd.provincia || "").trim(),
      telefono: String(fd.telefono || "").trim(),
      rubro: fd.rubro === "medicinal" ? "medicinal" : "industrial",
      condicion_pago_id: condId || null,
    };
    c.nuevo = false;
    c.fiscal = "blanco";
    c.facturar = true;
    c.doc = "factura";
    c.tipo_cbte = cbteDesdeFacturaTipo(iva);
    c.cbte = c.tipo_cbte;
    c.condicion_pago_id = condId;
    if (c.medioPago === "cuenta_corriente") c.medioPago = "efectivo";
    cerrarModal();
    pintarCobrar();
    toast(`FC Mostrador a ${nombre}: revisá el ticket y tocá Grabar venta`);
  };
}

function precioAcetilenoKg() {
  const p = precioCaja("gas", "acetileno");
  return p ? Number(p.precio) || 0 : 0;
}

async function buscarTuboPorNumero(numero) {
  const n = String(numero || "").trim();
  if (!n) return null;
  const data = await api("/api/tubos?q=" + encodeURIComponent(n));
  const lista = data.tubos || [];
  const exact = lista.find((t) => String(t.numero).toLowerCase() === n.toLowerCase());
  return exact || lista[0] || null;
}

function abrirModalAltaAcetileno(onOk) {
  abrirModal(`
    <h2>Alta rápida · cilindro acetileno</h2>
    <p class="lead">Lo deja cargado en la base para usarlo en este cobro.</p>
    <form id="form-alta-ace" class="grid form">
      <div class="field"><label>Número de tubo</label><input name="numero" required autocomplete="off"></div>
      <div class="field"><label>Estado</label>
        <select name="estado">
          <option value="vacio">Vacío</option>
          <option value="cargado" selected>Cargado (lleno)</option>
        </select>
      </div>
      <div class="field"><label>Código artículo</label><input name="codigo" value="ACE" placeholder="ACE"></div>
      <div class="field"><label>Capacidad</label><input name="capacidad" placeholder="kg / m³"></div>
      <div class="field full"><button class="btn copper" type="submit">Registrar y usar</button></div>
    </form>`);
  $("#form-alta-ace").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      const r = await api("/api/tubos", {
        method: "POST",
        body: {
          numero: fd.numero,
          codigo: fd.codigo || "ACE",
          grupo: "ACETILENO",
          tipo_gas: "ACETILENO",
          descripcion: "ACETILENO",
          capacidad: fd.capacidad || "",
          estado: fd.estado === "vacio" ? "vacio" : "cargado",
          lote: fd.estado === "cargado" ? "ACE" : "",
          propiedad: "empresa",
        },
      });
      toast("Cilindro acetileno registrado");
      cerrarModal();
      if (typeof onOk === "function") onOk(r.tubo || { numero: fd.numero });
    } catch (err) { toast(err.message, true); }
  };
}

function abrirModalAcetileno() {
  const st = {
    paso: 1,
    esCliente: null,
    cliente: null,
    vacio: "",
    lleno: "",
    kilos: "",
  };
  const pu = precioAcetilenoKg();

  const render = () => {
    if (st.paso === 1) {
      abrirModal(`
        <h2>⚠ Acetileno · rotación</h2>
        <div class="aviso-ace">
          <p><strong>El acetileno trabaja por rotación.</strong></p>
          <p>Informá al cliente que su tubo tarda en cargarse: <b>alrededor de 2 meses</b>.</p>
          <ul>
            <li><b>Si es cliente:</b> se hace recambio (entrega un vacío y se lleva un lleno).</li>
            <li><b>Si no es cliente:</b> tiene que pagar por adelantado para mandarlo a cargar.</li>
          </ul>
        </div>
        <div class="toolbar ace-acciones">
          <button type="button" class="btn copper" id="ace-cont">Continuar</button>
        </div>`);
      $("#ace-cont").onclick = () => { st.paso = 2; render(); };
      return;
    }
    if (st.paso === 2) {
      abrirModal(`
        <h2>Acetileno · ¿es cliente?</h2>
        <p class="lead">Elegí cómo sigue el cobro.</p>
        <div class="ace-split">
          <button type="button" class="btn copper" id="ace-si">Sí, es cliente · recambio</button>
          <button type="button" class="btn secondary" id="ace-no">No es cliente · pago adelantado</button>
        </div>`);
      $("#ace-si").onclick = () => {
        st.esCliente = true;
        abrirModalClienteCobrar({
          titulo: "Cliente del acetileno",
          onPick: (cli) => {
            st.cliente = cli;
            st.paso = 3;
            cerrarModal();
            render();
          },
        });
      };
      $("#ace-no").onclick = () => {
        st.esCliente = false;
        st.paso = 4;
        render();
      };
      return;
    }
    if (st.paso === 3) {
      abrirModal(`
        <h2>Acetileno · tubos del recambio</h2>
        <p class="lead">Cliente: <b>${esc(st.cliente?.codigo ? st.cliente.codigo + " · " : "")}${esc(st.cliente?.nombre || "")}</b></p>
        <p class="lead">Tomá el número del <b>vacío que deja</b> y del <b>lleno que se lleva</b>. Tienen que estar en la base.</p>
        <div class="grid form">
          <div class="field"><label>Tubo vacío (deja)</label>
            <input id="ace-vacio" value="${esc(st.vacio)}" placeholder="Nº vacío" autocomplete="off">
          </div>
          <div class="field"><label>Tubo lleno (lleva)</label>
            <input id="ace-lleno" value="${esc(st.lleno)}" placeholder="Nº lleno" autocomplete="off">
          </div>
        </div>
        <div id="ace-tubo-msg" class="lead"></div>
        <div class="toolbar ace-acciones">
          <button type="button" class="btn ghost" id="ace-alta">＋ Registrar cilindro acetileno</button>
          <button type="button" class="btn copper" id="ace-tubos-ok">Continuar</button>
        </div>`);
      $("#ace-alta").onclick = () => {
        st.vacio = $("#ace-vacio")?.value || st.vacio;
        st.lleno = $("#ace-lleno")?.value || st.lleno;
        abrirModalAltaAcetileno((tubo) => {
          if (!st.vacio) st.vacio = tubo.numero || "";
          else if (!st.lleno) st.lleno = tubo.numero || "";
          render();
        });
      };
      $("#ace-tubos-ok").onclick = async () => {
        const vacio = ($("#ace-vacio")?.value || "").trim();
        const lleno = ($("#ace-lleno")?.value || "").trim();
        const msg = $("#ace-tubo-msg");
        if (!vacio || !lleno) {
          if (msg) msg.textContent = "Completá vacío y lleno.";
          return;
        }
        if (vacio.toLowerCase() === lleno.toLowerCase()) {
          if (msg) msg.textContent = "El vacío y el lleno no pueden ser el mismo número.";
          return;
        }
        try {
          const tV = await buscarTuboPorNumero(vacio);
          const tL = await buscarTuboPorNumero(lleno);
          if (!tV) {
            if (msg) msg.innerHTML = `El vacío <b>${esc(vacio)}</b> no está en la base. Registrate con el botón de alta.`;
            return;
          }
          if (!tL) {
            if (msg) msg.innerHTML = `El lleno <b>${esc(lleno)}</b> no está en la base. Registrate con el botón de alta.`;
            return;
          }
          st.vacio = tV.numero;
          st.lleno = tL.numero;
          st.paso = 4;
          render();
        } catch (err) { toast(err.message, true); }
      };
      return;
    }
    // paso 4: kilos + importe + grabar
    const kilos = parseMonto(st.kilos);
    const total = Number.isFinite(kilos) && kilos > 0 && pu > 0 ? Math.round(kilos * pu * 100) / 100 : 0;
    abrirModal(`
      <h2>Acetileno · kilos e importe</h2>
      <p class="lead">${st.esCliente
        ? `Recambio · vacío ${esc(st.vacio)} · lleno ${esc(st.lleno)} · ${esc(st.cliente?.nombre || "")}`
        : "No es cliente: cobrá por adelantado para mandar a cargar (tarda ~2 meses)."}</p>
      ${pu <= 0 ? `<div class="banner-fact">Falta el precio de acetileno en Configuración de caja.</div>` : ""}
      <div class="grid form">
        <div class="field"><label>Kilos cargados del cilindro lleno</label>
          <input id="ace-kg" inputmode="decimal" value="${esc(st.kilos)}" placeholder="Ej. 5,5" autofocus>
        </div>
        <div class="field"><label>Precio por kg</label>
          <input value="${esc(money(pu))}" disabled>
        </div>
        <div class="field full"><label>Importe a cobrar</label>
          <div class="ace-total" id="ace-total">${money(total)}</div>
        </div>
      </div>
      <div class="toolbar ace-acciones">
        <button type="button" class="btn copper" id="ace-grabar" ${total > 0 ? "" : "disabled"}>Cobrar y cerrar comprobante</button>
      </div>`);
    const recalc = () => {
      st.kilos = $("#ace-kg")?.value || "";
      const k = parseMonto(st.kilos);
      const t = Number.isFinite(k) && k > 0 && pu > 0 ? Math.round(k * pu * 100) / 100 : 0;
      const el = $("#ace-total");
      if (el) el.textContent = money(t);
      const btn = $("#ace-grabar");
      if (btn) btn.disabled = !(t > 0);
    };
    $("#ace-kg").oninput = recalc;
    $("#ace-grabar").onclick = async () => {
      recalc();
      const k = parseMonto(st.kilos);
      const t = Number.isFinite(k) && k > 0 && pu > 0 ? Math.round(k * pu * 100) / 100 : 0;
      if (!(t > 0)) { toast("Indicá los kilos", true); return; }
      if (!state.caja) return;
      const desc = st.esCliente
        ? `Acetileno ${fmtCantCaja(k)} kg · vacío ${st.vacio} · lleno ${st.lleno}`
        : `Acetileno ${fmtCantCaja(k)} kg · adelanto (no cliente)`;
      state.caja.modo = "gas";
      state.caja.gas = null;
      state.caja.items = [{
        tipo: "gas",
        gas: "acetileno",
        descripcion: desc,
        cantidad: k,
        precio: pu,
        total: t,
      }];
      state.caja.totalOverride = null;
      state.caja.cantidad = 1;
      if (st.esCliente && st.cliente) {
        aplicarClienteCaja(st.cliente);
        state.caja.fiscal = "blanco";
        state.caja.facturar = true;
        if (st.cliente.factura_tipo) state.caja.cbte = cbteDesdeFacturaTipo(st.cliente.factura_tipo);
      } else {
        state.caja.fiscal = "negro";
        state.caja.facturar = false;
        state.caja.cliente = null;
      }
      cerrarModal();
      try {
        await grabarCaja();
      } catch (err) { toast(err.message, true); }
    };
  };
  render();
}

function precioServicio(clave) {
  const p = (state.caja?.precios || []).find((x) => x.clave === clave);
  return p ? Number(p.precio) || 0 : 0;
}

function calcTotalOrdenServicio(form) {
  const cap = form.capacidad === "grande" ? "grande" : "chico";
  let total = 0;
  const lineas = [];
  if (form.ph) {
    const clave = cap === "grande" ? "serv:ph_grande" : "serv:ph_chico";
    const precio = precioServicio(clave);
    lineas.push({ desc: cap === "grande" ? "PH > 3 m³" : "PH ≤ 3 m³", precio });
    total += precio;
  }
  if (form.cambio_gas) {
    const clave = cap === "grande" ? "serv:cambio_gas_grande" : "serv:cambio_gas_chico";
    const precio = precioServicio(clave);
    lineas.push({ desc: cap === "grande" ? "Cambio de gas > 3 m³" : "Cambio de gas ≤ 3 m³", precio });
    total += precio;
  }
  if (form.robinete) {
    const precio = precioServicio("serv:robinete");
    lineas.push({ desc: "Cambio de robinete", precio });
    total += precio;
  }
  if (form.otro) {
    const precio = parseMonto(form.otro_monto) || 0;
    if (precio > 0) {
      lineas.push({ desc: form.detalle || "Otro", precio });
      total += precio;
    }
  }
  const extras = form.extras || [];
  const precios = (state.caja && state.caja.precios) || [];
  extras.forEach((clave) => {
    const p = precios.find((x) => x.clave === clave);
    if (!p) return;
    const precio = Number(p.precio) || 0;
    lineas.push({ desc: p.nombre || clave, precio });
    total += precio;
  });
  return { total: Math.round(total * 100) / 100, lineas, capacidad: cap };
}

function abrirModalOrdenServicio(opts = {}) {
  const embebido = !!opts.embebido;
  const st = {
    cliente: null,
    cliente_nombre: "",
    codigo_q: "",
    descripcion_item: "",
    capacidad: "",
    gas: "",
    tubo_numero: "",
    ph: false,
    cambio_gas: false,
    robinete: false,
    otro: false,
    deja_otro: false,
    deja_otro_txt: "",
    a_cuenta: "",
    detalle: "",
    otro_monto: "",
    telefono: "",
    direccion: "",
    facturar: false,
    medio_pago: "efectivo",
    paga_al_retirar: true,
    extras: [],
    alta: false,
  };

  const pintarTotal = () => {
    const { total, lineas } = calcTotalOrdenServicio(st);
    const box = $("#os-total-box");
    if (!box) return;
    box.innerHTML = `
      <ul class="os-lineas">${lineas.map((l) => `<li>${esc(l.desc)} · <b>${money(l.precio)}</b></li>`).join("") || "<li>Elegí un trabajo</li>"}</ul>
      <div class="ace-total">${money(total)}</div>
      <small class="lead">${st.paga_al_retirar
        ? "Queda por cobrar: se cobra cuando el cliente retira."
        : "Se cobra ahora al crear la orden."}
        La carga de gas e IVA de factura se suman aparte si corresponde.</small>`;
    const btn = $("#os-grabar");
    if (btn) btn.textContent = st.paga_al_retirar ? "Crear orden (paga al retirar)" : "Crear orden y cobrar ahora";
  };

  const leerForm = () => {
    st.cliente_nombre = $("#os-cli-nombre")?.value || st.cliente_nombre;
    st.codigo_q = $("#os-cli-cod")?.value || st.codigo_q;
    st.deja_otro_txt = $("#os-deja-otro-txt")?.value || "";
    st.descripcion_item = ($("#os-desc")?.value || "").trim() || st.deja_otro_txt || st.descripcion_item;
    st.capacidad = $("#os-cap")?.value || st.capacidad;
    st.gas = $("#os-gas")?.value || st.gas;
    st.tubo_numero = $("#os-tubo")?.value || st.tubo_numero;
    st.ph = !!$("#os-ph")?.checked;
    st.cambio_gas = !!$("#os-cambio")?.checked;
    st.robinete = !!$("#os-rob")?.checked;
    st.otro = !!$("#os-otro")?.checked;
    st.deja_otro = !!(st.deja_otro_txt || "").trim();
    st.a_cuenta = $("#os-a-cuenta")?.value || "";
    st.extras = [...document.querySelectorAll("[data-os-extra]:checked")].map((el) => el.dataset.osExtra);
    st.detalle = $("#os-detalle")?.value || "";
    st.otro_monto = $("#os-otro-monto")?.value || "";
    st.telefono = $("#os-tel")?.value || st.telefono;
    st.direccion = $("#os-dir")?.value || st.direccion;
    st.medio_pago = $("#os-medio")?.value || "efectivo";
    const pago = document.querySelector('input[name="os-pago"]:checked');
    st.paga_al_retirar = !pago || pago.value === "retirar";
  };

  const mostrar = (html) => {
    if (embebido) {
      app().innerHTML = html;
    } else {
      abrirModal(html);
    }
  };

  const render = () => {
    const gasesCaja = ((state.caja && state.caja.precios) || []).filter((p) => p.tipo === "gas");
    mostrar(`
      ${embebido ? `<h1>Nueva orden de servicio</h1>` : `<h2>Nueva orden de servicio</h2>`}
      <p class="lead">Cuando el cliente deja algo en la empresa (tubo, regulador u otra pieza). Primero el <b>código</b>; <b>F4</b> abre la búsqueda.</p>
      <div class="os-alta card">
        <h3>1. Cliente</h3>
        <div class="grid form os-form">
          <div class="field full">
            <label>Código de cliente</label>
            <div class="os-cli-row fac-codigo-row">
              <input id="os-cli-cod" class="fac-big-input" value="${esc(st.codigo_q)}" placeholder="Código… Enter confirma" autocomplete="off">
              <button type="button" class="btn secondary" id="os-f4">F4 Buscar</button>
            </div>
            <p class="lead" style="margin:6px 0 0">Enter con el código · F4 busca por código, nombre o CUIT.</p>
            ${st.cliente ? `<p class="lead" style="margin:8px 0 0">Ficha: <b>${esc(st.cliente.codigo ? st.cliente.codigo + " · " : "")}${esc(st.cliente.nombre)}</b>${st.telefono ? " · " + esc(st.telefono) : ""}</p>` : ""}
          </div>
          ${st.alta || !st.cliente ? `
          <div class="field"><label>Nombre *</label><input id="os-cli-nombre" value="${esc(st.cliente_nombre)}" placeholder="Si no hay ficha" autocomplete="off"></div>
          <div class="field"><label>Teléfono *</label><input id="os-tel" value="${esc(st.telefono)}" inputmode="tel" placeholder="Para avisar cuando esté listo"></div>
          <div class="field full"><label>Dirección (opcional)</label><input id="os-dir" value="${esc(st.direccion)}" placeholder="Domicilio"></div>
          <div class="field full"><button type="button" class="btn ghost" id="os-nuevo-cli">Usar como cliente sin ficha</button></div>
          ` : `
          <div class="field"><label>Teléfono</label><input id="os-tel" value="${esc(st.telefono)}" inputmode="tel" placeholder="Para avisar cuando esté listo"></div>
          <input type="hidden" id="os-cli-nombre" value="${esc(st.cliente_nombre)}">
          <input type="hidden" id="os-dir" value="${esc(st.direccion)}">
          `}
        </div>
      </div>
      <div class="os-alta card">
        <h3>2. Qué deja en la empresa</h3>
        <p class="lead" style="margin-top:0">Mayoría tubos; también reguladores u otras piezas.</p>
        <div class="grid form os-form">
          <div class="field full">
            <label>Qué deja *</label>
            <input id="os-deja-otro-txt" value="${esc(st.deja_otro_txt || st.descripcion_item)}" placeholder="Ej. tubo de oxígeno, 2 reguladores, válvula…" autocomplete="off">
          </div>
          <div class="field"><label>Nº de tubo (si aplica)</label>
            <input id="os-tubo" value="${esc(st.tubo_numero)}" placeholder="Opcional" autocomplete="off">
          </div>
          <div class="field"><label>Gas (si aplica)</label>
            <select id="os-gas">
              <option value="">—</option>
              ${gasesCaja.map((p) => `<option value="${esc(p.nombre || p.gas)}" ${st.gas === (p.nombre || p.gas) ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label>Capacidad (si aplica)</label>
            <input id="os-cap" value="${esc(st.capacidad)}" placeholder="Ej. 10 m³" autocomplete="off">
          </div>
          <div class="field"><label>Plata a cuenta</label>
            <input id="os-a-cuenta" inputmode="decimal" value="${esc(st.a_cuenta)}" placeholder="0">
          </div>
          <div class="field full"><label>Nota (opcional)</label>
            <input id="os-desc" value="${esc(st.descripcion_item && st.deja_otro_txt ? st.descripcion_item : "")}" placeholder="Observación interna">
          </div>
        </div>
      </div>
      <div class="os-alta card">
        <h3>3. Trabajo (si ya se sabe)</h3>
        <p class="lead" style="margin-top:0">Los trabajos y precios se editan en <a href="#/caja/config">Caja → Configuración</a>.</p>
        <div class="os-checks">
          ${(() => {
            const servs = ((state.caja && state.caja.precios) || []).filter((p) => p.tipo === "servicio");
            const tienePh = servs.some((p) => p.clave === "serv:ph_chico" || p.clave === "serv:ph_grande");
            const tieneCambio = servs.some((p) => p.clave === "serv:cambio_gas_chico" || p.clave === "serv:cambio_gas_grande");
            const tieneRob = servs.some((p) => p.clave === "serv:robinete");
            const extras = servs.filter((p) => !["serv:robinete", "serv:ph_chico", "serv:ph_grande", "serv:cambio_gas_chico", "serv:cambio_gas_grande"].includes(p.clave));
            const bits = [];
            if (tienePh) bits.push(`<label class="check-inline"><input type="checkbox" id="os-ph" ${st.ph ? "checked" : ""}> Prueba hidráulica (PH) · ${money(precioServicio(/>\s*3|grande/i.test(st.capacidad) ? "serv:ph_grande" : "serv:ph_chico"))}</label>`);
            if (tieneCambio) bits.push(`<label class="check-inline"><input type="checkbox" id="os-cambio" ${st.cambio_gas ? "checked" : ""}> Cambio de gas · ${money(precioServicio(/>\s*3|grande/i.test(st.capacidad) ? "serv:cambio_gas_grande" : "serv:cambio_gas_chico"))}</label>`);
            if (tieneRob) bits.push(`<label class="check-inline"><input type="checkbox" id="os-rob" ${st.robinete ? "checked" : ""}> Cambio de robinete · ${money(precioServicio("serv:robinete"))}</label>`);
            extras.forEach((p) => bits.push(`<label class="check-inline"><input type="checkbox" data-os-extra="${esc(p.clave)}" ${st.extras.includes(p.clave) ? "checked" : ""}> ${esc(p.nombre)} · ${money(p.precio)}</label>`));
            bits.push(`<label class="check-inline"><input type="checkbox" id="os-otro" ${st.otro ? "checked" : ""}> Otro trabajo (monto libre)</label>`);
            return bits.join("") || `<p class="empty">No hay trabajos. Agregálos en Configuración de caja.</p>`;
          })()}
        </div>
        <div class="field full" id="os-otro-wrap" ${st.otro ? "" : "hidden"} style="margin-top:10px">
          <label>Detalle / importe otro trabajo</label>
          <div class="grid two">
            <input id="os-detalle" value="${esc(st.detalle)}" placeholder="Descripción">
            <input id="os-otro-monto" inputmode="decimal" value="${esc(st.otro_monto)}" placeholder="Monto">
          </div>
        </div>
        <div class="grid form" style="margin-top:12px">
          <div class="field full">
            <label>¿Cuándo paga el trabajo?</label>
            <div class="os-pago-modo">
              <label class="check-inline"><input type="radio" name="os-pago" value="retirar" ${st.paga_al_retirar ? "checked" : ""}> Paga cuando retira</label>
              <label class="check-inline"><input type="radio" name="os-pago" value="ahora" ${st.paga_al_retirar ? "" : "checked"}> Cobrar ahora</label>
            </div>
          </div>
          <div class="field"><label>Medio de pago</label>
            <select id="os-medio">
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
        </div>
        <div class="field full" id="os-total-box"></div>
      </div>
      <div class="toolbar ace-acciones">
        <a class="btn ghost" href="#/ordenes-servicio${embebido ? "?vista=historial" : ""}">${embebido ? "← Historial" : "Ver órdenes"}</a>
        <button type="button" class="btn copper" id="os-grabar">${st.paga_al_retirar ? "Crear orden" : "Crear orden y cobrar ahora"}</button>
      </div>
      ${embebido ? `<p class="lead" style="margin-top:12px"><a href="#/ordenes-servicio">← Órdenes de servicio</a></p>` : ""}`);
    const bindCalc = () => {
      leerForm();
      const ow = $("#os-otro-wrap");
      if (ow) ow.hidden = !st.otro;
      pintarTotal();
    };
    document.querySelectorAll("[data-os-extra]").forEach((el) => {
      el.addEventListener("change", bindCalc);
    });
    ["os-cap", "os-ph", "os-cambio", "os-rob", "os-otro", "os-otro-monto", "os-detalle", "os-medio", "os-a-cuenta", "os-deja-otro-txt", "os-desc"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", bindCalc);
      if (el) el.addEventListener("input", bindCalc);
    });
    document.querySelectorAll('input[name="os-pago"]').forEach((el) => {
      el.addEventListener("change", bindCalc);
    });
    const aplicarCli = (cli) => {
      st.cliente = cli;
      st.alta = false;
      st.cliente_nombre = cli.nombre || st.cliente_nombre;
      st.telefono = cli.telefono || st.telefono || "";
      st.direccion = cli.direccion || st.direccion || "";
      st.codigo_q = cli.codigo || st.codigo_q;
      if (cli.factura_tipo && cli.factura_tipo !== "x") st.facturar = true;
      render();
    };
    const buscarPorCodigo = async () => {
      leerForm();
      const q = String(st.codigo_q || "").trim();
      if (!q) { toast("Poné el código o apretá F4", true); return; }
      try {
        const res = await api("/api/clientes?campo=codigo&q=" + encodeURIComponent(q));
        const hit = elegirClientePorCodigo(res.clientes, q);
        if (hit.cli) { aplicarCli(hit.cli); toast("Cliente encontrado"); return; }
        toast(hit.error || "No hay cliente con ese código. F4 para buscar.", true);
      } catch (err) { toast(err.message, true); }
    };
    const abrirF4 = () => {
      leerForm();
      abrirF4ClienteReparto((cli) => aplicarCli(cli));
    };
    $("#os-f4").onclick = abrirF4;
    $("#os-cli-cod")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        buscarPorCodigo();
      } else if (ev.key === "F4") {
        ev.preventDefault();
        abrirF4();
      }
    });
    if (state._osF4Handler) document.removeEventListener("keydown", state._osF4Handler);
    state._osF4Handler = (ev) => {
      if (ev.key !== "F4") return;
      if (!document.getElementById("os-cli-cod")) return;
      if (document.querySelector(".modal-back.fac-f4-back")) return;
      ev.preventDefault();
      abrirF4();
    };
    document.addEventListener("keydown", state._osF4Handler);
    const btnNuevo = $("#os-nuevo-cli");
    if (btnNuevo) {
      btnNuevo.onclick = () => {
        leerForm();
        st.alta = true;
        st.cliente = null;
        render();
        $("#os-cli-nombre")?.focus();
      };
    }
    pintarTotal();
    $("#os-cli-cod")?.focus();
    $("#os-grabar").onclick = async () => {
      leerForm();
      st.deja_otro = true;
      st.deja_otro_txt = ($("#os-deja-otro-txt")?.value || "").trim();
      const deja = st.deja_otro_txt || st.descripcion_item;
      if (!st.cliente && !st.cliente_nombre.trim()) { toast("Poné el código (Enter) o F4 para buscar el cliente", true); return; }
      if (!st.cliente_nombre.trim()) { toast("Indicá el nombre del cliente", true); return; }
      if (!st.telefono.trim()) { toast("Falta el teléfono", true); return; }
      if (!deja) { toast("Indicá qué deja el cliente", true); return; }
      const trabajos = [];
      if (st.ph) trabajos.push("ph");
      if (st.cambio_gas) trabajos.push("cambio_gas");
      if (st.otro) trabajos.push("otro");
      try {
        if (st.alta && !st.cliente) {
          const creado = await api("/api/caja/clientes-rapido", {
            method: "POST",
            body: { nombre: st.cliente_nombre.trim(), telefono: st.telefono, direccion: st.direccion },
          });
          st.cliente = creado.cliente;
        }
        const r = await api("/api/caja/ordenes-servicio", {
          method: "POST",
          body: {
            cliente_id: st.cliente?.id || null,
            cliente_nombre: st.cliente_nombre.trim(),
            cliente_telefono: st.telefono,
            cliente_direccion: st.direccion,
            cliente_cuit: st.cliente?.cuit || "",
            descripcion_item: deja,
            gas: st.gas,
            tubo_numero: st.tubo_numero,
            capacidad_txt: st.capacidad,
            capacidad: /grande|>\s*3/i.test(st.capacidad) ? "grande" : "chico",
            deja_otro: deja,
            a_cuenta: st.a_cuenta,
            trabajos,
            robinete: st.robinete,
            servicios: st.extras || [],
            detalle: st.detalle || ($("#os-desc")?.value || "").trim(),
            otro_monto: st.otro_monto,
            facturar: st.facturar,
            medio_pago: st.medio_pago,
            cobrar: !st.paga_al_retirar,
          },
        });
        if (state._osF4Handler) {
          document.removeEventListener("keydown", state._osF4Handler);
          state._osF4Handler = null;
        }
        if (!embebido) cerrarModal();
        const oid = r.orden?.id;
        actualizarBadgeOrdenesServicio();
        if (st.paga_al_retirar) {
          toast(`Orden #${oid} creada · paga cuando retira`);
        } else {
          toast(`Orden #${oid} creada` + (r.venta_id ? ` · cobro #${r.venta_id}` : ""));
        }
        if (oid) location.hash = "#/ordenes-servicio/" + oid + "/imprimir";
        else if (embebido) location.hash = "#/ordenes-servicio?vista=historial";
        else if (state.caja) await vistaCobrar();
      } catch (err) { toast(err.message, true); }
    };
  };
  // Asegurar precios cargados
  (async () => {
    if (!state.caja?.precios?.length) {
      try {
        const data = await api("/api/caja/ventas");
        if (!state.caja) state.caja = cajaInicial();
        state.caja.precios = data.precios || [];
      } catch (_) { /* ok */ }
    }
    render();
  })();
}

function etiquetaEstadoOs(e) {
  const m = {
    pendiente: "Pendiente",
    en_proceso: "En proceso",
    listo: "Listo",
    entregado: "Entregado",
    cancelado: "Cancelado",
  };
  return m[e] || e || "—";
}

async function vistaOrdenesServicio(params) {
  setNav("ordenes-servicio");
  actualizarBadgeOrdenesServicio();
  if (!puede("admin", "cobrador", "despacho", "reparto")) {
    app().innerHTML = `<p class="empty">Sin permiso.</p>`;
    return;
  }
  const vista = params.get("vista") || "";
  if (vista === "nueva") {
    if (!puede("admin", "cobrador")) {
      app().innerHTML = `<p class="empty">Sin permiso para crear órdenes.</p>`;
      return;
    }
    if (!state.caja) state.caja = cajaInicial();
    abrirModalOrdenServicio({ embebido: true });
    return;
  }
  if (vista !== "historial") {
    app().innerHTML = `
      <h1>🔧 Órdenes de servicio</h1>
      <p class="lead">Prueba hidráulica, cambio de gas y robinete.</p>
      <div class="grid form envios-hub">
        ${puede("admin", "cobrador") ? `
        <a class="card envio-pick despacho" href="#/ordenes-servicio?vista=nueva">
          <strong>Generar nueva orden de servicio</strong>
          <p class="lead">Cargar el trabajo que deja el cliente</p>
        </a>` : ""}
        <a class="card envio-pick recepcion" href="#/ordenes-servicio?vista=historial">
          <strong>Historial</strong>
          <p class="lead">Órdenes abiertas, listas y entregadas</p>
        </a>
      </div>
      <p class="lead" style="margin-top:12px"><a href="#/cobrar">← Cobrar</a></p>`;
    return;
  }
  const estado = params.get("estado") || "abiertas";
  const q = params.get("q") || "";
  const qs = new URLSearchParams();
  if (estado) qs.set("estado", estado);
  if (q) qs.set("q", q);
  const data = await api("/api/caja/ordenes-servicio?" + qs.toString());
  const ordenes = data.ordenes || [];
  app().innerHTML = `
    <h1>Historial de órdenes</h1>
    <p class="lead">Prueba hidráulica, cambio de gas y robinete. Informá al cliente ~2 días según el trabajo.</p>
    <div class="toolbar">
      <a class="btn ghost" href="#/ordenes-servicio">← Volver</a>
      ${puede("admin", "cobrador") ? `<a class="btn copper" href="#/ordenes-servicio?vista=nueva">＋ Nueva orden</a>` : ""}
      <a class="btn ${estado === "abiertas" ? "" : "secondary"}" href="#/ordenes-servicio?vista=historial&amp;estado=abiertas">Abiertas</a>
      <a class="btn ${estado === "pendiente" ? "" : "secondary"}" href="#/ordenes-servicio?vista=historial&amp;estado=pendiente">Pendientes</a>
      <a class="btn ${estado === "listo" ? "" : "secondary"}" href="#/ordenes-servicio?vista=historial&amp;estado=listo">Listas</a>
      <a class="btn ${estado === "entregado" ? "" : "secondary"}" href="#/ordenes-servicio?vista=historial&amp;estado=entregado">Entregadas</a>
      <a class="btn ${!estado || estado === "todas" ? "" : "ghost"}" href="#/ordenes-servicio?vista=historial&amp;estado=todas">Todas</a>
    </div>
    <form id="f-os-q" class="toolbar" style="margin-top:8px">
      <div class="field" style="flex:1"><label>Buscar</label><input name="q" value="${esc(q)}" placeholder="Cliente, teléfono o nº de orden"></div>
      <button class="btn" type="submit">Buscar</button>
    </form>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Nº</th><th>Fecha</th><th>Cliente</th><th>Deja</th><th>Trabajo</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          ${ordenes.map((o) => {
            const porCobrar = !o.venta_id && Number(o.total) > 0 && o.estado !== "cancelado";
            return `
            <tr>
              <td class="mono"><b>#${o.id}</b></td>
              <td class="mono">${esc(fmtFecha(o.fecha))} ${esc(o.hora || "")}</td>
              <td>
                <strong>${esc(o.cliente_nombre)}</strong>
                <br><small>${esc(o.cliente_telefono || "")}${o.cliente_direccion ? " · " + esc(o.cliente_direccion) : ""}</small>
              </td>
              <td>${esc(o.descripcion_item)}</td>
              <td><small>${esc(String(o.trabajo || "").replace(/,/g, " · "))}${o.capacidad ? " · " + (o.capacidad === "grande" ? ">3 m³" : "≤3 m³") : ""}</small></td>
              <td class="mono">${money(o.total)}</td>
              <td>${porCobrar
                ? `<span class="badge badge-por-cobrar">Paga al retirar</span>`
                : (o.venta_id ? `<span class="badge">Cobrado</span>` : "—")}</td>
              <td><span class="badge">${esc(etiquetaEstadoOs(o.estado))}</span></td>
              <td class="actions">
                <a class="btn secondary" href="#/ordenes-servicio/${o.id}/imprimir">📄 PDF</a>
                ${porCobrar && puede("admin", "cobrador")
                  ? `<button type="button" class="btn copper" data-os-cobrar="${o.id}">Cobrar al retirar</button>`
                  : ""}
                <select data-os-estado="${o.id}" title="Cambiar estado">
                  ${["pendiente", "en_proceso", "listo", "entregado", "cancelado"].map((e) =>
                    `<option value="${e}" ${o.estado === e ? "selected" : ""}>${esc(etiquetaEstadoOs(e))}</option>`
                  ).join("")}
                </select>
              </td>
            </tr>`;
          }).join("") || `<tr><td colspan="9" class="empty">No hay órdenes con ese filtro.</td></tr>`}
        </tbody>
      </table>
    </div>
    <p class="lead" style="margin-top:12px"><a href="#/envios/planta">← Envíos planta</a> · <a href="#/envios/cliente">Envíos cliente</a> · <a href="#/cobrar">Cobrar</a></p>`;
  $("#f-os-q").onsubmit = (e) => {
    e.preventDefault();
    const qq = new FormData(e.target).get("q") || "";
    location.hash = "#/ordenes-servicio?vista=historial&estado=" + encodeURIComponent(estado) + (qq ? "&q=" + encodeURIComponent(qq) : "");
  };
  app().querySelectorAll("[data-os-estado]").forEach((sel) => {
    sel.onchange = async () => {
      try {
        await api("/api/caja/ordenes-servicio/" + sel.dataset.osEstado, {
          method: "PUT",
          body: { estado: sel.value },
        });
        toast("Estado actualizado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  app().querySelectorAll("[data-os-cobrar]").forEach((btn) => {
    btn.onclick = () => abrirModalCobrarOrdenServicio(Number(btn.dataset.osCobrar), ordenes);
  });
}

function itemsDeOrdenServicio(o) {
  const items = Array.isArray(o.items) ? o.items : [];
  if (items.length) {
    return items.map((it) => ({
      cantidad: Number(it.cantidad || 1),
      codigo: it.clave || "",
      descripcion: it.descripcion || "",
      precio_unitario: it.precio != null ? it.precio : it.precio_unitario,
      subtotal: it.total != null ? it.total : it.subtotal,
    }));
  }
  const trabajo = String(o.trabajo || "").replace(/,/g, " · ");
  const cap = o.capacidad === "grande" ? ">3 m³" : (o.capacidad ? "≤3 m³" : "");
  const desc = [o.descripcion_item, trabajo, cap, o.detalle].filter(Boolean).join(" · ");
  return [{
    cantidad: 1,
    codigo: "",
    descripcion: desc || "Orden de servicio",
    precio_unitario: o.total,
    subtotal: o.total,
  }];
}

async function vistaOrdenServicioImprimir(id) {
  setNav("ordenes-servicio");
  const data = await api("/api/caja/ordenes-servicio/" + id);
  const o = data.orden || {};
  const cfg = state.config || {};
  const items = itemsDeOrdenServicio(o);
  const nro = "OS-" + String(o.id).padStart(8, "0");
  const nomArchivo = `Orden_de_servicio_${o.id}`;
  document.title = nomArchivo;
  const pago = o.venta_id
    ? "COBRADO"
    : (Number(o.total) > 0 ? "PAGA AL RETIRAR" : "SIN CARGO");
  const obsExtra = [
    o.detalle ? `Detalle: ${o.detalle}` : "",
    `Estado: ${etiquetaEstadoOs(o.estado)}`,
    o.observaciones ? `Obs.: ${o.observaciones}` : "",
  ].filter(Boolean).join(" · ");
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn copper" id="btn-print-os">🖨 Imprimir / Guardar PDF</button>
      <button type="button" class="btn secondary" id="btn-dl-os">⬇ Descargar</button>
      <button type="button" class="btn ghost" id="btn-volver-os">← Volver</button>
      <a class="btn ghost" href="#/ordenes-servicio?vista=historial">Historial</a>
    </div>
    ${htmlDocGn({
      artId: "art-os-print",
      cfg,
      tipo: "orden_servicio",
      titulo: "ORDEN DE SERVICIO",
      letra: "OS",
      numero: nro,
      fechaTxt: `${fmtFecha(o.fecha)}${o.hora ? " " + o.hora : ""}`,
      fechaIso: o.fecha,
      cliente: {
        nombre: o.cliente_nombre,
        cuit: o.cliente_cuit,
        direccion: o.cliente_direccion,
        telefono: o.cliente_telefono,
        factura_tipo: "cf",
        rubro: o.cliente_rubro || "",
      },
      items,
      total: o.total,
      condicion: pago,
      obs: obsExtra,
      modo: "factura",
      medio: o.venta_id ? "efectivo" : "",
    })}
    <p class="lead no-print">Para PDF: <b>Imprimir</b> → «Guardar como PDF». Márgenes: <b>Predeterminados</b>.</p>`;
  $("#btn-print-os").onclick = () => imprimirDocumentoGn();
  $("#btn-dl-os").onclick = () => descargarArticuloPrint("#art-os-print", nomArchivo);
  $("#btn-volver-os").onclick = () => {
    location.hash = "#/ordenes-servicio?vista=historial";
  };
}

function abrirModalCobrarOrdenServicio(oid, lista) {
  const o = (lista || []).find((x) => Number(x.id) === Number(oid));
  if (!o) return toast("Orden no encontrada", true);
  abrirModal(`
    <h2>Cobrar al retirar · OS #${o.id}</h2>
    <p class="lead"><b>${esc(o.cliente_nombre)}</b> · ${esc(o.descripcion_item)}</p>
    <p class="ace-total" style="margin:8px 0">${money(o.total)}</p>
    <div class="grid form">
      <div class="field"><label>Medio de pago</label>
        <select id="os-cob-medio">
          <option value="efectivo">Efectivo</option>
          <option value="transferencia">Transferencia</option>
          <option value="tarjeta">Tarjeta</option>
          <option value="cheque">Cheque</option>
        </select>
      </div>
      <div class="field full">
        <div class="os-checks">
          <label class="check-inline"><input type="checkbox" id="os-cob-fc" ${Number(o.facturar) ? "checked" : ""}> Quiere factura (FC)</label>
        </div>
      </div>
    </div>
    <div class="toolbar ace-acciones">
      <button type="button" class="btn copper" id="os-cob-ok">Cobrar y marcar entregado</button>
    </div>`);
  $("#os-cob-ok").onclick = async () => {
    try {
      const r = await api("/api/caja/ordenes-servicio/" + oid + "/cobrar", {
        method: "POST",
        body: {
          medio_pago: $("#os-cob-medio")?.value || "efectivo",
          facturar: !!$("#os-cob-fc")?.checked,
          estado: "entregado",
        },
      });
      cerrarModal();
      toast(`OS #${oid} cobrada` + (r.venta_id ? ` · venta #${r.venta_id}` : ""));
      route();
    } catch (err) { toast(err.message, true); }
  };
}

function abrirModalClienteCobrar(opts = {}) {
  const onPick = typeof opts.onPick === "function" ? opts.onPick : null;
  const titulo = opts.titulo || "Elegir cliente";
  let modo = opts.modo === "nombre" ? "nombre" : (opts.modo === "cuit" ? "cuit" : "codigo");
  const labelModo = () => (modo === "nombre" ? "Nombre" : modo === "cuit" ? "CUIT" : "Código");
  const phModo = () => (modo === "nombre" ? "Nombre del cliente…" : modo === "cuit" ? "XX-XXXXXXXX-X" : "Código del cliente…");
  const confirmarCae = opts.confirmarFactura === true
    || (state.caja && (state.caja.fiscal === "blanco" || state.caja.facturar));
  abrirModal(`
    <h2>${esc(titulo)}</h2>
    <p class="lead">Buscá por <b>código</b>, <b>nombre</b> o <b>CUIT</b>.${confirmarCae ? " Después confirmás condición y Factura A / B / C." : ""}</p>
    <div class="fiscal-switch" id="m-cli-modos">
      <button type="button" class="btn big-soft ${modo === "codigo" ? "on" : ""}" data-cli-modo="codigo">Por código</button>
      <button type="button" class="btn big-soft ${modo === "nombre" ? "on" : ""}" data-cli-modo="nombre">Por nombre</button>
      <button type="button" class="btn big-soft ${modo === "cuit" ? "on" : ""}" data-cli-modo="cuit">Por CUIT</button>
    </div>
    <div class="field"><label id="m-cli-label">${labelModo()}</label>
      <input id="m-cli-q" type="search" inputmode="${modo === "cuit" ? "numeric" : "search"}" placeholder="${phModo()}" autocomplete="off" autofocus>
    </div>
    <div id="m-cli-res" class="cli-popup-lista"></div>
    <details class="cli-nuevo-det">
      <summary>Cliente nuevo</summary>
      <form id="m-cli-nuevo" class="grid form" style="margin-top:8px">
        ${htmlCamposCliente({})}
        <div class="field full"><button class="btn copper" type="submit">Crear y elegir</button></div>
      </form>
    </details>`);
  const elegir = async (cli) => {
    if (!cli) return;
    if (onPick) {
      onPick(cli);
      return;
    }
    if (confirmarCae) {
      cerrarModal();
      await confirmarClienteCajaParaCae(cli);
      return;
    }
    aplicarClienteCaja(cli);
    cerrarModal();
    pintarCobrar();
  };
  const pintarLista = (lista) => {
    const box = $("#m-cli-res");
    if (!box) return;
    box.innerHTML = (lista || []).slice(0, 12).map((cli) => `
      <button type="button" class="btn big-soft cli-pick" data-id="${cli.id}">
        <strong>${cli.codigo ? esc(cli.codigo) + " · " : ""}${esc(cli.nombre)}</strong>
        <small>${esc(cli.cuit || "—")}${cli.factura_tipo ? " · " + esc(etiquetaFacturaTipo(cli.factura_tipo)) : ""}</small>
      </button>`).join("") || `<p class="empty">Sin coincidencias. Creá un cliente nuevo abajo.</p>`;
    box.querySelectorAll(".cli-pick").forEach((btn) => {
      btn.onclick = () => {
        const cli = (lista || []).find((x) => String(x.id) === String(btn.dataset.id));
        elegir(cli).catch((e) => toast(e.message, true));
      };
    });
  };
  let timer;
  const buscar = async () => {
    const s = ($("#m-cli-q")?.value || "").trim();
    if (s.length < 1) {
      const box = $("#m-cli-res");
      if (box) {
        box.innerHTML = `<p class="empty">${modo === "nombre" ? "Escribí el nombre." : modo === "cuit" ? "Escribí el CUIT." : "Escribí el código."}</p>`;
      }
      return;
    }
    try {
      const qs = new URLSearchParams();
      if (modo === "cuit") {
        qs.set("cuit", s.replace(/\D/g, ""));
        qs.set("modo", "cuit");
      } else {
        qs.set("modo", modo);
        qs.set("q", s);
      }
      const res = await api("/api/clientes?" + qs.toString());
      pintarLista(res.clientes || []);
    } catch (err) { toast(err.message, true); }
  };
  document.querySelectorAll("[data-cli-modo]").forEach((b) => {
    b.onclick = () => {
      modo = b.dataset.cliModo === "nombre" ? "nombre" : (b.dataset.cliModo === "cuit" ? "cuit" : "codigo");
      document.querySelectorAll("[data-cli-modo]").forEach((x) => x.classList.toggle("on", x.dataset.cliModo === modo));
      const lab = $("#m-cli-label");
      const inp = $("#m-cli-q");
      if (lab) lab.textContent = labelModo();
      if (inp) {
        inp.placeholder = phModo();
        inp.inputMode = modo === "cuit" ? "numeric" : "search";
        inp.focus();
      }
      buscar();
    };
  });
  $("#m-cli-q").oninput = () => { clearTimeout(timer); timer = setTimeout(buscar, 180); };
  pintarLista(state.caja?.recientes || []);
  vincularFichaCliente($("#m-cli-nuevo"));
  $("#m-cli-nuevo").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      const r = await api("/api/clientes", { method: "POST", body });
      toast("Cliente creado");
      await elegir(r.cliente);
    } catch (err) { toast(err.message, true); }
  };
}

function htmlTicket() {
  const items = state.caja.items || [];
  if (!items.length) {
    return `<p class="lead caja-hint">Sumá cada gas al ticket. Un argón y un oxígeno salen en el mismo cobro.</p>`;
  }
  return `<div class="ticket-caja">
    <p class="caja-label">Ticket</p>
    ${items.map((it, i) => `<div class="ticket-line">
      <span>${esc(it.descripcion)}</span>
      <input class="tk-input" data-tk="cant" data-i="${i}" inputmode="decimal" value="${esc(fmtCantCaja(it.cantidad))}" aria-label="Cantidad">
      <span class="tk-x">×</span>
      <input class="tk-input" data-tk="pu" data-i="${i}" inputmode="decimal" value="${esc(fmtCantCaja(it.precio))}" aria-label="Precio unitario">
      <strong data-tk-tot="${i}">${money(it.total)}</strong>
      <button type="button" class="btn ghost" data-act="quitar-item" data-i="${i}">Quitar</button>
    </div>`).join("")}
  </div>`;
}

function lineaDesdeSeleccion() {
  const c = state.caja;
  if (!c || (c.modo !== "gas" && c.modo !== "regulador") || !c.gas) return null;
  const p = precioCaja(c.modo, c.gas);
  if (!p || Number(p.precio) <= 0) {
    toast("Falta el precio de ese gas", true);
    return null;
  }
  const cant = Number(c.cantidad) || 1;
  const min = c.modo === "gas" ? cargaMinimaGas(c.gas) : 0;
  const usaMin = c.modo === "gas" && cant > 0 && cant < 1 && min > 0
    && (c.precioOverride == null || String(c.precioOverride).trim() === "");
  const total = usaMin ? min : Math.round(cant * (precioSelCaja() || Number(p.precio)) * 100) / 100;
  const pu = usaMin ? total : (precioSelCaja() || Number(p.precio));
  const nombre = String(p.nombre || "");
  const desc = c.modo === "gas"
    ? `${nombre} ${fmtCantCaja(cant)} ${unidadGasCaja(p)}${usaMin ? " · carga mínima" : ""}`
    : `${nombre} x ${fmtCantCaja(cant)}`;
  return {
    tipo: c.modo,
    gas: c.gas,
    descripcion: desc,
    cantidad: cant,
    precio: pu,
    total,
    codigo: String(p.codigo || "").trim(),
    precio_caja_clave: p.clave || ((c.modo === "regulador" ? "reg:" : "gas:") + c.gas),
  };
}

function htmlPad() {
  const teclas = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "b"];
  return `<div class="pad">${teclas.map((k) => {
    const label = k === "b" ? "⌫" : k === "," ? "," : k;
    return `<button type="button" data-act="dig" data-k="${k}">${label}</button>`;
  }).join("")}</div>
  <button type="button" class="btn ghost" data-act="dig" data-k="c" style="width:100%;margin-top:6px">Borrar importe</button>`;
}

function htmlAccionCobrar() {
  const c = state.caja;
  if (c.modo === "gas" || c.modo === "regulador") {
    if (!c.gas && !(c.items || []).length) return "";
    const lista = (c.items || []).length ? Math.round((totalItemsCaja() + totalSeleccionCaja()) * 100) / 100 : totalListaCaja();
    const total = totalCaja();
    const totalTxt = String(total).replace(".", ",");
    const ajustado = Math.abs(total - lista) > 0.009;
    return `
      <div class="caja-accion-bar">
        <div class="caja-accion-total">
          <label for="caja-total">Total ${ajustado ? `<small>(lista ${money(lista)})</small>` : ""}</label>
          <input id="caja-total" class="total-edit-input" inputmode="decimal" value="${esc(totalTxt)}" aria-label="Total a cobrar">
          ${ajustado ? `<button type="button" class="btn ghost btn-reset-total" data-act="reset-total">Volver a lista</button>` : ""}
        </div>
        ${htmlMedioPago()}
        ${htmlFacturarCaja()}
        <button type="button" class="btn btn-grabar" data-act="grabar">Grabar venta</button>
      </div>`;
  }
  return `
    <div class="caja-accion-bar">
      ${htmlMedioPago()}
      ${c.medioPago === "cheque" ? htmlChequesSalida() : ""}
      <button type="button" class="btn btn-grabar" style="background:#9b2c2c" data-act="grabar">Grabar salida</button>
    </div>`;
}

function guardarLibreCaja() {
  const c = state.caja;
  if (!c || !c.libreAbierto) return;
  const desc = $("#libre-desc");
  const cant = $("#libre-cant");
  const precio = $("#libre-precio");
  if (desc) c.libreDesc = desc.value;
  if (cant) c.libreCant = cant.value;
  if (precio) c.librePrecio = precio.value;
}

function bindLibreCaja() {
  $("#libre-desc")?.addEventListener("input", guardarLibreCaja);
  $("#libre-cant")?.addEventListener("input", guardarLibreCaja);
  $("#libre-precio")?.addEventListener("input", () => {
    guardarLibreCaja();
    if (state.caja) state.caja.libreArticuloId = state.caja.libreArticuloId || null;
  });
  $("#libre-desc")?.addEventListener("input", () => {
    if (state.caja) state.caja.libreArticuloId = null;
  });
}

function bindF2Cobrar() {
  document.removeEventListener("keydown", onCobrarKeyF2, true);
  document.addEventListener("keydown", onCobrarKeyF2, true);
}

function onCobrarKeyF2(ev) {
  if (!(location.hash || "").startsWith("#/cobrar")) {
    document.removeEventListener("keydown", onCobrarKeyF2, true);
    return;
  }
  if (ev.key !== "F2" || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  if (document.querySelector(".modal-back")) return;
  const c = state.caja;
  if (!c || (c.modo !== "gas" && c.modo !== "regulador")) return;
  ev.preventDefault();
  abrirArticulosCobrar();
}

function abrirArticulosCobrar() {
  const c = state.caja;
  if (!c) return;
  if (!c.libreAbierto) {
    c.libreAbierto = true;
    pintarCobrar();
  } else {
    guardarLibreCaja();
  }
  let lista = [];
  const pintar = () => {
    const box = $("#art-cob-res");
    if (!box) return;
    box.innerHTML = lista.map((a, i) => `
      <button type="button" class="btn big-soft cli-pick" data-pick="${i}">
        <strong>${esc(a.codigo || "Sin código")} · ${esc(a.descripcion || "Artículo")}</strong>
        <small>${Number(a.precio) > 0 ? money(a.precio) : "Sin precio cargado"}</small>
      </button>`).join("") || `<p class="empty">No hay artículos con esa búsqueda.</p>`;
    box.querySelectorAll("[data-pick]").forEach((b) => {
      b.onclick = () => {
        const a = lista[Number(b.dataset.pick)];
        if (a) cargarArticuloEnLineaLibre(a);
      };
    });
  };
  const buscar = async () => {
    const q = ($("#art-cob-q")?.value || "").trim();
    try {
      const url = q
        ? "/api/articulos?tipo=generico&q=" + encodeURIComponent(q) + "&limit=40"
        : "/api/articulos?tipo=generico&limit=40";
      const data = await api(url);
      lista = data.articulos || [];
      pintar();
    } catch (e) { toast(e.message, true); }
  };
  abrirModal(`
    <h2>Artículos de la base</h2>
    <p class="lead">Buscá por código o nombre. Enter elige el primero. El concepto sigue pudiendo escribirse a mano.</p>
    <div class="field"><label>Artículo</label>
      <input id="art-cob-q" autocomplete="off" placeholder="Código o nombre…" autofocus>
    </div>
    <div id="art-cob-res" class="cli-popup-lista"><p class="empty">Buscando…</p></div>`);
  let timer;
  const q = $("#art-cob-q");
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(buscar, 160); };
  q.onkeydown = (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      const first = document.querySelector("#art-cob-res [data-pick]");
      if (first) first.click();
    }
  };
  buscar();
  q.focus();
}

function cargarArticuloEnLineaLibre(a) {
  const c = state.caja;
  if (!c || !a) return;
  const desc = `${a.codigo ? a.codigo + " · " : ""}${String(a.descripcion || "").replace(/\s{2,}/g, " ").trim()}`.trim();
  const precio = Number(a.precio) || 0;
  c.libreAbierto = true;
  c.libreDesc = desc;
  c.libreArticuloId = a.id || null;
  if (precio > 0) c.librePrecio = String(precio).replace(".", ",");
  cerrarModal();
  pintarCobrar();
  if (precio > 0) {
    const cant = $("#libre-cant");
    cant?.focus();
    cant?.select();
  } else {
    toast("Ese artículo no tiene precio: completalo");
    $("#libre-precio")?.focus();
  }
}

function htmlPanelCaja() {
  const c = state.caja;
  if (c.modo === "gas" || c.modo === "regulador") {
    return `
      ${htmlGases(c.modo)}
      ${c.gas ? htmlCantidad(c.modo === "gas") : `<p class="lead caja-hint">Elegí el gas. Acetileno abre el aviso de rotación.</p>`}
      <div class="caja-sumar-row">
        <button type="button" class="btn copper btn-sumar-ticket" data-act="sumar" ${c.gas ? "" : "disabled"}>＋ Sumar al ticket</button>
        <button type="button" class="btn secondary btn-sumar-ticket" data-act="toggle-libre">${c.libreAbierto ? "Ocultar línea libre" : "＋ Línea libre"}</button>
      </div>
      ${c.libreAbierto ? `<div class="caja-libre-form">
        <div class="field full"><label>Concepto</label>
          <div class="caja-libre-concepto">
            <input id="libre-desc" value="${esc(c.libreDesc || "")}" placeholder="Ej. Alquiler, envío…" autocomplete="off">
            <button type="button" class="btn-f2-art" data-act="f2-articulos" title="Buscar un artículo de la base (F2)">F2</button>
          </div>
        </div>
        <div class="grid two">
          <div class="field"><label>Cant.</label>
            <input id="libre-cant" inputmode="decimal" value="${esc(c.libreCant || "1")}">
          </div>
          <div class="field"><label>P. unit.</label>
            <input id="libre-precio" inputmode="decimal" value="${esc(c.librePrecio || "")}" placeholder="0">
          </div>
        </div>
        <button type="button" class="btn secondary btn-sumar-ticket" data-act="sumar-libre">Sumar línea libre</button>
      </div>` : ""}
      ${htmlTicket()}
      ${htmlAccionCobrar()}`;
  }
  const presets = ["Combustible", "Peaje", "Comida", "Varios"];
  return `
    <div class="cant-rapida cant-rapida-compact">
      ${presets.map((t) => `<button type="button" class="btn big-soft ${c.descripcion === t ? "on" : ""}" data-act="preset" data-txt="${esc(t)}">${esc(t)}</button>`).join("")}
    </div>
    <div class="field"><label>Otro motivo</label>
      <input id="caja-desc" value="${esc(c.descripcion)}" style="font-size:1.1rem">
    </div>
    ${c.medioPago === "cheque" ? "" : `<p class="caja-label">Importe ${c.monto ? money(totalCaja()) : ""}</p>${htmlPad()}`}
    ${htmlAccionCobrar()}`;
}

function esNcFila(v) {
  const t = String(v.tipo || v.comprobante_tipo || "");
  return t.startsWith("nota_credito");
}

function etiquetaMov(v) {
  if (v.tipo === "salida") return `<span class="badge badge-salida">Salida</span>`;
  if (v.tipo === "recibo") return `<span class="badge badge-recibo">Recibo ${esc(v.comprobante_numero || "")}</span>`;
  if (Number(v.anulada) || v.comprobante_estado === "anulado" || Number(v.nc_count)) return `<span class="badge badge-fact">Anulada</span>`;
  if (esNcFila(v)) return `<span class="badge badge-fact">Nota de crédito</span>`;
  const cae = v.comprobante_cae || v.afip_cae || v.cae;
  const nro = v.comprobante_numero || v.afip_numero || v.numero_txt || "";
  const ct = String(v.comprobante_tipo || v.tipo || "");
  if (ct === "presupuesto" || v.estado_factura === "presupuesto") {
    return `<span class="badge badge-presu">Presupuesto${nro ? " " + esc(nro) : ""}</span>`;
  }
  const letra = { factura_a: "A", factura_b: "B", factura_c: "C" }[ct];
  if (cae || letra) return `<span class="badge badge-okfact">Factura ${letra || ""}${nro ? " " + esc(nro) : ""}</span>`;
  if (ct === "remito_interno") return `<span class="badge">Remito R</span>`;
  if (ct === "factura_x") return `<span class="badge">Factura X</span>`;
  if (v.estado_factura === "facturado" && !cae) return `<span class="badge">Remito X</span>`;
  return `<span class="badge">Contado</span>`;
}

function pintarCobrar() {
  const c = state.caja;
  if (c.modo === "general") c.modo = "gas";
  const modos = [
    ["gas", "Gas"],
    ["regulador", "Regulador"],
    ["salida", "Salida"],
  ];
  const todas = c.ventas || [];
  const deHoy = todas.filter((v) => v.fecha === hoyInput());
  const ultimaId = c.ultimaId || (deHoy[0] && deHoy[0].id);
  const abierto = !!c.histAbierto;
  app().innerHTML = `
    <div class="caja-screen ${abierto ? "" : "hist-cerrado"}">
      <div class="caja-cobro">
        <div class="caja-cobro-head">
          <h1 class="caja-title">Cobrar</h1>
          ${!abierto ? `<button type="button" class="btn secondary btn-hist btn-hist-head" data-act="hist">Movimientos (${deHoy.length})</button>` : ""}
        </div>
        ${rolActual() === "admin" || esCelular() ? htmlBannerDeudas(c.alertas) : ""}
        ${(c.precios || []).some((p) => Number(p.precio) > 0) ? "" : `<div class="banner-fact">Faltan los precios. Pedile al administrador que los cargue en Facturación.</div>`}
        <div class="caja-modos" id="caja-root-modos">
          ${modos.map(([id, nom]) => `<button type="button" class="btn big-soft ${c.modo === id ? "active" : ""}" data-act="modo" data-modo="${id}">${nom}</button>`).join("")}
        </div>
        <div class="caja-modos-extra">
          <button type="button" class="btn btn-os" data-act="orden-servicio">Orden de servicio</button>
          <button type="button" class="btn ghost btn-presupuesto" data-act="presupuesto" title="Armar presupuesto con el ticket actual">Presupuesto</button>
        </div>
        <div class="card caja-venta" id="caja-root">
          ${htmlPanelCaja()}
        </div>
      </div>
      ${abierto ? `<div class="card caja-historial">
        <button type="button" class="btn secondary btn-hist" data-act="hist">
          Ocultar movimientos de hoy (${deHoy.length})
        </button>
        <ul class="lista-dia">
          ${deHoy.map((v) => {
            const esUltima = Number(v.id) === Number(ultimaId);
            const esPend = v.estado_factura === "pendiente";
            const clases = [
              "venta-dia",
              esUltima ? "ultima" : "",
              esPend ? "para-facturar" : "",
              v.tipo === "salida" ? "es-salida" : "",
            ].filter(Boolean).join(" ");
            return `<li class="${clases}" data-vid="${v.id}">
              <div class="venta-dia-main">
                <div>
                  ${esUltima ? `<span class="badge badge-ultima">Última</span> ` : ""}
                  <strong>${esc(fmtFecha(v.fecha))} ${esc(v.hora)}</strong> · ${esc(v.descripcion)}
                  ${v.cliente_nombre ? `<br><small>${esc(v.cliente_nombre)}</small>` : ""}
                  ${v.medio_pago ? `<br><small>${esc(etiquetaMedio(v.medio_pago))}</small>` : ""}
                </div>
                <div class="venta-dia-monto">
                  ${etiquetaMov(v)}
                  <strong>${v.tipo === "salida" ? "−" : ""}${money(v.total)}</strong>
                </div>
              </div>
              <div class="venta-dia-acciones">
                <a class="btn copper" href="#/venta/${v.id}/imprimir">${v.tipo === "salida" ? "📄 OP" : "📄 PDF"}</a>
                ${["factura_a", "factura_b", "factura_c"].includes(String(v.comprobante_tipo || "")) && (v.comprobante_cae || v.cae)
                  ? ""
                  : `<button type="button" class="btn ghost" data-act="ed-v" data-id="${v.id}">Editar</button>`}
                ${["factura_a", "factura_b", "factura_c"].includes(String(v.comprobante_tipo || "")) && (v.comprobante_cae || v.cae)
                  ? ""
                  : `<button type="button" class="btn ghost" data-act="del-v" data-id="${v.id}" style="color:#9b2c2c">Borrar</button>`}
              </div>
            </li>`;
          }).join("") || `<li class="empty">Hoy no hay cobros grabados.</li>`}
        </ul>
      </div>` : ""}
    </div>`;
  const root = app();
  root.onclick = onCajaClick;
  bindLibreCaja();
  bindF2Cobrar();
  const cantInp = $("#caja-cant");
  if (cantInp) {
    cantInp.addEventListener("click", (ev) => ev.stopPropagation());
    cantInp.addEventListener("input", () => {
      const n = parseMonto(cantInp.value);
      if (!Number.isFinite(n) || n <= 0) return;
      state.caja.cantidad = n;
      state.caja.totalOverride = null;
      refrescarTotalesCaja();
    });
  }
  const puInp = $("#caja-pu");
  if (puInp) {
    puInp.addEventListener("click", (ev) => ev.stopPropagation());
    puInp.addEventListener("input", () => {
      state.caja.precioOverride = String(puInp.value || "").trim() || null;
      state.caja.totalOverride = null;
      refrescarTotalesCaja();
    });
  }
  $("#caja-cae")?.addEventListener("change", async (e) => {
    const on = !!e.target.checked;
    if (state.caja.cliente?.mostrador) {
      state.caja.cliente = null;
      state.caja.condicion_pago_id = "";
      state.caja.tipo_cbte = "";
    }
    state.caja.fiscal = on ? "blanco" : "negro";
    state.caja.facturar = on;
    state.caja.doc = on ? "factura" : "remito_interno";
    if (!on) {
      pintarCobrar();
      return;
    }
    if (state.caja.cliente?.id) {
      await confirmarClienteCajaParaCae(state.caja.cliente);
    } else {
      pintarCobrar();
      abrirModalClienteCobrar({ confirmarFactura: true });
    }
  });
  document.querySelectorAll("[data-tk]").forEach((inp) => {
    inp.addEventListener("click", (ev) => ev.stopPropagation());
    inp.addEventListener("input", () => {
      const i = Number(inp.dataset.i);
      const it = (state.caja.items || [])[i];
      if (!it) return;
      const n = parseMonto(inp.value);
      if (!Number.isFinite(n) || n < 0) return;
      if (inp.dataset.tk === "cant") {
        if (!(n > 0)) return;
        it.cantidad = n;
      } else it.precio = n;
      it.total = Math.round(Number(it.cantidad) * Number(it.precio) * 100) / 100;
      const totLine = document.querySelector(`[data-tk-tot="${i}"]`);
      if (totLine) totLine.textContent = money(it.total);
      state.caja.totalOverride = null;
      refrescarTotalesCaja();
    });
  });
}

function refrescarTotalesCaja() {
  const tot = $("#caja-total");
  if (tot) tot.value = String(totalCaja()).replace(".", ",");
  const calc = document.querySelector(".linea-calc");
  if (calc && state.caja?.gas) {
    const n = Number(state.caja.cantidad || 0);
    calc.innerHTML = `${esc(fmtCantCaja(n))} × ${money(precioSelCaja())} = <b>${money(totalListaCaja())}</b>`;
  }
}

function onCajaClick(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn || !state.caja) return;
  leerCajaDom();
  const act = btn.dataset.act;
  const c = state.caja;
  if (act === "modo") {
    const anterior = c.modo;
    c.modo = btn.dataset.modo;
    c.gas = null;
    c.cantidad = 1;
    c.monto = "";
    c.descripcion = "";
    c.totalOverride = null;
    c.chequeId = null;
    const sigueTicket = (anterior === "gas" || anterior === "regulador") && (c.modo === "gas" || c.modo === "regulador");
    if (!sigueTicket) {
      c.items = [];
      c.fiscal = "negro";
      c.facturar = false;
      c.cliente = null;
      c.nuevo = false;
    }
    const okMedios = mediosPagoDisponibles(c.modo).map(([id]) => id);
    if (!okMedios.includes(c.medioPago)) c.medioPago = okMedios[0] || "efectivo";
    pintarCobrar();
  } else if (act === "medio") {
    c.medioPago = btn.dataset.medio || "efectivo";
    if (c.medioPago !== "cheque") c.chequeId = null;
    pintarCobrar();
    if (c.modo === "salida" && c.medioPago === "cheque") cargarChequesSalida();
  } else if (act === "cheque-salida") {
    c.chequeId = Number(btn.dataset.id);
    const monto = btn.dataset.monto;
    if (monto != null && monto !== "") c.monto = String(monto).replace(".", ",");
    pintarCobrar();
  } else if (act === "hist") {
    c.histAbierto = !c.histAbierto;
    pintarCobrar();
  } else if (act === "ed-v") {
    const v = (c.ventas || []).find((x) => String(x.id) === String(btn.dataset.id));
    if (v) abrirEdicionVenta(v, true);
  } else if (act === "quit-fact") {
    (async () => {
      try {
        await api("/api/caja/ventas/" + btn.dataset.id, {
          method: "PUT",
          body: { facturar: false, estado_factura: "no" },
        });
        toast("Quitada de facturar");
        await vistaCobrar();
      } catch (err) { toast(err.message, true); }
    })();
  } else if (act === "del-v") {
    if (!confirm("¿Borrar esta venta de hoy?")) return;
    (async () => {
      try {
        await api("/api/caja/ventas/" + btn.dataset.id, { method: "DELETE" });
        toast("Venta borrada");
        if (Number(c.ultimaId) === Number(btn.dataset.id)) c.ultimaId = null;
        await vistaCobrar();
      } catch (err) { toast(err.message, true); }
    })();
  } else if (act === "minima") {
    e.stopPropagation?.();
    const gas = btn.dataset.gas;
    const linea = lineaCargaMinima(gas);
    if (!linea) return;
    c.modo = "gas";
    c.items = c.items || [];
    c.items.push(linea);
    c.gas = null;
    c.cantidad = 1;
    c.totalOverride = null;
    toast("Carga mínima sumada al ticket");
    pintarCobrar();
  } else if (act === "sumar") {
    const linea = lineaDesdeSeleccion();
    if (!linea) return;
    c.items = c.items || [];
    c.items.push(linea);
    c.gas = null;
    c.cantidad = 1;
    c.totalOverride = null;
    pintarCobrar();
  } else if (act === "toggle-libre") {
    guardarLibreCaja();
    c.libreAbierto = !c.libreAbierto;
    pintarCobrar();
    if (c.libreAbierto) $("#libre-desc")?.focus();
  } else if (act === "f2-articulos") {
    abrirArticulosCobrar();
  } else if (act === "sumar-libre") {
    const desc = ($("#libre-desc")?.value || c.libreDesc || "").trim();
    const cant = parseMonto($("#libre-cant")?.value || c.libreCant || "1");
    const pu = parseMonto($("#libre-precio")?.value || c.librePrecio || "");
    if (desc.length < 2) { toast("Escribí el concepto", true); $("#libre-desc")?.focus(); return; }
    if (!Number.isFinite(cant) || cant <= 0) { toast("Cantidad inválida", true); return; }
    if (!Number.isFinite(pu) || pu <= 0) { toast("Indicá el precio unitario", true); $("#libre-precio")?.focus(); return; }
    const total = Math.round(cant * pu * 100) / 100;
    c.items = c.items || [];
    c.items.push({
      tipo: "general",
      gas: "",
      descripcion: `${desc}${cant !== 1 ? ` x ${fmtCantCaja(cant)}` : ""}`,
      cantidad: cant,
      precio: pu,
      total,
      articulo_id: c.libreArticuloId || null,
    });
    c.libreDesc = "";
    c.libreCant = "1";
    c.librePrecio = "";
    c.libreArticuloId = null;
    c.libreAbierto = false;
    c.totalOverride = null;
    toast("Línea libre sumada al ticket");
    pintarCobrar();
  } else if (act === "quitar-item") {
    c.items.splice(Number(btn.dataset.i), 1);
    c.totalOverride = null;
    pintarCobrar();
  } else if (act === "doc-x") {
    c.doc = btn.dataset.d === "remito_interno" ? "remito_interno" : "factura_x";
    c.cbte = c.doc;
    pintarCobrar();
  } else if (act === "fiscal") {
    c.fiscal = btn.dataset.f === "blanco" ? "blanco" : "negro";
    c.facturar = c.fiscal === "blanco";
    if (c.fiscal !== "blanco") {
      pintarCobrar();
    } else {
      pintarCobrar();
      if (!c.cliente) abrirModalClienteCobrar();
    }
  } else if (act === "abrir-cli") {
    abrirModalClienteCobrar({
      confirmarFactura: c.fiscal === "blanco" || c.facturar,
    });
  } else if (act === "quitar-cli") {
    if (c.cliente?.mostrador) {
      c.fiscal = "negro";
      c.facturar = false;
      c.doc = "remito_interno";
      c.tipo_cbte = "";
    }
    c.cliente = null;
    c.condicion_pago_id = "";
    if (c.medioPago === "cuenta_corriente") c.medioPago = "efectivo";
    pintarCobrar();
  } else if (act === "fc-mostrador") {
    leerCajaDom();
    abrirModalFcMostrador().catch((e) => toast(e.message, true));
  } else if (act === "confirmar-cae") {
    if (!c.cliente) abrirModalClienteCobrar({ confirmarFactura: true });
    else confirmarClienteCajaParaCae(c.cliente).catch((e) => toast(e.message, true));
  } else if (act === "orden-servicio") {
    abrirModalOrdenServicio();
  } else if (act === "presupuesto") {
    crearPresupuestoCaja().catch((e) => toast(e.message, true));
  } else if (act === "remito-cli" || act === "presupuesto-cli") {
    leerCajaDom();
    if (c.cliente?.mostrador) {
      c.cliente = null;
      c.condicion_pago_id = "";
    }
    c.fiscal = "negro";
    c.facturar = false;
    c.doc = "remito_interno";
    c.tipo_cbte = "";
    pintarCobrar();
    const esPresu = act === "presupuesto-cli";
    abrirModalClienteCobrar({
      titulo: esPresu ? "Presupuesto · elegir cliente" : "Remito · elegir cliente",
      confirmarFactura: false,
      onPick: (cli) => {
        aplicarClienteCaja(cli);
        cerrarModal();
        pintarCobrar();
        if (esPresu) {
          crearPresupuestoCaja().catch((e) => toast(e.message, true));
        } else {
          toast(`Remito a nombre de ${cli.nombre}: cargá el ticket y tocá Cobrar`);
        }
      },
    });
  } else if (act === "gas") {
    const gas = btn.dataset.gas;
    if (gas === "acetileno" && c.modo === "gas") {
      abrirModalAcetileno();
      return;
    }
    c.gas = gas;
    c.totalOverride = null;
    c.precioOverride = null;
    pintarCobrar();
  } else if (act === "cant") {
    const step = Number(btn.dataset.d || 0);
    const min = c.modo === "gas" ? 0.5 : 1;
    const next = Math.round((Number(c.cantidad) + step) * 100) / 100;
    c.cantidad = Math.max(min, next);
    c.totalOverride = null;
    pintarCobrar();
  } else if (act === "setcant") {
    const min = c.modo === "gas" ? 0.5 : 1;
    c.cantidad = Math.max(min, Math.round(Number(btn.dataset.n) * 100) / 100);
    c.totalOverride = null;
    pintarCobrar();
  } else if (act === "reset-total") {
    c.totalOverride = null;
    pintarCobrar();
  } else if (act === "facturar") {
    c.facturar = !c.facturar;
    if (!c.facturar) { c.cliente = null; c.nuevo = false; }
    pintarCobrar();
  } else if (act === "cli") {
    const cliPick = {
      id: Number(btn.dataset.id),
      nombre: btn.dataset.nombre,
      cuit: btn.dataset.cuit || "",
      direccion: btn.dataset.dir || "",
      codigo: btn.dataset.codigo || "",
      factura_tipo: btn.dataset.factura || "",
    };
    if (c.fiscal === "blanco" || c.facturar) {
      confirmarClienteCajaParaCae(cliPick).catch((e) => toast(e.message, true));
    } else {
      aplicarClienteCaja(cliPick);
      pintarCobrar();
    }
  } else if (act === "quitar-cli") {
    c.cliente = null;
    c.condicion_pago_id = "";
    c.tipo_cbte = "";
    pintarCobrar();
  } else if (act === "nuevo") {
    abrirModalClienteCobrar({ confirmarFactura: c.fiscal === "blanco" || c.facturar });
  } else if (act === "preset") {
    c.descripcion = btn.dataset.txt || "";
    pintarCobrar();
  } else if (act === "dig") {
    const k = btn.dataset.k;
    if (k === "c") c.monto = "";
    else if (k === "b") c.monto = String(c.monto).slice(0, -1);
    else if (k === ",") {
      if (!String(c.monto).includes(",")) c.monto = (c.monto || "0") + ",";
    } else if (String(c.monto).length < 12) c.monto += k;
    pintarCobrar();
  } else if (act === "grabar") {
    grabarCaja();
  }
}

async function cargarChequesSalida() {
  try {
    const r = await api("/api/caja/cheques?estado=en_cartera");
    if (!state.caja) return;
    state.caja.chequesCartera = r.cheques || [];
    if (state.caja.modo === "salida" && state.caja.medioPago === "cheque") pintarCobrar();
  } catch (err) { toast(err.message, true); }
}

async function crearPresupuestoCaja() {
  leerCajaDom();
  const c = state.caja;
  if (c.modo === "salida") {
    toast("El presupuesto se arma desde un cobro (gases / ítems), no desde una salida", true);
    return;
  }
  if (c.modo === "gas" || c.modo === "regulador") {
    const extra = lineaDesdeSeleccion();
    if (extra) {
      c.items = c.items || [];
      c.items.push(extra);
      c.gas = null;
      c.cantidad = 1;
      c.totalOverride = null;
    }
  } else if (c.modo === "general") {
    const desc = String(c.descripcion || "").trim();
    const tot = parseMonto(c.monto);
    if (desc && Number.isFinite(tot) && tot > 0) {
      c.items = c.items || [];
      c.items.push({
        tipo: "general",
        gas: "",
        descripcion: desc,
        cantidad: 1,
        precio: tot,
        total: tot,
      });
      c.descripcion = "";
      c.monto = "";
    }
  }
  const items = c.items || [];
  if (!items.length) {
    toast("Sumá ítems al ticket y después tocá Presupuesto", true);
    return;
  }
  const total = Math.round(items.reduce((s, it) => s + Number(it.total || 0), 0) * 100) / 100;
  if (!(total > 0)) {
    toast("El presupuesto necesita un total mayor a cero", true);
    return;
  }
  const body = {
    items: items.map((it) => ({
      tipo: it.tipo || "gas",
      gas: it.gas || "",
      cantidad: it.cantidad,
      descripcion: it.descripcion,
      total: it.total,
      precio: it.precio,
      precio_caja_clave: it.precio_caja_clave
        || ((it.tipo === "regulador" ? "reg:" : it.tipo === "gas" ? "gas:" : "") + (it.gas || "")),
      codigo: it.codigo || "",
    })),
    total,
    observaciones: "Presupuesto",
  };
  if (c.cliente?.id) {
    body.cliente_id = c.cliente.id;
    body.cliente_nombre = c.cliente.nombre || "";
    body.cliente_cuit = c.cliente.cuit || "";
  }
  try {
    mostrarCarga("Presupuesto", "Generando documento…", 20);
    const r = await api("/api/caja/presupuesto", { method: "POST", body, label: "Creando presupuesto…" });
    toast("Presupuesto " + (r.comprobante?.numero_txt || "") + " listo");
    c.items = [];
    c.gas = null;
    c.cantidad = 1;
    c.totalOverride = null;
    pintarCobrar();
    if (r.comprobante?.id) location.hash = "#/comprobante/" + r.comprobante.id + "/imprimir";
  } catch (err) {
    toast(err.message, true);
  } finally {
    ocultarCarga();
  }
}

async function grabarCaja() {
  leerCajaDom();
  const c = state.caja;
  if (c.modo === "gas" || c.modo === "regulador") {
    const extra = lineaDesdeSeleccion();
    if (extra) {
      c.items = c.items || [];
      c.items.push(extra);
      c.gas = null;
    }
    if (!(c.items || []).length) {
      toast("Sumá al menos un ítem", true);
      return;
    }
  }
  const enBlanco = c.fiscal === "blanco" && c.modo !== "salida";
  const body = {
    tipo: c.modo,
    gas: c.gas,
    cantidad: c.cantidad,
    facturar: enBlanco,
    fiscal: enBlanco ? "afip" : "interno",
    doc: enBlanco ? "factura" : (c.doc === "factura_x" ? "factura_x" : "remito_interno"),
    descripcion: c.descripcion,
    medio_pago: c.medioPago || "efectivo",
    precio: precioSelCaja(),
  };
  if ((c.modo === "gas" || c.modo === "regulador") && (c.items || []).length) {
    body.items = c.items.map((it) => ({
      tipo: it.tipo || "gas",
      gas: it.gas || "",
      cantidad: it.cantidad,
      descripcion: it.descripcion,
      total: it.total,
      precio: it.precio,
      precio_caja_clave: it.precio_caja_clave
        || ((it.tipo === "regulador" ? "reg:" : it.tipo === "gas" ? "gas:" : "") + (it.gas || "")),
      codigo: it.codigo || "",
    }));
    body.total = totalCaja();
    if (body.total <= 0) {
      toast("Indicá el total a cobrar", true);
      return;
    }
  }
  if (c.modo === "salida" && c.medioPago === "cheque") {
    if (!c.chequeId) {
      toast("Elegí el cheque de la cartera", true);
      return;
    }
    body.cheque_id = c.chequeId;
  }
  if (c.modo === "salida") body.total = c.monto;
  if (c.modo === "salida" && c.medioPago === "cheque") {
    const ch = (c.chequesCartera || []).find((x) => Number(x.id) === Number(c.chequeId));
    if (ch) body.total = String(ch.monto).replace(".", ",");
  }
  if ((c.modo === "gas" || c.modo === "regulador") && c.gas) {
    const tot = totalCaja();
    if (tot <= 0) {
      toast("Indicá el total a cobrar", true);
      return;
    }
    body.total = tot;
  }
  if (c.cliente?.mostrador && enBlanco) {
    const m = c.cliente;
    body.cliente_mostrador = {
      razon_social: m.nombre,
      cuit: m.cuit,
      factura_tipo: m.factura_tipo,
      direccion: m.direccion,
      localidad: m.localidad,
      provincia: m.provincia,
      telefono: m.telefono,
      rubro: m.rubro,
    };
  } else if (c.cliente?.id) body.cliente_id = c.cliente.id;
  if (!body.facturar && c.cliente) {
    if (c.condicion_pago_id) body.condicion_pago_id = Number(c.condicion_pago_id);
    else if (c.cliente.condicion_pago_id) body.condicion_pago_id = Number(c.cliente.condicion_pago_id);
  }
  if (body.facturar) {
    if (!c.cliente) {
      if (!confirm("No hay cliente cargado. La factura con CAE se emitirá a consumidor final. ¿Continuar?")) return;
    } else if (!c.tipo_cbte && !c.cliente.factura_tipo) {
      const ok = await confirmarClienteCajaParaCae(c.cliente);
      if (!ok) return;
    }
    if (c.condicion_pago_id) body.condicion_pago_id = Number(c.condicion_pago_id);
    else if (c.cliente?.condicion_pago_id) body.condicion_pago_id = Number(c.cliente.condicion_pago_id);
    if (c.tipo_cbte) body.tipo_cbte = c.tipo_cbte;
    if (c.cliente?.factura_tipo) body.factura_tipo = c.cliente.factura_tipo;
  }
  try {
    mostrarCarga("Registrando cobro", enBlanco ? "Emitiendo comprobante…" : "Grabando la venta…", 25);
    const r = await api("/api/caja/ventas", { method: "POST", body, label: "Guardando en caja…" });
    if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
    const nro = r.comprobante?.numero_txt || "";
    const docNom = ({
      factura_a: "Factura A", factura_b: "Factura B", factura_c: "Factura C",
      factura_x: "Factura X", remito_interno: "Remito R",
    })[r.comprobante?.tipo] || "Comprobante";
    if (r.afip_error) toast("Cobro grabado. AFIP no emitió: " + r.afip_error, true);
    else if (r.comprobante && r.comprobante.cae) toast(docNom + " " + nro + " · CAE " + r.comprobante.cae);
    else if (r.comprobante) toast(docNom + " " + nro);
    else toast(c.modo === "salida" ? "Salida grabada" : "Venta grabada");
    const modo = c.modo;
    const medio = c.medioPago;
    const ventasPrev = c.ventas || [];
    const preciosPrev = c.precios || [];
    const mediosPrev = c.medios || [];
    const condsPrev = c.condiciones || [];
    state.caja = cajaInicial();
    state.caja.modo = modo;
    state.caja.medioPago = medio && medio !== "cuenta_corriente" ? medio : "efectivo";
    state.caja.condiciones = condsPrev;
    state.caja.ultimaId = r.venta?.id || null;
    state.caja.precios = preciosPrev;
    state.caja.medios = mediosPrev;
    state.caja.ventas = r.venta ? [r.venta, ...ventasPrev] : ventasPrev;
    state.caja.resumen = c.resumen || {};
    state.caja.recientes = c.recientes || [];
    state.caja.alertas = c.alertas || [];
    state.caja.histAbierto = true;
    pintarCobrar();
    if (r.comprobante?.id) {
      const bar = document.querySelector(".caja-accion-bar") || app();
      const a = document.createElement("a");
      a.className = "btn secondary";
      a.href = "#/comprobante/" + r.comprobante.id + "/imprimir";
      a.textContent = "Ver / imprimir " + (nro || "comprobante");
      a.style.marginTop = "8px";
      bar?.appendChild(a);
    }
  } catch (err) { toast(err.message, true); }
}

async function vistaCobrar() {
  setNav("cobrar");
  const prev = state.caja || cajaInicial();
  const hastaHoy = hoyInput();
  const [data, alertas, condsRes] = await Promise.all([
    api("/api/caja/ventas?desde=" + hastaHoy + "&hasta=" + hastaHoy, { label: "Cargando cobros de hoy…" }),
    api("/api/caja/alertas", { silent: true }).catch(() => ({ alertas: [] })),
    api("/api/caja/condiciones", { silent: true }).catch(() => ({ condiciones: [] })),
  ]);
  state.caja = {
    ...cajaInicial(),
    modo: prev.modo || "gas",
    medioPago: prev.medioPago || "efectivo",
    filtroHoy: prev.filtroHoy || "",
    histAbierto: !!prev.histAbierto,
    ultimaId: prev.ultimaId || null,
    precios: data.precios || [],
    medios: data.medios || [],
    ventas: data.ventas || [],
    resumen: data.resumen || {},
    recientes: data.recientes || [],
    alertas: alertas.alertas || [],
    condiciones: condsRes.condiciones || [],
  };
  pintarCobrar();
}

function htmlBannerDeudas(alertas) {
  const lista = alertas || [];
  if (!lista.length) return "";
  const top = lista.slice(0, 5);
  return `
    <a class="banner-deuda" href="#/deudas">
      <strong>${lista.length} cliente${lista.length === 1 ? "" : "s"} con deuda</strong>
      <span>${top.map((a) => `${esc(a.cliente_nombre)} · ${money(a.saldo)} · desde ${esc(fmtFecha(a.desde))} (${a.dias}d)`).join(" · ")}</span>
    </a>`;
}

function facturarInicial() {
  return {
    paso: 1,
    tipo: "factura_b",
    modoPago: "cuenta",
    medioPago: "efectivo",
    condicion_pago_id: "",
    cliente: null,
    items: [],
    vacios: [],
    llenos: [],
    obs: "",
    tuboQ: "",
    artQ: "",
    cliQ: "",
    cliModo: "codigo",
    doc: "fc",
    tubosAbiertos: false,
    hits: [],
    hitIdx: 0,
    pendiente: null,
    fiscal: "blanco",
    precios: [],
    condiciones: [],
    cheque: { tipo: "cheque", banco: "", numero: "", librador: "", fecha_emision: "", fecha_pago: "", monto: "" },
  };
}

function esGeneraDeudaCond(c) {
  if (!c) return true;
  const v = c.genera_deuda;
  if (v === true || v === 1 || v === "1") return true;
  if (v === false || v === 0 || v === "0" || v == null || v === "") return false;
  const n = Number(v);
  return Number.isFinite(n) ? n !== 0 : true;
}

function factorCondicionFacturar(f) {
  const id = f?.condicion_pago_id || f?.cliente?.condicion_pago_id;
  const cond = (f?.condiciones || []).find((c) => String(c.id) === String(id));
  const rec = Number(cond?.recargo_pct || 0) || 0;
  const des = Number(cond?.descuento_pct || 0) || 0;
  return { rec, des, factor: 1 + rec / 100 - des / 100, cond };
}

function precioConCondicion(lista, f) {
  const n = Number(lista);
  if (!Number.isFinite(n) || n <= 0) return Number.isFinite(n) ? n : 0;
  const { factor } = factorCondicionFacturar(f);
  return Math.round(n * factor * 100) / 100;
}

function aplicarPrecioItemCondicion(it, f) {
  if (!it || it.precio_manual || it.rol === "vacio") return it;
  const lista = Number(it.precio_lista);
  if (!Number.isFinite(lista) || lista <= 0) return it;
  const { rec, des } = factorCondicionFacturar(f);
  it.precio_unitario = precioConCondicion(lista, f);
  it.recargo_pct = rec;
  it.descuento_pct = des;
  return it;
}

function aplicarCondicionFacturar(f) {
  const { cond } = factorCondicionFacturar(f);
  if (!cond) return;
  f.condicion_pago_id = cond.id;
  f.modoPago = esGeneraDeudaCond(cond) ? "cuenta" : "contado";
  if (f.modoPago === "cuenta") f.medioPago = "cuenta_corriente";
  (f.items || []).forEach((it) => aplicarPrecioItemCondicion(it, f));
}

function htmlPctPrecioFacturar(it, f) {
  if (!it || it.rol === "vacio") return "";
  const { rec, des } = factorCondicionFacturar(f);
  if (it.precio_manual) {
    return rec || des ? `<small class="fac-pct-rec">precio editado</small>` : "";
  }
  if (rec > 0 && des > 0) return `<small class="fac-pct-rec">+${esc(String(rec).replace(".", ","))}% / −${esc(String(des).replace(".", ","))}%</small>`;
  if (rec > 0) return `<small class="fac-pct-rec">+${esc(String(rec).replace(".", ","))}%</small>`;
  if (des > 0) return `<small class="fac-pct-des">−${esc(String(des).replace(".", ","))}%</small>`;
  return "";
}

function totalFacturarItems(items) {
  return Math.round((items || []).reduce((s, it) => s + Number(it.cantidad || 0) * Number(it.precio_unitario || 0), 0) * 100) / 100;
}

function ivaConfigFacturar() {
  const cfg = state.config || {};
  let alicuota = Number(String(cfg.iva_alicuota || "21").replace(",", "."));
  if (!Number.isFinite(alicuota) || alicuota < 0) alicuota = 21;
  const conIva = String(cfg.precios_con_iva ?? "1") !== "0";
  return { alicuota, conIva };
}

function totalesFacturar(f) {
  const { cond } = factorCondicionFacturar(f);
  const sub = totalFacturarItems(f.items);
  let total = sub;
  const { alicuota, conIva } = ivaConfigFacturar();
  const esC = f.tipo === "factura_c" || String(state.config?.afip_condicion || "").includes("mono");
  let neto = total;
  let iva = 0;
  let alic = alicuota;
  let grupos = [];
  if (esC) {
    alic = 0;
  } else {
    const porAlic = new Map();
    for (const it of f.items || []) {
      const a = alicuotaItemFacturar(it) ?? alicuota;
      const s = Number(it.cantidad || 0) * Number(it.precio_unitario || 0);
      porAlic.set(a, (porAlic.get(a) || 0) + (conIva ? s : s * (1 + a / 100)));
    }
    for (const [a, tot] of porAlic) {
      const t = Math.round(tot * 100) / 100;
      if (Math.abs(t) < 0.005) continue;
      const n = a > 0 ? Math.round((t / (1 + a / 100)) * 100) / 100 : t;
      grupos.push({ alicuota: a, total: t, neto: n, iva: Math.round((t - n) * 100) / 100 });
    }
    grupos.sort((x, y) => y.alicuota - x.alicuota);
    if (grupos.length) {
      total = Math.round(grupos.reduce((s, g) => s + g.total, 0) * 100) / 100;
      neto = Math.round(grupos.reduce((s, g) => s + g.neto, 0) * 100) / 100;
      iva = Math.round(grupos.reduce((s, g) => s + g.iva, 0) * 100) / 100;
      alic = grupos.length === 1 ? grupos[0].alicuota : alicuota;
    }
  }
  return {
    sub,
    rec: 0,
    des: 0,
    total,
    neto,
    iva,
    alicuota: alic,
    grupos,
    preciosConIva: conIva,
    cond,
  };
}

function fmtAlic(a) {
  return String(Number(a)).replace(".", ",") + "%";
}

function parseCapacidadM3(cap) {
  const raw = String(cap || "").trim();
  const bad = /^(l|xl|m|p|m60|m50|99|98|97|96|95|01)$/i;
  if (!raw || bad.test(raw)) return null;
  const s = raw.replace(",", ".").toLowerCase().replace(/\s*m³?\s*/g, "");
  if (!s) return null;
  if (s.includes("/")) {
    const [a, b] = s.split("/");
    const n = Number(a) / Number(b);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
  }
  const m = s.match(/^(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function capacidadDesdeDescripcion(desc, grupo) {
  const d = String(desc || "").toUpperCase().replace(/³/g, "3");
  let m = d.match(/(\d+[.,]?\d*)\s*M\s*3\b/);
  if (m) return parseCapacidadM3(m[1]);
  m = d.match(/(\d+[.,]?\d*)\s*K\s*G\.?\b/);
  if (m) return parseCapacidadM3(m[1]);
  const g = String(grupo || "").toUpperCase();
  if (/\bGRANDE\b/.test(d)) {
    if (/OXIMED|MEDICINAL/.test(d + " " + g)) return 6;
    return 10;
  }
  if (/\bCHICO\b|\bCHICA\b/.test(d)) return 1;
  return null;
}

function capacidadEfectivaTubo(t) {
  return parseCapacidadM3(t?.capacidad)
    || capacidadDesdeDescripcion(t?.articulo_descripcion || t?.descripcion, t?.grupo)
    || null;
}

function slugGasDesdeGrupo(grupo, descripcion, gas) {
  const raw = `${gas || ""} ${grupo || ""} ${descripcion || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const reglas = [
    ["OXIMED", "oxigeno_medicinal"],
    ["OXIGENO MEDICINAL", "oxigeno_medicinal"],
    ["O2 MED", "oxigeno_medicinal"],
    ["OXIGENO", "oxigeno"],
    ["OXIGEN", "oxigeno"],
    [" O2 ", "oxigeno"],
    ["CO2", "co2"],
    ["CARBONICO", "co2"],
    ["NITROGENO", "nitrogeno"],
    [" N2 ", "nitrogeno"],
    ["ARGON", "argon"],
    ["ATHAL", "athal"],
    ["HELIO", "helio"],
    ["ACETILEN", "acetileno"],
    ["C2H2", "acetileno"],
  ];
  const padded = ` ${raw} `;
  for (const [k, slug] of reglas) {
    if (padded.includes(` ${k} `) || raw.includes(k) || raw === k.trim()) return slug;
  }
  return "";
}

function precioGasPorSlug(precios, slug) {
  if (!slug) return null;
  return (precios || []).find((p) => p.tipo === "gas" && (p.gas === slug || p.clave === "gas:" + slug)) || null;
}

function precioLineaDesdeTubo(t, precios) {
  const slug = slugGasDesdeGrupo(t.grupo, t.articulo_descripcion || t.descripcion, t.articulo_gas || t.gas);
  const p = precioGasPorSlug(precios, slug);
  const m3 = capacidadEfectivaTubo(t);
  if (!p || !m3) {
    return {
      cantidad: 1,
      precio_unitario: 0,
      precio_caja_clave: p?.clave || "",
      gas_slug: slug,
      m3,
      auto: false,
    };
  }
  const unidad = String(p.unidad || "m3").toLowerCase();
  if (unidad === "kg") {
    return {
      cantidad: m3,
      precio_unitario: Number(p.precio) || 0,
      precio_caja_clave: p.clave,
      gas_slug: slug,
      m3,
      auto: true,
      nota: `${p.nombre} × ${m3} (capacidad; unidad kg — revisá)`,
    };
  }
  return {
    cantidad: m3,
    precio_unitario: Number(p.precio) || 0,
    precio_caja_clave: p.clave,
    gas_slug: slug,
    m3,
    auto: true,
    nota: `${p.nombre} × ${m3} m³`,
  };
}

function htmlFacturarPasos(paso) {
  const pasos = [
    [1, "Cliente"],
    [2, "Condición"],
    [3, "Ítems"],
    [4, "Resumen"],
  ];
  return `<nav class="fac-pasos" aria-label="Pasos">${pasos.map(([n, nom]) =>
    `<span class="fac-paso ${paso === n ? "on" : ""} ${paso > n ? "done" : ""}"><b>${n}</b> ${esc(nom)}</span>`
  ).join('<span class="fac-paso-sep">→</span>')}</nav>`;
}

function htmlChequeForm(prefix, ch, montoHint) {
  const c = ch || {};
  return `
    <div class="card cheque-form" id="${prefix}-cheque">
      <p class="caja-label">Datos del cheque / ECHEQ</p>
      <div class="grid form">
        <div class="field"><label>Tipo</label>
          <select id="${prefix}-ch-tipo">
            <option value="cheque" ${c.tipo !== "echeq" ? "selected" : ""}>Cheque</option>
            <option value="echeq" ${c.tipo === "echeq" ? "selected" : ""}>ECHEQ</option>
          </select>
        </div>
        <div class="field"><label>Número</label><input id="${prefix}-ch-num" value="${esc(c.numero || "")}" required></div>
        <div class="field"><label>Banco</label><input id="${prefix}-ch-banco" value="${esc(c.banco || "")}"></div>
        <div class="field"><label>Librador</label><input id="${prefix}-ch-lib" value="${esc(c.librador || "")}"></div>
        <div class="field"><label>Emisión</label><input id="${prefix}-ch-emi" type="date" value="${esc(c.fecha_emision || "")}"></div>
        <div class="field"><label>Fecha de pago</label><input id="${prefix}-ch-pago" type="date" value="${esc(c.fecha_pago || "")}"></div>
        <div class="field"><label>Monto</label><input id="${prefix}-ch-monto" inputmode="decimal" value="${esc(c.monto || (montoHint != null ? String(montoHint) : ""))}"></div>
      </div>
    </div>`;
}

function leerChequeForm(prefix) {
  return {
    tipo: $("#" + prefix + "-ch-tipo")?.value || "cheque",
    numero: $("#" + prefix + "-ch-num")?.value || "",
    banco: $("#" + prefix + "-ch-banco")?.value || "",
    librador: $("#" + prefix + "-ch-lib")?.value || "",
    fecha_emision: $("#" + prefix + "-ch-emi")?.value || "",
    fecha_pago: $("#" + prefix + "-ch-pago")?.value || "",
    monto: $("#" + prefix + "-ch-monto")?.value || "",
  };
}

async function vistaFacturar(params) {
  setNav("facturar");
  const f = state.facturar || facturarInicial();
  const [ventasData, condData] = await Promise.all([
    f.precios?.length ? Promise.resolve({ precios: f.precios }) : api("/api/caja/ventas").catch(() => ({ precios: [] })),
    api("/api/caja/condiciones").catch(() => ({ condiciones: [] })),
  ]);
  state.facturar = {
    ...facturarInicial(),
    ...f,
    paso: f.paso || 1,
    vacios: f.vacios || [],
    llenos: f.llenos || [],
    hits: [],
    hitIdx: 0,
    precios: ventasData.precios || f.precios || [],
    condiciones: condData.condiciones || [],
  };
  const ventaId = params.get("venta_id");
  if (ventaId && !state.facturar._fromVenta) {
    try {
      const data = await api("/api/caja/ventas/" + ventaId + "/a-comprobante", {
        method: "POST",
        body: { tipo: "factura_x" },
      });
      toast("Comprobante " + (data.comprobante?.numero_txt || "") + " creado a cuenta corriente");
      location.hash = "#/comprobante/" + data.comprobante.id + "/imprimir";
      return;
    } catch (err) {
      toast(err.message, true);
    }
  }
  pintarFacturar();
}

function pintarFacturar() {
  const f = state.facturar;
  if (!f) return;
  const paso = Number(f.paso) || 1;
  if (paso === 1) pintarFacturarPasoCliente();
  else if (paso === 2) pintarFacturarPasoCondicion();
  else if (paso === 3) pintarFacturarPasoItems();
  else pintarFacturarPasoResumen();
  bindFacturarTeclado();
}

function aplicarDocumentoFacturar(doc) {
  const f = state.facturar;
  if (!f) return;
  f.doc = doc === "remito" ? "remito" : "fc";
  if (!f.cliente) return;
  if (f.doc === "remito") {
    f.tipo = "remito_interno";
    f.fiscal = "negro";
  } else if (f.cliente.factura_tipo) {
    f.tipo = cbteDesdeFacturaTipo(f.cliente.factura_tipo);
    f.fiscal = f.tipo === "factura_x" ? "negro" : "blanco";
  } else {
    f.tipo = "factura_b";
    f.fiscal = "blanco";
  }
}

function facSiguiente() {
  const f = state.facturar;
  if (f.paso === 1) {
    if (!f.cliente) { toast("Poné el código de cliente o apretá F4 para buscar", true); return; }
    aplicarDocumentoFacturar(f.doc);
    f.paso = 2;
  } else if (f.paso === 2) {
    const hit = (f.hits || [])[f.hitIdx || 0];
    if (hit) {
      f.condicion_pago_id = hit.id || "";
      if (hit.id) aplicarCondicionFacturar(f);
      else f.modoPago = f.modoPago || "cuenta";
    }
    f.hits = [];
    f.hitIdx = 0;
    f.paso = 3;
  } else if (f.paso === 3) {
    if (f.pendiente) confirmarCantidadFacturar();
    if (f.pendiente) return;
    if (!f.items.length && !f.vacios.length && !f.llenos.length) {
      toast("Cargá al menos un ítem o un tubo", true);
      return;
    }
    if (!f.items.length) toast("Solo tubos de trazabilidad: sumá el gas/ítem a facturar", true);
    f.paso = 4;
  }
  pintarFacturar();
}

function facAtras() {
  const f = state.facturar;
  if (f.paso > 1) {
    f.paso -= 1;
    f.hits = [];
    f.hitIdx = 0;
    pintarFacturar();
  }
}

async function elegirClienteFacturar(id, fila = null) {
  const f = state.facturar;
  const c = fila && Number(fila.id) === Number(id)
    ? fila
    : ((await api("/api/clientes/" + id)).cliente || {});
  f.cliente = {
    id: Number(c.id),
    nombre: c.nombre || "",
    cuit: c.cuit || "",
    codigo: c.codigo || "",
    direccion: c.direccion || "",
    telefono: c.telefono || "",
    localidad: c.localidad || "",
    provincia: c.provincia || "",
    condicion_pago_id: c.condicion_pago_id || null,
    factura_tipo: c.factura_tipo || "",
    rubro: c.rubro === "medicinal" ? "medicinal" : "industrial",
  };
  if (c.condicion_pago_id) {
    f.condicion_pago_id = c.condicion_pago_id;
    aplicarCondicionFacturar(f);
  }
  if (f.doc === "remito") {
    f.tipo = "remito_interno";
    f.fiscal = "negro";
  } else if (c.factura_tipo) {
    f.tipo = cbteDesdeFacturaTipo(c.factura_tipo);
    f.fiscal = f.tipo === "factura_x" ? "negro" : "blanco";
  } else {
    f.tipo = "factura_b";
    f.fiscal = "blanco";
  }
  f.hits = [];
  f.hitIdx = 0;
  f.paso = 2;
  pintarFacturar();
}

function htmlFilaClienteFacturar(c, i, on) {
  return `
    <button type="button" class="fac-cli-row ${on ? "on" : ""}" data-fac="pick-cli" data-id="${c.id}" data-i="${i}">
      <span class="mono">${esc(c.codigo || "—")}</span>
      <span><strong>${esc(c.nombre || "")}</strong></span>
      <span class="mono">${esc(c.cuit || "—")}</span>
      <span>${esc(c.direccion || "—")}${c.localidad ? " · " + esc(c.localidad) : ""}</span>
      <span>${esc(etiquetaFacturaTipo(c.factura_tipo) || "—")}</span>
    </button>`;
}

function htmlTablaClientesFacturar(hits, idx) {
  if (!(hits || []).length) return `<p class="empty">Sin coincidencias.</p>`;
  return `
    <div class="fac-cli-table">
      <div class="fac-cli-head"><span>Código</span><span>Nombre</span><span>CUIT</span><span>Dirección</span><span>Factura</span></div>
      ${hits.map((c, i) => htmlFilaClienteFacturar(c, i, i === idx)).join("")}
    </div>`;
}

async function confirmarCodigoClienteFacturar() {
  const cod = ($("#fac-cli-cod")?.value || "").trim();
  if (!cod) {
    toast("Poné el código o apretá F4 para buscar.", true);
    $("#fac-cli-cod")?.focus();
    return;
  }
  const inp = $("#fac-cli-cod");
  if (inp?.dataset.buscando === "1") return;
  if (inp) { inp.dataset.buscando = "1"; inp.classList.add("buscando"); }
  try {
    const data = await api("/api/clientes?codigo_exacto=" + encodeURIComponent(cod), { label: "Buscando cliente" });
    const hit = elegirClientePorCodigo(data.clientes, cod);
    if (inp) { inp.dataset.buscando = ""; inp.classList.remove("buscando"); }
    if (hit.error) { toast(hit.error, true); return; }
    if (!hit.cli) {
      toast("No hay cliente con ese código. F4 para buscar por nombre, dirección o CUIT.", true);
      return;
    }
    await elegirClienteFacturar(hit.cli.id, hit.cli);
  } catch (e) {
    if (inp) { inp.dataset.buscando = ""; inp.classList.remove("buscando"); }
    toast(e.message, true);
  }
}

function pintarListaF4Cliente() {
  const st = f4Cliente;
  const box = $("#fac-f4-hits");
  if (!st || !box) return;
  box.innerHTML = htmlTablaClientesFacturar(st.hits, st.idx);
  box.querySelectorAll("[data-fac=pick-cli]").forEach((btn) => {
    btn.onclick = () => {
      const fila = (st.hits || [])[Number(btn.dataset.i)];
      elegirClienteFacturar(btn.dataset.id, fila).then(() => cerrarModal()).catch((e) => toast(e.message, true));
    };
  });
  box.querySelector(".fac-cli-row.on")?.scrollIntoView({ block: "nearest" });
}

function abrirF4ClienteFacturar() {
  f4Cliente = { campo: f4Cliente?.campo || "nombre", q: "", hits: [], idx: 0 };
  abrirModal(`
    <h2>Buscar cliente</h2>
    <p class="lead">Elegí un campo, escribí y confirmá con <b>Enter</b>. <b>Esc</b> cierra.</p>
    <div class="fac-f4-filtros">
      <div class="field">
        <label>Buscar por</label>
        <select id="fac-f4-campo">
          <option value="nombre" ${f4Cliente.campo === "nombre" ? "selected" : ""}>Nombre</option>
          <option value="codigo" ${f4Cliente.campo === "codigo" ? "selected" : ""}>Código</option>
          <option value="direccion" ${f4Cliente.campo === "direccion" ? "selected" : ""}>Dirección</option>
          <option value="cuit" ${f4Cliente.campo === "cuit" ? "selected" : ""}>CUIT</option>
        </select>
      </div>
      <div class="field">
        <label>Texto</label>
        <input id="fac-f4-q" type="search" autocomplete="off" placeholder="Escribí para filtrar…">
      </div>
    </div>
    <div id="fac-f4-hits"></div>`);
  document.querySelector(".modal-back")?.classList.add("fac-f4-back");
  const buscar = async () => {
    const campo = $("#fac-f4-campo")?.value || "nombre";
    const term = ($("#fac-f4-q")?.value || "").trim();
    f4Cliente.campo = campo;
    f4Cliente.q = term;
    if (term.length < 1) {
      f4Cliente.hits = [];
      f4Cliente.idx = 0;
      pintarListaF4Cliente();
      return;
    }
    try {
      const data = await api("/api/clientes?campo=" + encodeURIComponent(campo) + "&q=" + encodeURIComponent(term));
      f4Cliente.hits = (data.clientes || []).slice(0, 40);
      f4Cliente.idx = 0;
      pintarListaF4Cliente();
    } catch (e) { toast(e.message, true); }
  };
  let t;
  $("#fac-f4-campo").onchange = () => { $("#fac-f4-q")?.focus(); buscar(); };
  $("#fac-f4-q").oninput = () => { clearTimeout(t); t = setTimeout(buscar, 140); };
  pintarListaF4Cliente();
  $("#fac-f4-q")?.focus();
}

function pintarFacturarPasoCliente() {
  app().innerHTML = `
    <div class="fac-solo fac-solo-cli">
      ${htmlFacturarPasos(1)}
      <div class="fac-nav-row">
        <a class="btn ghost" href="#/ventas">← Ventas</a>
      </div>
      <h1>Código de cliente</h1>
      <p class="lead">Escribí el código y <b>Enter</b>. Si no lo tenés, <b>F4</b> abre la búsqueda por nombre, código, dirección o CUIT.</p>
      <div class="fac-codigo-row">
        <input id="fac-cli-cod" class="fac-focus fac-big-input" autocomplete="off" placeholder="Código…">
        <button type="button" class="btn secondary" data-fac="f4">F4 Buscar</button>
      </div>
      <label class="fac-cae-check">
        <input type="checkbox" id="fac-solicitar-cae" ${state.facturar?.doc !== "remito" ? "checked" : ""}>
        Solicitar CAE
      </label>
      <p class="lead fac-cae-hint">${state.facturar?.doc === "remito" ? "Sin CAE sale un remito." : "Con CAE sale la factura del cliente."}</p>
    </div>`;
  app().onclick = onFacturarClick;
  $("#fac-solicitar-cae")?.addEventListener("change", (e) => {
    aplicarDocumentoFacturar(e.target.checked ? "fc" : "remito");
    const hint = document.querySelector(".fac-cae-hint");
    if (hint) hint.textContent = e.target.checked ? "Con CAE sale la factura del cliente." : "Sin CAE sale un remito.";
  });
  $("#fac-cli-cod")?.focus();
}

function pintarFacturarPasoCondicion() {
  const f = state.facturar;
  const conds = [
    { id: "", nombre: "Sin condición (manual)", genera_deuda: 0, plazo_dias: 0, recargo_pct: 0, descuento_pct: 0 },
    ...(f.condiciones || []),
  ];
  let idx = conds.findIndex((c) => String(c.id) === String(f.condicion_pago_id || ""));
  if (idx < 0) idx = 0;
  f.hitIdx = idx;
  f.hits = conds;
  const tipoLabel = ({ factura_a: "Factura A", factura_b: "Factura B", factura_c: "Factura C", factura_x: "Factura X" })[f.tipo] || f.tipo;
  app().innerHTML = `
    <div class="fac-solo">
      ${htmlFacturarPasos(2)}
      <div class="fac-nav-row">
        <button type="button" class="btn ghost" data-fac="back">← Atrás (Esc)</button>
      </div>
      <h1>Condición de pago</h1>
      <div class="fiscal-switch">
        <button type="button" class="btn big-soft ${f.doc !== "remito" ? "on" : ""}" data-fac="doc" data-d="fc">FC con CAE</button>
        <button type="button" class="btn big-soft ${f.doc === "remito" ? "on" : ""}" data-fac="doc" data-d="remito">Remito</button>
      </div>
      <p class="fac-cli-mini">${esc(f.cliente?.codigo ? f.cliente.codigo + " · " : "")}${esc(f.cliente?.razon_social || f.cliente?.nombre || "")}
        · CUIT ${esc(f.cliente?.cuit || "—")} · ${esc(f.doc === "remito" ? "Remito" : tipoLabel)}
        · ${esc(f.doc === "remito" ? "Sin CAE" : textoPuntoVenta(f.cliente?.rubro))}</p>
      <p class="lead">↑↓ elegí · <b>Enter</b> confirma y sigue. El <b>nombre</b> es el que sale en la factura.</p>
      <ul id="fac-hits" class="fac-hits fac-hits-cond">
        ${conds.map((c, i) => {
          const deFicha = Boolean(f.cliente?.condicion_pago_id) && String(c.id) === String(f.cliente.condicion_pago_id);
          return `
          <li class="${i === f.hitIdx ? "on" : ""} ${deFicha ? "de-ficha" : ""}" data-fac="pick-cond" data-id="${esc(String(c.id))}" data-i="${i}">
            <strong>${esc(c.nombre)}${deFicha ? ` <em class="fac-ficha-tag">Ficha del cliente</em>` : ""}</strong>
            <small>${c.id === "" ? "Elegís después si es cta. cte. o contado" : (esGeneraDeudaCond(c) ? "Suma a cuenta corriente" : "Cobro al contado")}</small>
          </li>`;
        }).join("")}
      </ul>
      <p class="lead fac-hint-cfg">Altas y nombres: Catálogo → Mantenimiento</p>
    </div>`;
  app().onclick = onFacturarClick;
  document.querySelector("#fac-hits li.on")?.scrollIntoView({ block: "nearest" });
}

function htmlItemsFacturar(f) {
  return `
    <div class="card table-wrap fac-items">
      <table>
        <thead><tr><th></th><th>Descripción</th><th>Cant.</th><th>P. unit.</th><th>Subtotal</th><th></th></tr></thead>
        <tbody>
          ${f.items.map((it, i) => `
            <tr>
              <td>${it.es_tubo ? `<span class="badge ${it.rol === "vacio" ? "vacio" : "cargado"}">${it.rol === "vacio" ? "Vacío" : "Lleno"}</span>` : (it.articulo_id ? `<span class="badge">Art.</span>` : "")}</td>
              <td>
                <input class="fac-edit" data-fac-edit="desc" data-i="${i}" value="${esc(it.descripcion)}">
                ${alicuotaItemFacturar(it) != null ? `<span class="badge badge-iva">IVA ${fmtAlic(alicuotaItemFacturar(it))}</span>` : ""}
                ${it.nota_precio ? `<br><small class="lead">${esc(it.nota_precio)}</small>` : ""}
              </td>
              <td><input class="fac-edit mono" data-fac-edit="cant" data-i="${i}" inputmode="decimal" value="${esc(fmtCantCaja(it.cantidad))}" style="width:5.5rem"></td>
              <td>
                <div class="fac-pu-wrap">
                  ${htmlPctPrecioFacturar(it, f)}
                  <input class="fac-edit mono" data-fac-edit="pu" data-i="${i}" inputmode="decimal" value="${esc(String(it.precio_unitario).replace(".", ","))}" style="width:7rem">
                </div>
              </td>
              <td class="mono"><strong>${money(Number(it.cantidad) * Number(it.precio_unitario))}</strong></td>
              <td><button type="button" class="btn ghost" data-fac="del-item" data-i="${i}">Quitar</button></td>
            </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin líneas de factura todavía.</td></tr>`}
        </tbody>
      </table>
    </div>
    ${(f.tubosAbiertos || (f.vacios || []).length || (f.llenos || []).length) ? `<div class="fac-tubos-box">
      <div><strong>Vacíos dejados</strong>
        <div class="fac-chips">${(f.vacios || []).map((n, i) => `<span class="fac-chip">${esc(n)} <button type="button" data-fac="del-vacio" data-i="${i}" aria-label="Quitar">×</button></span>`).join("") || "<small class=\"empty\">Ninguno</small>"}</div>
      </div>
      <div><strong>Llenos que lleva</strong>
        <div class="fac-chips">${(f.llenos || []).map((n, i) => `<span class="fac-chip">${esc(n)} <button type="button" data-fac="del-lleno" data-i="${i}" aria-label="Quitar">×</button></span>`).join("") || "<small class=\"empty\">Ninguno</small>"}</div>
      </div>
    </div>` : ""}`;
}

function htmlPendienteFacturar(f) {
  const p = f.pendiente;
  if (!p) return "";
  const cant = Number(p.cantidad) || 0;
  const sub = cant * Number(p.precio_unitario || 0);
  return `
    <div class="fac-linea-pendiente">
      <div>
        <strong>${esc(p.descripcion)}</strong>
        <br><small class="lead">Cantidad y Enter. Esc cancela.</small>
      </div>
      <label>Cantidad
        <input id="fac-cant-linea" inputmode="decimal" autocomplete="off" value="${esc(fmtCantCaja(p.cantidad || 1))}">
      </label>
      <span class="fac-sub-live">Subtotal <b id="fac-sub-linea">${money(sub)}</b></span>
    </div>`;
}

function pintarFacturarPasoItems() {
  const f = state.facturar;
  f.hits = [];
  const tot = totalesFacturar(f);
  app().innerHTML = `
    <div class="fac-solo fac-solo-items">
      ${htmlFacturarPasos(3)}
      <div class="fac-nav-row">
        <button type="button" class="btn ghost" data-fac="back">← Atrás (Esc)</button>
        <button type="button" class="btn copper" data-fac="next">Siguiente · resumen (F2)</button>
      </div>
      <h1>Ítems de la factura</h1>
      <p class="lead"><b>Código</b> + Enter, después la <b>cantidad</b> + Enter · <b>F4</b> busca por código, nombre o CUIT · <b>F2</b> resumen${f.tubosAbiertos ? " · <b>Shift+Enter</b> tubo vacío" : ""}${(() => {
        const { rec, des, cond } = factorCondicionFacturar(f);
        if (rec > 0) return ` · precios con <b>+${String(rec).replace(".", ",")}%</b>${cond ? " (" + esc(cond.nombre) + ")" : ""}`;
        if (des > 0) return ` · precios con <b>−${String(des).replace(".", ",")}%</b>`;
        return "";
      })()}</p>
      <input id="fac-scan" class="fac-focus fac-big-input" name="codigo-item-factura" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-autocomplete="none" placeholder="Código de artículo…" value="${esc(f.artQ || "")}">
      ${htmlPendienteFacturar(f)}
      <div class="fac-tubos-accion">
        <button type="button" class="btn secondary" data-fac="tubos">${f.tubosAbiertos ? "Ocultar tubos" : "Despacho y recepción de tubos"}</button>
        <small class="lead">${f.tubosAbiertos ? "Cargá los vacíos que deja el cliente y los llenos que se lleva." : "Los tubos vacíos y llenos se cargan al abrir esta función."}</small>
      </div>
      ${f.tubosAbiertos ? `<div class="fac-mano-row">
        <input id="fac-vacio-m" placeholder="Nº tubo vacío (opcional) + Enter">
        <input id="fac-lleno-m" placeholder="Nº tubo lleno (opcional) + Enter">
      </div>` : ""}
      ${htmlItemsFacturar(f)}
      <p class="fac-total-line">Total parcial <strong>${money(tot.total)}</strong> · F2 resumen</p>
    </div>`;
  app().onclick = onFacturarClick;
  app().onchange = onFacturarEdit;
  app().oninput = onFacturarEdit;
  const scan = $("#fac-scan");
  scan.oninput = () => { state.facturar.artQ = scan.value; };
  scan.onkeydown = (ev) => {
    if (ev.key === "F4") {
      ev.preventDefault();
      abrirBuscadorArticulosFacturar();
      return;
    }
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (ev.shiftKey && !state.facturar?.tubosAbiertos) {
        toast("Activá despacho y recepción para cargar tubos", true);
        return;
      }
      const rol = ev.shiftKey ? "vacio" : "lleno";
      confirmarHitOScanFacturar(rol).catch((e) => toast(e.message, true));
    }
  };
  $("#fac-vacio-m")?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); agregarNumeroManualFacturar("vacio"); }
  });
  $("#fac-lleno-m")?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); agregarNumeroManualFacturar("lleno"); }
  });
  const cant = $("#fac-cant-linea");
  if (cant && f.pendiente) {
    cant.oninput = () => {
      const n = parseMonto(cant.value);
      const pu = Number(state.facturar.pendiente?.precio_unitario || 0);
      const el = $("#fac-sub-linea");
      if (el) el.textContent = money((Number.isFinite(n) && n > 0 ? n : 0) * pu);
    };
    cant.onkeydown = (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        confirmarCantidadFacturar();
      }
    };
    cant.focus();
    cant.select();
  } else {
    scan.focus();
  }
}

function onFacturarEdit(ev) {
  const el = ev.target.closest("[data-fac-edit]");
  if (!el || !state.facturar) return;
  const i = Number(el.dataset.i);
  const it = state.facturar.items[i];
  if (!it) return;
  const kind = el.dataset.facEdit;
  if (kind === "desc") it.descripcion = el.value;
  if (kind === "cant") {
    const n = parseMonto(el.value);
    if (Number.isFinite(n) && n > 0) it.cantidad = n;
  }
  if (kind === "pu") {
    const n = parseMonto(el.value);
    if (Number.isFinite(n) && n >= 0) {
      it.precio_unitario = n;
      it.precio_manual = true;
    }
  }
  if (ev.type === "change") pintarFacturar();
}

function gasesFacturarMatch(term, precios) {
  const q = String(term || "").trim().toLowerCase();
  if (!q) return [];
  return (precios || [])
    .filter((p) => p.tipo === "gas")
    .filter((p) => {
      const cod = String(p.codigo || "").toLowerCase();
      const nom = String(p.nombre || "").toLowerCase();
      const gas = String(p.gas || "").toLowerCase();
      return cod === q || cod.startsWith(q) || nom.includes(q) || gas === q || ("gas:" + gas) === q;
    })
    .slice(0, 6);
}

function buscarHitsFacturar() {
  const f = state.facturar;
  if (!f) return;
  f.hits = [];
  f.hitIdx = 0;
}

async function confirmarHitOScanFacturar(rol) {
  const f = state.facturar;
  const q = ($("#fac-scan")?.value || f.artQ || "").trim();
  if (!q) return;
  const qLow = q.toLowerCase();
  const qN = sinAcentos(q);
  const gas = (f.precios || []).find((p) => p.tipo === "gas" && (
    String(p.codigo || "").toLowerCase() === qLow || String(p.gas || "").toLowerCase() === qN || sinAcentos(p.nombre) === qN
  ));
  if (gas) {
    await aplicarHitFacturar({ kind: "gas", raw: gas, id: gas.clave }, "lleno");
    return;
  }
  const [arts, tub] = await Promise.all([
    api("/api/articulos?modo=codigo&q=" + encodeURIComponent(q)),
    api("/api/tubos?solo=numero&q=" + encodeURIComponent(q)),
  ]);
  const exactos = (arts.articulos || []).filter((x) => String(x.codigo || "").toLowerCase() === qLow);
  const generico = exactos.find((x) => !Number(x.es_tubo));
  if (generico) {
    await aplicarHitFacturar({ kind: "articulo", raw: generico, id: generico.id }, "lleno");
    return;
  }
  const t = (tub.tubos || []).find((x) => String(x.numero || "").toLowerCase() === qLow);
  if (t) {
    if (!f.tubosAbiertos) {
      toast("Activá despacho y recepción para cargar tubos", true);
      return;
    }
    await aplicarHitFacturar({ kind: "tubo", raw: t, id: t.id, numero: t.numero }, rol);
    return;
  }
  if (exactos[0]) {
    await aplicarHitFacturar({ kind: "articulo", raw: exactos[0], id: exactos[0].id }, "lleno");
    return;
  }
  abrirBuscadorArticulosFacturar(q);
}

function sinAcentos(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function badgeArticuloFacturar(a) {
  return Number(a.es_tubo) ? "Gas / envase" : "Artículo";
}

function abrirBuscadorArticulosFacturar(textoInicial = "") {
  let modo = /[a-záéíóúñ]{3,}/i.test(textoInicial) ? "nombre" : "codigo";
  let lista = [];
  const titulos = { codigo: "Código", nombre: "Nombre", cuit: "CUIT" };
  const pintar = () => {
    const box = $("#art-pop-res");
    if (!box) return;
    box.innerHTML = lista.map((h, i) => `
      <button type="button" class="btn big-soft cli-pick" data-pick="${i}">
        <strong>${esc(h.badge)} · ${esc(h.label)}</strong>
        <small>${esc(h.sub || "")}</small>
      </button>`).join("") || `<p class="empty">Sin coincidencias en ${esc(titulos[modo] || modo).toLowerCase()}.</p>`;
    box.querySelectorAll("[data-pick]").forEach((b) => {
      b.onclick = () => {
        const h = lista[Number(b.dataset.pick)];
        if (!h) return;
        cerrarModal();
        aplicarHitFacturar(h.hit, h.rol || "lleno").catch((e) => toast(e.message, true));
      };
    });
  };
  const buscar = async () => {
    const q = ($("#art-pop-q")?.value || "").trim();
    lista = [];
    if (q.length < 1) { pintar(); return; }
    try {
      const f = state.facturar;
      if (modo === "cuit") {
        const data = await api("/api/tubos?cuit=" + encodeURIComponent(q));
        lista = (data.tubos || []).slice(0, 20).map((t) => ({
          badge: "CUIT",
          label: String(t.numero || ""),
          sub: `${t.cliente_nombre || "Sin cliente"} · ${t.cliente_cuit || ""} · ${t.articulo_descripcion || t.grupo || ""}`,
          rol: "lleno",
          hit: { kind: "tubo", raw: t, id: t.id, numero: t.numero },
        }));
      } else if (modo === "nombre") {
        const qn = sinAcentos(q);
        const gases = (f.precios || []).filter((p) => (p.tipo === "gas" || p.tipo === "regulador")
          && (sinAcentos(p.nombre).includes(qn) || sinAcentos(p.gas).includes(qn)));
        const arts = await api("/api/articulos?modo=nombre&q=" + encodeURIComponent(q));
        lista = [
          ...gases.slice(0, 8).map((g) => ({
            badge: g.tipo === "regulador" ? "Reg" : "Gas",
            label: g.nombre || g.gas,
            sub: g.codigo ? `Código ${g.codigo}` : "Precio de caja",
            rol: "lleno",
            hit: { kind: "gas", raw: g, id: g.clave },
          })),
          ...(arts.articulos || []).slice(0, 16).map((a) => ({
            badge: badgeArticuloFacturar(a),
            label: a.descripcion || "",
            sub: a.codigo ? `Código ${a.codigo}` : "",
            rol: "lleno",
            hit: { kind: "articulo", raw: a, id: a.id },
          })),
        ];
      } else {
        const gases = (f.precios || []).filter((p) => (p.tipo === "gas" || p.tipo === "regulador") && (
          String(p.codigo || "").toLowerCase().startsWith(q.toLowerCase())
          || String(p.gas || "").toLowerCase().startsWith(q.toLowerCase())
        ));
        const arts = await api("/api/articulos?modo=codigo&q=" + encodeURIComponent(q));
        lista = [
          ...gases.slice(0, 8).map((g) => ({
            badge: g.tipo === "regulador" ? "Reg" : "Gas",
            label: g.codigo || g.gas,
            sub: g.nombre || "",
            rol: "lleno",
            hit: { kind: "gas", raw: g, id: g.clave },
          })),
          ...(arts.articulos || []).slice(0, 16).map((a) => ({
            badge: badgeArticuloFacturar(a),
            label: a.codigo || "",
            sub: a.descripcion || "",
            rol: "lleno",
            hit: { kind: "articulo", raw: a, id: a.id },
          })),
        ];
      }
      pintar();
    } catch (e) { toast(e.message, true); }
  };
  abrirModal(`
    <h2>Buscar para la factura</h2>
    <p class="lead">Solo por código, nombre o CUIT. Enter elige el primero.</p>
    <div class="fiscal-switch" id="art-pop-modos">
      <button type="button" class="btn big-soft ${modo === "codigo" ? "on" : ""}" data-art-modo="codigo">Por código</button>
      <button type="button" class="btn big-soft ${modo === "nombre" ? "on" : ""}" data-art-modo="nombre">Por nombre</button>
      <button type="button" class="btn big-soft" data-art-modo="cuit">Por CUIT</button>
    </div>
    <div class="field"><label id="art-pop-label">${titulos[modo]}</label>
      <input id="art-pop-q" autocomplete="off" placeholder="${modo === "nombre" ? "Nombre del artículo…" : "Código de artículo…"}" value="${esc(textoInicial)}" autofocus>
    </div>
    <div id="art-pop-res" class="cli-popup-lista"></div>`);
  let timer;
  const q = $("#art-pop-q");
  if (textoInicial) buscar();
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(buscar, 160); };
  q.onkeydown = (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      const first = document.querySelector("#art-pop-res [data-pick]");
      if (first) first.click();
    }
  };
  document.querySelectorAll("[data-art-modo]").forEach((b) => {
    b.onclick = () => {
      modo = b.dataset.artModo || "codigo";
      document.querySelectorAll("[data-art-modo]").forEach((x) => x.classList.toggle("on", x.dataset.artModo === modo));
      const lab = $("#art-pop-label");
      if (lab) lab.textContent = titulos[modo] || "Código";
      if (q) {
        q.placeholder = modo === "nombre" ? "Nombre del artículo…" : (modo === "cuit" ? "CUIT del cliente…" : "Código de artículo…");
        q.focus();
      }
      buscar();
    };
  });
  q.focus();
}

function prepararLineaFacturar(item) {
  const f = state.facturar;
  if (!item) return;
  f.pendiente = item;
  f.artQ = "";
  f.hits = [];
  f.hitIdx = 0;
  pintarFacturar();
}

function confirmarCantidadFacturar() {
  const f = state.facturar;
  const p = f.pendiente;
  if (!p) return false;
  const raw = $("#fac-cant-linea")?.value ?? p.cantidad;
  const n = parseMonto(raw);
  if (!Number.isFinite(n) || !(n > 0)) {
    toast("Indicá la cantidad que se lleva", true);
    $("#fac-cant-linea")?.focus();
    return false;
  }
  const item = { ...p, cantidad: n };
  if (item.es_tubo && item.rol !== "vacio" && item.gas_nombre) {
    item.descripcion = `${item.gas_nombre} ${fmtCantCaja(n)} m³ · tubo ${item.tubo_numero}`;
  }
  if (item.es_tubo) anotarTuboFacturar(item);
  f.items.push(item);
  f.pendiente = null;
  const sub = Math.round(n * Number(item.precio_unitario || 0) * 100) / 100;
  toast(`${item.descripcion} · subtotal ${money(sub)}`);
  pintarFacturar();
  return true;
}

function anotarTuboFacturar(item) {
  const f = state.facturar;
  const num = String(item.tubo_numero || "").trim();
  if (!num) return;
  if (item.rol === "vacio") {
    if (!(f.vacios || []).includes(num)) f.vacios = [...(f.vacios || []), num];
  } else if (!(f.llenos || []).includes(num)) {
    f.llenos = [...(f.llenos || []), num];
  }
}

async function aplicarHitFacturar(hit, rol) {
  const f = state.facturar;
  if (!hit) return;
  if (hit.kind === "tubo") {
    const item = armarTuboFacturar(hit.raw, rol || "lleno");
    if (!item) return;
    prepararLineaFacturar(item);
    return;
  }
  if (hit.kind === "gas") {
    const g = hit.raw;
    const esReg = g.tipo === "regulador" || String(g.clave || "").startsWith("reg:");
    const u = esReg ? "u" : (String(g.unidad || "m3").toLowerCase() === "kg" ? "kg" : "m³");
    const lista = Number(g.precio) || 0;
    const { rec } = factorCondicionFacturar(f);
    prepararLineaFacturar({
      descripcion: `${g.codigo ? g.codigo + " · " : ""}${g.nombre || g.gas}`.trim(),
      cantidad: 1,
      precio_lista: lista,
      precio_unitario: precioConCondicion(lista, f),
      precio_caja_clave: g.clave,
      codigo: g.codigo || "",
      gas_slug: g.gas,
      es_tubo: false,
      nota_precio: rec
        ? `Lista ${money(lista)} / ${u} · recargo +${String(rec).replace(".", ",")}% incluido (editable)`
        : `Precio de caja por ${u}`,
    });
    return;
  }
  if (hit.kind === "articulo") {
    const a = hit.raw;
    const desc = `${a.codigo ? a.codigo + " · " : ""}${String(a.descripcion || "").replace(/\s{2,}/g, " ").trim()}`.trim();
    const propio = Number(a.precio) || 0;
    if (Number(a.es_tubo) && !(propio > 0)) {
      const prec = precioLineaDesdeTubo({ ...a, articulo_descripcion: a.descripcion }, f.precios);
      const gasP = precioGasPorSlug(f.precios, prec.gas_slug);
      const lista = Number(prec.precio_unitario) || Number(gasP?.precio) || 0;
      const { rec } = factorCondicionFacturar(f);
      prepararLineaFacturar({
        descripcion: desc,
        cantidad: prec.cantidad || 1,
        precio_lista: lista,
        precio_unitario: precioConCondicion(lista, f),
        precio_caja_clave: prec.precio_caja_clave || "",
        articulo_id: a.id,
        iva_alicuota: alicuotaItemFacturar(a),
        es_tubo: false,
        nota_precio: prec.auto
          ? (rec ? `${prec.nota} · lista ${money(lista)} · +${String(rec).replace(".", ",")}% incluido` : prec.nota)
          : gasP
            ? `${gasP.nombre} por ${gasP.unidad === "kg" ? "kg" : "m³"}: poné la cantidad. Los números de tubo son opcionales.`
            : "Sin precio automático: completá cantidad y precio. Los números de tubo son opcionales.",
      });
      return;
    }
    prepararLineaFacturar({
      descripcion: desc,
      cantidad: 1,
      precio_lista: propio,
      precio_unitario: precioConCondicion(propio, f),
      codigo: a.codigo || "",
      nota_precio: propio > 0 ? "" : "Artículo sin precio: completá el P. unit.",
      articulo_id: a.id,
      iva_alicuota: alicuotaItemFacturar(a),
      es_tubo: false,
    });
  }
}

function armarTuboFacturar(t, rol) {
  const f = state.facturar;
  rol = rol === "vacio" ? "vacio" : "lleno";
  const num = String(t.numero || "").trim();
  if (!num) return null;
  const ya = (it) => (t.id && Number(it.tubo_id) === Number(t.id)) || String(it.tubo_numero || "") === num;
  if (rol === "vacio") {
    if ((f.items || []).some((it) => ya(it) && it.rol === "vacio") || (f.pendiente && ya(f.pendiente) && f.pendiente.rol === "vacio")) {
      toast("Ese vacío ya está", true);
      return null;
    }
    return {
      descripcion: `Tubo vacío ${num} · ${t.articulo_descripcion || t.grupo || ""}`.trim(),
      cantidad: 1,
      precio_unitario: 0,
      tubo_id: t.id || null,
      tubo_numero: num,
      rol: "vacio",
      es_tubo: true,
      grupo: t.grupo || "",
      capacidad: t.capacidad || "",
      articulo_id: t.articulo_id || null,
      nota_precio: "Trazabilidad · sin cargo de gas",
    };
  }
  if ((f.items || []).some((it) => ya(it) && it.rol !== "vacio") || (f.pendiente && ya(f.pendiente) && f.pendiente.rol !== "vacio")) {
    toast("Ese lleno ya está en la factura", true);
    return null;
  }
  const propio = Number(t.articulo_precio) || 0;
  const prec = propio > 0
    ? { cantidad: 1, precio_unitario: propio, auto: false, precio_caja_clave: "", gas_slug: "", nota: "" }
    : precioLineaDesdeTubo(t, f.precios);
  const nomGas = prec.gas_slug
    ? ((f.precios || []).find((p) => p.clave === "gas:" + prec.gas_slug)?.nombre || prec.gas_slug)
    : (t.articulo_descripcion || t.grupo || "Gas");
  const lista = Number(prec.precio_unitario) || 0;
  const { rec } = factorCondicionFacturar(f);
  return {
    descripcion: prec.auto
      ? `${nomGas} · tubo ${num}`
      : `Tubo ${num} · ${t.articulo_descripcion || t.grupo || ""}`.trim(),
    cantidad: prec.cantidad || 1,
    precio_lista: lista,
    precio_unitario: precioConCondicion(lista, f),
    tubo_id: t.id || null,
    tubo_numero: num,
    rol: "lleno",
    es_tubo: true,
    grupo: t.grupo || "",
    capacidad: t.capacidad || "",
    articulo_id: t.articulo_id || null,
    gas_nombre: prec.auto ? nomGas : "",
    precio_caja_clave: prec.precio_caja_clave || "",
    nota_precio: prec.auto
      ? (rec ? `${prec.nota} · lista ${money(lista)} · +${String(rec).replace(".", ",")}% incluido` : prec.nota)
      : propio > 0 ? "Precio del artículo" : "Sin precio automático — completá cant. y P.U. (gas × m³)",
  };
}

function pushTuboFacturar(t, rol) {
  const item = armarTuboFacturar(t, rol);
  if (!item) return;
  anotarTuboFacturar(item);
  state.facturar.items.push(item);
  toast(item.rol === "vacio" ? "Vacío registrado" : (item.gas_nombre ? `Lleno · ${item.nota_precio}` : "Lleno sumado — revisá el importe"));
}

function agregarNumeroManualFacturar(rol) {
  const f = state.facturar;
  if (!f?.tubosAbiertos) {
    toast("Activá despacho y recepción para cargar tubos", true);
    return;
  }
  const inp = rol === "vacio" ? $("#fac-vacio-m") : $("#fac-lleno-m");
  const num = String(inp?.value || "").trim();
  if (!num) { toast("Escribí el número", true); return; }
  (async () => {
    try {
      const data = await api("/api/tubos?solo=numero&q=" + encodeURIComponent(num));
      const exact = (data.tubos || []).find((t) => String(t.numero).toLowerCase() === num.toLowerCase());
      if (exact) {
        pushTuboFacturar(exact, rol);
      } else {
        if (rol === "vacio") {
          if (!(f.vacios || []).includes(num)) f.vacios = [...(f.vacios || []), num];
          f.items.push({
            descripcion: `Tubo vacío ${num} (manual)`,
            cantidad: 1,
            precio_unitario: 0,
            tubo_numero: num,
            rol: "vacio",
            es_tubo: true,
            nota_precio: "No está en la base — solo referencia",
          });
        } else {
          if (!(f.llenos || []).includes(num)) f.llenos = [...(f.llenos || []), num];
          f.items.push({
            descripcion: `Tubo lleno ${num} (manual)`,
            cantidad: 1,
            precio_unitario: 0,
            tubo_numero: num,
            rol: "lleno",
            es_tubo: true,
            nota_precio: "No está en la base — cargá cant. y precio",
          });
        }
        toast("Número cargado a mano");
      }
      if (inp) inp.value = "";
      pintarFacturar();
      $("#fac-scan")?.focus();
    } catch (e) { toast(e.message, true); }
  })();
}

function pintarFacturarPasoResumen() {
  const f = state.facturar;
  const tot = totalesFacturar(f);
  const cond = tot.cond;
  const tipoNom = ({ factura_a: "Factura A", factura_b: "Factura B", factura_c: "Factura C", factura_x: "Factura X", recibo: "Recibo", remito_interno: "Remito" })[f.tipo] || f.tipo;
  app().innerHTML = `
    <div class="fac-solo fac-solo-resumen">
      ${htmlFacturarPasos(4)}
      <div class="fac-nav-row">
        <button type="button" class="btn ghost" data-fac="back">← Atrás (Esc)</button>
      </div>
      <h1>Resumen</h1>
      <p class="fac-cli-mini">${esc(f.cliente?.codigo ? f.cliente.codigo + " · " : "")}${esc(f.cliente?.razon_social || f.cliente?.nombre || "")}
        · CUIT ${esc(f.cliente?.cuit || "—")} · ${esc(tipoNom)} · ${esc(f.tipo === "remito_interno" || f.tipo === "factura_x" ? "Sin CAE" : textoPuntoVenta(f.cliente?.rubro))}
        · Condición: <b>${cond ? esc(cond.nombre) : "Sin condición"}</b>${f.modoPago === "cuenta" ? " · va a cuenta corriente" : " · Contado"}</p>
      ${htmlItemsFacturar(f)}
      <div class="fac-iva-box">
        ${discriminaIvaEnComprobante(f.tipo) ? `
        ${(tot.grupos || []).length > 1
          ? tot.grupos.map((g) => `<p>Neto ${fmtAlic(g.alicuota)} <strong>${money(g.neto)}</strong> · IVA ${fmtAlic(g.alicuota)} <strong>${money(g.iva)}</strong></p>`).join("")
          : `<p>Neto gravado <strong>${money(tot.neto)}</strong></p>
        <p>IVA ${tot.alicuota ? fmtAlic(tot.alicuota) : "—"} <strong>${money(tot.iva)}</strong></p>`}
        <p><small class="lead">${tot.preciosConIva ? "precios con IVA incluido" : "IVA agregado al neto"}</small></p>` : `
        <p class="lead">${f.tipo === "remito_interno" ? "Remito sin CAE. El total es el importe final." : `Factura ${esc(String(tipoNom).replace("Factura ", ""))}: el IVA no se discrimina. El total es el importe final.`}</p>`}
        <p class="fac-total-line" style="margin:6px 0 0">${f.tipo === "remito_interno" ? "Total remito" : "Total factura"} <strong>${money(tot.total)}</strong></p>
      </div>
      ${f.modoPago === "cuenta" ? `
        <p class="lead" style="margin:10px 0 0">Queda en <b>cuenta corriente</b>. No hace falta elegir con qué paga.</p>
      ` : `
        <div class="caja-medios-inline fac-medios">
          ${[["efectivo","Efectivo"],["transferencia","Transfer."],["tarjeta","Tarjeta"],["cheque","Cheque"],["echeq","ECHEQ"]].map(([id,n]) =>
            `<button type="button" class="btn big-soft ${f.medioPago === id ? "on" : ""}" data-fac="medio" data-m="${id}">${n}</button>`
          ).join("")}
        </div>
        ${f.medioPago === "cheque" || f.medioPago === "echeq" ? htmlChequeForm("fac", { ...f.cheque, tipo: f.medioPago }, tot.total) : ""}
      `}
      <input id="fac-obs" class="fac-focus fac-obs" placeholder="Observaciones (opcional)" value="${esc(f.obs || "")}">
      <p class="lead">${f.fiscal === "blanco" ? "Enter / F9 pide CAE a AFIP" : "Enter / F9 graba el comprobante"} · Esc atrás</p>
      <div class="fac-resumen-cta">
        <button type="button" class="btn btn-grabar fac-focus-btn" data-fac="grabar">
          ${f.fiscal === "blanco" ? "Cerrar y pedir CAE" : "Grabar comprobante"}
        </button>
      </div>
    </div>`;
  app().onclick = onFacturarClick;
  app().onchange = onFacturarEdit;
  app().oninput = onFacturarEdit;
  const obs = $("#fac-obs");
  obs?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      grabarFacturar().catch((e) => toast(e.message, true));
    }
  });
  obs?.focus();
}

function bindFacturarTeclado() {
  document.removeEventListener("keydown", onFacturarKeyGlobal, true);
  document.addEventListener("keydown", onFacturarKeyGlobal, true);
}

function onFacturarKeyGlobal(ev) {
  if (!(location.hash || "").startsWith("#/facturar")) {
    document.removeEventListener("keydown", onFacturarKeyGlobal, true);
    return;
  }
  const f = state.facturar;
  if (!f) return;
  const tag = (ev.target && ev.target.tagName || "").toLowerCase();
  const f4Abierto = Boolean(document.querySelector(".fac-f4-back") && f4Cliente);
  if (ev.key === "F4") {
    ev.preventDefault();
    if (f.paso === 1 && !f4Abierto) abrirF4ClienteFacturar();
    else if (f.paso === 3 && !document.querySelector(".modal-back")) abrirBuscadorArticulosFacturar();
    return;
  }
  if (f4Abierto) {
    if (ev.key === "Escape") {
      ev.preventDefault();
      cerrarModal();
      $("#fac-cli-cod")?.focus();
      return;
    }
    const hits = f4Cliente.hits || [];
    if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && hits.length) {
      ev.preventDefault();
      f4Cliente.idx = ev.key === "ArrowDown"
        ? Math.min(hits.length - 1, (f4Cliente.idx || 0) + 1)
        : Math.max(0, (f4Cliente.idx || 0) - 1);
      pintarListaF4Cliente();
      return;
    }
    if (ev.key === "Enter" && !ev.shiftKey && hits.length) {
      ev.preventDefault();
      const hit = hits[f4Cliente.idx || 0];
      if (hit) elegirClienteFacturar(hit.id, hit).then(() => cerrarModal()).catch((e) => toast(e.message, true));
      return;
    }
    return;
  }
  if (ev.key === "Escape") {
    if (document.querySelector(".modal-back")) {
      ev.preventDefault();
      cerrarModal();
      return;
    }
    if (f.paso === 3 && f.pendiente) {
      ev.preventDefault();
      f.pendiente = null;
      pintarFacturar();
      return;
    }
    if (f.paso > 1) {
      ev.preventDefault();
      facAtras();
    }
    return;
  }
  if (ev.key === "F2") {
    ev.preventDefault();
    facSiguiente();
    return;
  }
  if (ev.key === "F9") {
    ev.preventDefault();
    if (f.paso === 4) grabarFacturar().catch((e) => toast(e.message, true));
    else facSiguiente();
    return;
  }
  if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    const hits = f.hits || [];
    if (!hits.length) return;
    if (tag === "textarea") return;
    if (f.paso === 3 && (tag === "input" || tag === "select") && ev.target?.id !== "fac-scan") return;
    ev.preventDefault();
    f.hitIdx = ev.key === "ArrowDown"
      ? Math.min(hits.length - 1, (f.hitIdx || 0) + 1)
      : Math.max(0, (f.hitIdx || 0) - 1);
    const rows = document.querySelectorAll("#fac-hits li, #fac-hits .fac-cli-row");
    rows.forEach((li, i) => {
      li.classList.toggle("on", i === f.hitIdx);
      if (i === f.hitIdx) li.scrollIntoView({ block: "nearest" });
    });
    return;
  }
  if (ev.key === "Enter" && !ev.shiftKey) {
    if (f.paso === 1) {
      ev.preventDefault();
      confirmarCodigoClienteFacturar();
      return;
    }
    if (f.paso === 2) {
      ev.preventDefault();
      facSiguiente();
      return;
    }
    if (f.paso === 4 && tag !== "textarea" && !ev.target?.closest?.(".cheque-form") && ev.target?.id !== "fac-obs" && tag !== "input") {
      ev.preventDefault();
      grabarFacturar().catch((e) => toast(e.message, true));
    }
  }
}

function onFacturarClick(ev) {
  const btn = ev.target.closest("[data-fac]");
  if (!btn) return;
  const act = btn.getAttribute("data-fac");
  const f = state.facturar;
  if (act === "next") facSiguiente();
  else if (act === "back") facAtras();
  else if (act === "f4") abrirF4ClienteFacturar();
  else if (act === "doc") {
    aplicarDocumentoFacturar(btn.dataset.d === "remito" ? "remito" : "fc");
    pintarFacturar();
  } else if (act === "tubos") {
    f.tubosAbiertos = !f.tubosAbiertos;
    pintarFacturar();
    if (f.tubosAbiertos) $("#fac-vacio-m")?.focus();
    else $("#fac-scan")?.focus();
  } else if (act === "pick-cli") {
    elegirClienteFacturar(btn.dataset.id).catch((e) => toast(e.message, true));
  } else if (act === "pick-cond") {
    f.hitIdx = Number(btn.dataset.i) || 0;
    f.condicion_pago_id = btn.dataset.id || "";
    if (f.condicion_pago_id) aplicarCondicionFacturar(f);
    else f.modoPago = f.modoPago || "cuenta";
    facSiguiente();
  } else if (act === "pick-hit") {
    const hit = (f.hits || [])[Number(btn.dataset.i)];
    aplicarHitFacturar(hit, "lleno").catch((e) => toast(e.message, true));
  } else if (act === "add-linea") {
    const desc = $("#fac-desc")?.value?.trim();
    const cant = parseMonto($("#fac-cant")?.value) || 1;
    const pu = parseMonto($("#fac-pu")?.value) || 0;
    if (!desc) { toast("Escribí la descripción", true); return; }
    f.items.push({ descripcion: desc, cantidad: cant, precio_unitario: pu });
    pintarFacturar();
  } else if (act === "add-vacio-m") agregarNumeroManualFacturar("vacio");
  else if (act === "add-lleno-m") agregarNumeroManualFacturar("lleno");
  else if (act === "del-item") {
    const it = f.items[Number(btn.dataset.i)];
    if (it?.tubo_numero) {
      if (it.rol === "vacio") f.vacios = (f.vacios || []).filter((n) => n !== it.tubo_numero);
      if (it.rol === "lleno") f.llenos = (f.llenos || []).filter((n) => n !== it.tubo_numero);
    }
    f.items.splice(Number(btn.dataset.i), 1);
    pintarFacturar();
  } else if (act === "del-vacio") {
    const n = f.vacios[Number(btn.dataset.i)];
    f.vacios.splice(Number(btn.dataset.i), 1);
    f.items = f.items.filter((it) => !(it.rol === "vacio" && it.tubo_numero === n));
    pintarFacturar();
  } else if (act === "del-lleno") {
    const n = f.llenos[Number(btn.dataset.i)];
    f.llenos.splice(Number(btn.dataset.i), 1);
    f.items = f.items.filter((it) => !(it.rol === "lleno" && it.tubo_numero === n));
    pintarFacturar();
  } else if (act === "modo") {
    f.modoPago = btn.dataset.m;
    pintarFacturar();
  } else if (act === "medio") {
    f.medioPago = btn.dataset.m;
    if (btn.dataset.m === "cheque" || btn.dataset.m === "echeq") f.cheque.tipo = btn.dataset.m;
    pintarFacturar();
  } else if (act === "grabar") {
    grabarFacturar().catch((e) => toast(e.message, true));
  }
}

async function grabarFacturar() {
  const f = state.facturar;
  if (!f.cliente) { toast("Elegí un cliente", true); f.paso = 1; pintarFacturar(); return; }
  if (!f.cliente.factura_tipo) {
    toast("Completá la condición IVA en la ficha del cliente. De ahí sale sola la Factura A, B, C o X.", true);
    f.paso = 1;
    pintarFacturar();
    return;
  }
  const itemsCobro = (f.items || []).filter((it) => Number(it.precio_unitario) > 0 || !it.es_tubo || it.rol === "lleno");
  const items = (f.items || []).filter((it) => it.descripcion);
  if (!items.length) { toast("Agregá líneas", true); f.paso = 3; pintarFacturar(); return; }
  f.obs = $("#fac-obs")?.value || f.obs || "";
  const vac = (f.vacios || []).join(", ");
  const lle = (f.llenos || []).join(", ");
  let obs = f.obs;
  if (vac || lle) {
    const extra = [vac ? "Vacíos: " + vac : "", lle ? "Llenos: " + lle : ""].filter(Boolean).join(" · ");
    obs = obs ? obs + " · " + extra : extra;
  }
  const esRemito = f.doc === "remito";
  const tipoAuto = esRemito ? "remito_interno" : cbteDesdeFacturaTipo(f.cliente.factura_tipo);
  f.tipo = tipoAuto;
  f.fiscal = esRemito || tipoAuto === "factura_x" ? "negro" : "blanco";
  // Reaplica la condición elegida: si genera deuda, no pide medio de pago.
  if (f.condicion_pago_id) aplicarCondicionFacturar(f);
  else if (!f.modoPago) f.modoPago = "cuenta";
  const body = {
    tipo: tipoAuto,
    cliente_id: f.cliente.id,
    modo_pago: f.modoPago,
    medio_pago: f.modoPago === "cuenta" ? "cuenta_corriente" : f.medioPago,
    observaciones: obs,
    items: items.map((it) => ({
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precio_unitario: it.precio_unitario,
      tubo_id: it.tubo_id || undefined,
      tubo_numero: it.tubo_numero || undefined,
      rol: it.rol || undefined,
      articulo_id: it.articulo_id || undefined,
      precio_caja_clave: it.precio_caja_clave || undefined,
    })),
    vacios: f.vacios || [],
    llenos: f.llenos || [],
    fiscal: esRemito || tipoAuto === "factura_x" ? "interno" : "afip",
  };
  if (f.condicion_pago_id) body.condicion_pago_id = Number(f.condicion_pago_id);
  if (!esRemito && f.fiscal === "blanco" && !["factura_a", "factura_b", "factura_c"].includes(body.tipo)) {
    body.fiscal = "interno";
    body.tipo = body.tipo === "remito_interno" ? "remito_interno" : "factura_x";
  }
  if (f.modoPago === "contado" && (f.medioPago === "cheque" || f.medioPago === "echeq")) {
    body.cheque = leerChequeForm("fac");
    body.medio_pago = body.cheque.tipo || f.medioPago;
  }
  const r = await api("/api/caja/comprobantes", { method: "POST", body });
  const n = r.comprobante?.numero_txt || "";
  const desp = (r.tubos_despachados || []).length;
  const rec = (r.tubos_recibidos || []).length;
  const partes = [
    `Comprobante ${n} grabado`,
    r.comprobante?.cae ? `CAE ${r.comprobante.cae}` : "",
    desp ? `${desp} lleno(s) despachado(s)` : "",
    rec ? `${rec} vacío(s) recibido(s)` : "",
  ].filter(Boolean);
  toast(partes.join(" · "));
  if ((r.avisos || []).length) toast(r.avisos.slice(0, 3).join(" "), true);
  document.removeEventListener("keydown", onFacturarKeyGlobal, true);
  const cid = r.comprobante?.id;
  const clienteId = f.cliente.id;
  const modo = f.modoPago;
  state.facturar = facturarInicial();
  if (cid) location.hash = "#/comprobante/" + cid + "/imprimir";
  else if (modo === "cuenta") location.hash = "#/deudas?cliente_id=" + clienteId;
  else pintarFacturar();
}

function claseDeudaBand(d) {
  if (d?.vencido || d?.band === "vencido") return "fila-deuda-vencida";
  if (d?.proximo || d?.band === "proximo") return "fila-deuda-proxima";
  return "";
}

function badgeDeudaBand(d) {
  if (d?.vencido) {
    const n = Math.abs(Number(d.dias_vto) || 0);
    return `<span class="badge badge-deuda-vencida">Vencido${n ? ` · ${n}d` : ""}</span>`;
  }
  if (d?.proximo) {
    const n = Number(d.dias_vto);
    return `<span class="badge badge-deuda-proxima">${n === 0 ? "Vence hoy" : `Vence en ${n}d`}</span>`;
  }
  return `<span class="badge">Al día</span>`;
}

function htmlTablaDeudasCli(lista, vacio) {
  return `
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Cliente</th><th>Vence</th><th>Estado</th><th>Comp.</th><th>Saldo</th><th></th></tr></thead>
        <tbody>
          ${(lista || []).map((d) => `
            <tr class="${claseDeudaBand(d)}">
              <td><a href="#/deudas?cliente_id=${d.cliente_id}"><strong>${esc(d.cliente_nombre)}</strong></a>
                <br><small>${esc(d.cliente_cuit || "")}</small></td>
              <td class="mono">${esc(fmtFecha(d.vence_primero || d.desde))}</td>
              <td>${badgeDeudaBand(d)}</td>
              <td class="mono">${esc(d.n_comprobantes)}</td>
              <td><strong>${money(d.saldo)}</strong></td>
              <td class="actions">
                <a class="btn copper" href="#/deudas?recibo=1&cliente_id=${d.cliente_id}">🧾 Recibo</a>
                <a class="btn secondary" href="#/deudas?cliente_id=${d.cliente_id}">Cuenta</a>
              </td>
            </tr>`).join("") || `<tr><td colspan="6" class="empty">${esc(vacio)}</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

async function vistaDeudas(params) {
  setNav("deudas");
  const clienteId = params.get("cliente_id");
  const q = params.get("q") || "";
  const tab = params.get("tab") || "todas";
  if (params.get("recibo") === "1") return vistaGenerarRecibo(params);
  if (clienteId) return vistaCuentaCorriente(clienteId);
  const data = await api("/api/caja/deudas" + (q ? "?q=" + encodeURIComponent(q) : ""));
  const lista = tab === "vencidos" ? (data.vencidos || [])
    : tab === "proximos" ? (data.proximos || [])
    : (data.deudas || []);
  app().innerHTML = `
    <h1>📉 Deudas</h1>
    <p class="lead">En rojo: vencidos. En amarillo: vencen en ≤ 7 días. Generá un recibo e imputalo a las facturas del cliente.</p>
    <div class="toolbar">
      <div class="field" style="flex:1.4"><label>Buscar cuenta corriente</label>
        <input id="deu-q" value="${esc(q)}" placeholder="Cliente, código o CUIT…" autofocus>
      </div>
      <button type="button" class="btn" id="deu-buscar">Buscar</button>
      <a class="btn copper" href="#/deudas?recibo=1">🧾 Generar recibo / imputar</a>
      <button type="button" class="btn secondary" id="deu-saldos">Saldos a una fecha</button>
      <a class="btn secondary" href="#/facturar">➕ Nueva factura</a>
    </div>
    <div class="grid bruto-mes">
      <div class="card stat"><small>Total adeudado</small><div class="n" style="font-size:1.35rem">${money(data.total)}</div>
        <small>${data.n_clientes || 0} cliente(s)</small></div>
      <a class="card stat fila-deuda-vencida" href="#/deudas?tab=vencidos${q ? "&q=" + encodeURIComponent(q) : ""}" style="text-decoration:none;color:inherit">
        <small>Vencidos</small><div class="n">${data.n_vencidos || 0}</div></a>
      <a class="card stat fila-deuda-proxima" href="#/deudas?tab=proximos${q ? "&q=" + encodeURIComponent(q) : ""}" style="text-decoration:none;color:inherit">
        <small>Próximos a vencer (7 días)</small><div class="n">${data.n_proximos || 0}</div></a>
    </div>
    <div class="tabs">
      <a class="${tab === "todas" ? "active" : ""}" href="#/deudas${q ? "?q=" + encodeURIComponent(q) : ""}">Todas</a>
      <a class="${tab === "vencidos" ? "active" : ""}" href="#/deudas?tab=vencidos${q ? "&q=" + encodeURIComponent(q) : ""}">Vencidos</a>
      <a class="${tab === "proximos" ? "active" : ""}" href="#/deudas?tab=proximos${q ? "&q=" + encodeURIComponent(q) : ""}">Próximos</a>
    </div>
    ${htmlTablaDeudasCli(lista, tab === "vencidos" ? "Nadie con deuda vencida." : tab === "proximos" ? "Nadie próximo a vencer." : "No hay deudas abiertas.")}`;
  const ir = () => {
    const term = $("#deu-q").value.trim();
    const parts = [];
    if (tab && tab !== "todas") parts.push("tab=" + tab);
    if (term) parts.push("q=" + encodeURIComponent(term));
    location.hash = "#/deudas" + (parts.length ? "?" + parts.join("&") : "");
  };
  $("#deu-buscar").onclick = ir;
  $("#deu-q").onkeydown = (e) => { if (e.key === "Enter") ir(); };
  $("#deu-saldos").onclick = () => abrirSaldosAFecha();
}

function abrirSaldosAFecha() {
  const hoy = hoyInput();
  abrirModal(`
    <h2 style="margin-top:0">Saldos de clientes a una fecha</h2>
    <p class="lead">Muestra lo que debían hasta el día elegido. Un cobro o una nota de crédito posterior no se descuenta.</p>
    <form id="form-saldos-fecha" class="grid form">
      <div class="field"><label>Saldos hasta el</label><input name="hasta" type="date" value="${hoy}" required></div>
      <div class="field"><button class="btn copper" type="submit">Ver listado</button></div>
    </form>
    <div id="saldos-fecha-res"></div>`);
  document.querySelector(".modal-back .modal")?.classList.add("modal-saldos");
  $("#form-saldos-fecha").onsubmit = async (e) => {
    e.preventDefault();
    const hasta = String(new FormData(e.target).get("hasta") || "").trim();
    if (!hasta) { toast("Elegí la fecha", true); return; }
    const box = $("#saldos-fecha-res");
    box.innerHTML = `<p class="lead">Armando el listado…</p>`;
    try {
      const data = await api("/api/caja/deudas/saldos?hasta=" + encodeURIComponent(hasta), { label: "Calculando saldos" });
      box.innerHTML = htmlSaldosAFecha(data);
    } catch (err) {
      box.innerHTML = "";
      toast(err.message, true);
    }
  };
}

function htmlSaldosAFecha(data) {
  const hasta = data.hasta || "";
  const clientes = data.clientes || [];
  const cbtes = data.comprobantes || [];
  const ant = data.antiguedad || {};
  const qs = "hasta=" + encodeURIComponent(hasta);
  return `
    <div class="toolbar" style="margin-top:10px">
      <a class="btn copper" href="/api/caja/deudas/saldos.pdf?${qs}">Descargar PDF</a>
      <a class="btn secondary" href="/api/caja/deudas/saldos.xls?${qs}">Descargar Excel</a>
    </div>
    <p class="lead">Al ${esc(fmtFecha(hasta))}: <b>${money(data.total)}</b> en ${data.n_clientes || 0} cliente(s) y ${data.n_comprobantes || 0} comprobante(s). Vencido: <b>${money(data.vencido)}</b>.</p>
    <p class="lead">Antigüedad: 0 a 30 días ${money(ant.d0)} · 31 a 60 ${money(ant.d30)} · 61 a 90 ${money(ant.d60)} · más de 90 ${money(ant.d90)}.</p>
    <h3>Saldos por cliente</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>Código</th><th>Cliente</th><th>CUIT</th><th>Comp.</th><th>Desde</th><th class="num">Saldo</th></tr></thead>
      <tbody>${clientes.map((c) => `<tr>
        <td class="mono">${esc(c.codigo || "—")}</td>
        <td>${esc(c.cliente || "")}</td>
        <td class="mono">${esc(c.cuit || "—")}</td>
        <td class="mono">${esc(c.n_comprobantes)}</td>
        <td class="mono">${esc(fmtFecha(c.desde))}</td>
        <td class="num"><b>${money(c.saldo)}</b></td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">No hay saldos pendientes a esa fecha.</td></tr>`}</tbody>
    </table></div>
    <h3>Comprobantes</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>Cliente</th><th>CUIT</th><th>Comprobante</th><th>Fecha</th><th>Vence</th><th class="num">Saldo</th></tr></thead>
      <tbody>${cbtes.map((c) => `<tr class="${c.vencido ? "fila-deuda-vencida" : ""}">
        <td>${esc(c.codigo ? c.codigo + " · " : "")}${esc(c.cliente || "")}</td>
        <td class="mono">${esc(c.cuit || "—")}</td>
        <td class="mono">${esc(c.tipo_label || "")} ${esc(c.numero || "")}</td>
        <td class="mono">${esc(fmtFecha(c.fecha))}</td>
        <td class="mono">${esc(fmtFecha(c.vencimiento))}</td>
        <td class="num">${money(c.saldo)}</td>
      </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin comprobantes pendientes.</td></tr>`}</tbody>
    </table></div>`;
}

async function vistaCuentaCorriente(clienteId) {
  setNav("deudas");
  const data = await api("/api/caja/cuenta-corriente/" + clienteId);
  const cli = data.cliente || {};
  const abiertos = data.abiertos || [];
  state.cobroDeuda = {
    cliente_id: Number(clienteId),
    medio: "efectivo",
    montos: Object.fromEntries(abiertos.map((c) => [c.id, String(c.saldo)])),
    cheque: { tipo: "cheque", banco: "", numero: "", librador: "", fecha_emision: "", fecha_pago: "", monto: "" },
  };
  const pintar = () => {
    const st = state.cobroDeuda;
    const totalSel = Math.round(
      Object.entries(st.montos).reduce((s, [, v]) => s + (parseMonto(v) || 0), 0) * 100
    ) / 100;
    app().innerHTML = `
      <p><a href="#/deudas">← Deudas</a></p>
      <h1>${esc(cli.nombre)}</h1>
      <p class="lead">Cuenta corriente · saldo ${money(data.saldo)}</p>
      <div class="card">
        <h3 style="margin-top:0">Cobrar deudas</h3>
        ${abiertos.length ? `
          <div class="table-wrap"><table>
            <thead><tr><th></th><th>Comprobante</th><th>Fecha</th><th>Vence</th><th>Total</th><th>Saldo</th><th>A cobrar</th></tr></thead>
            <tbody>
              ${abiertos.map((c) => {
                const vto = c.fecha_vencimiento || c.fecha;
                const band = (() => {
                  if (!vto) return {};
                  const dias = Math.round((new Date(String(vto).slice(0, 10) + "T12:00:00") - new Date(hoyInput() + "T12:00:00")) / 86400000);
                  if (dias < 0) return { vencido: true, dias_vto: dias };
                  if (dias <= 7) return { proximo: true, dias_vto: dias };
                  return {};
                })();
                return `
                <tr class="${claseDeudaBand(band)}">
                  <td><input type="checkbox" class="deu-chk" data-id="${c.id}" ${st.montos[c.id] != null ? "checked" : ""}></td>
                  <td>${esc(c.tipo_label || c.tipo)} ${esc(c.numero_txt)} ${badgeDeudaBand(band)}</td>
                  <td>${esc(fmtFecha(c.fecha))}</td>
                  <td class="mono">${esc(fmtFecha(vto))}</td>
                  <td>${money(c.total)}</td>
                  <td>${money(c.saldo)}</td>
                  <td><input class="deu-monto" data-id="${c.id}" inputmode="decimal" value="${esc(st.montos[c.id] ?? "")}" ${st.montos[c.id] == null ? "disabled" : ""} style="width:110px"></td>
                </tr>`;
              }).join("")}
            </tbody>
          </table></div>
          <div class="caja-medios-inline" style="margin:12px 0">
            ${[["efectivo","Efectivo"],["transferencia","Transfer."],["tarjeta","Tarjeta"],["cheque","Cheque"],["echeq","ECHEQ"]].map(([id,n]) =>
              `<button type="button" class="btn big-soft ${st.medio === id ? "on" : ""}" data-deu="medio" data-m="${id}">${n}</button>`
            ).join("")}
          </div>
          ${st.medio === "cheque" || st.medio === "echeq" ? htmlChequeForm("deu", { ...st.cheque, tipo: st.medio }, totalSel) : ""}
          <div class="field full" style="margin:10px 0"><label>Nota del recibo</label><input id="deu-obs" placeholder="Opcional"></div>
          <button type="button" class="btn btn-grabar" data-deu="cobrar" ${totalSel <= 0 ? "disabled" : ""}>🧾 Generar recibo e imputar ${money(totalSel)}</button>
        ` : `<p class="empty">Sin comprobantes abiertos.</p>
          <p><a class="btn copper" href="#/deudas?recibo=1">🧾 Generar recibo / imputar a otro cliente</a></p>`}
      </div>
      <div class="grid two">
        <div class="card table-wrap">
          <h3>Comprobantes</h3>
          <table>
            <thead><tr><th>Fecha</th><th>Nº</th><th>Estado</th><th>Total</th><th>Saldo</th><th></th></tr></thead>
            <tbody>
              ${(data.comprobantes || []).map((c) => `
                <tr>
                  <td>${esc(fmtFecha(c.fecha))}</td>
                  <td>${esc(c.tipo_label || c.tipo)} ${esc(c.numero_txt)}</td>
                  <td><span class="badge">${esc(c.estado)}</span></td>
                  <td>${money(c.total)}</td>
                  <td>${money(c.saldo)}</td>
                  <td><a class="btn ghost" href="#/comprobante/${c.id}/imprimir">📄 Ver / PDF</a></td>
                </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin comprobantes</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="card table-wrap">
          <h3>Cobros / recibos</h3>
          <table>
            <thead><tr><th>Fecha</th><th>Medio</th><th>Total</th><th></th></tr></thead>
            <tbody>
              ${(data.cobros || []).map((c) => `
                <tr>
                  <td>${esc(fmtFecha(c.fecha))} ${esc(c.hora || "")}</td>
                  <td>${esc(etiquetaMedio(c.medio_pago))}</td>
                  <td>${money(c.total)}</td>
                  <td><a class="btn ghost" href="#/recibo-cliente/${c.id}">📄 Ver / PDF</a></td>
                </tr>`).join("") || `<tr><td colspan="4" class="empty">Sin cobros</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
    app().onclick = (ev) => {
      const b = ev.target.closest("[data-deu]");
      if (!b) return;
      if (b.getAttribute("data-deu") === "medio") {
        leerMontosDeudaDom();
        st.medio = b.dataset.m;
        if (b.dataset.m === "cheque" || b.dataset.m === "echeq") st.cheque.tipo = b.dataset.m;
        pintar();
      } else if (b.getAttribute("data-deu") === "cobrar") {
        cobrarDeudaCliente().catch((e) => toast(e.message, true));
      }
    };
    document.querySelectorAll(".deu-chk").forEach((chk) => {
      chk.onchange = () => {
        const id = chk.dataset.id;
        const open = abiertos.find((x) => String(x.id) === String(id));
        if (chk.checked) st.montos[id] = String(open?.saldo ?? "");
        else delete st.montos[id];
        pintar();
      };
    });
    document.querySelectorAll(".deu-monto").forEach((inp) => {
      inp.oninput = () => { st.montos[inp.dataset.id] = inp.value; };
    });
  };
  function leerMontosDeudaDom() {
    document.querySelectorAll(".deu-monto").forEach((inp) => {
      if (!inp.disabled) state.cobroDeuda.montos[inp.dataset.id] = inp.value;
    });
  }
  async function cobrarDeudaCliente() {
    leerMontosDeudaDom();
    const st = state.cobroDeuda;
    const aplicaciones = Object.entries(st.montos)
      .map(([id, v]) => ({ comprobante_id: Number(id), monto: parseMonto(v) }))
      .filter((a) => a.monto > 0);
    if (!aplicaciones.length) { toast("Indicá montos a cobrar", true); return; }
    const body = {
      cliente_id: st.cliente_id,
      medio_pago: st.medio,
      observaciones: $("#deu-obs")?.value || "",
      aplicaciones,
    };
    if (st.medio === "cheque" || st.medio === "echeq") {
      body.cheque = leerChequeForm("deu");
      body.medio_pago = body.cheque.tipo || st.medio;
    }
    const r = await api("/api/caja/cobros", { method: "POST", body });
    toast("Recibo generado · " + money(r.total));
    location.hash = "#/recibo-cliente/" + r.cobro_id;
  }
  pintar();
}

async function vistaGenerarRecibo(params) {
  setNav("deudas");
  const preCli = params.get("cliente_id") || "";
  state.genRecibo = state.genRecibo || {
    cliente: null,
    medio: "efectivo",
    montos: {},
    abiertos: [],
    obs: "",
    cheque: { tipo: "cheque", banco: "", numero: "", librador: "", fecha_emision: "", fecha_pago: "", monto: "" },
  };
  const st = state.genRecibo;

  async function cargarCliente(id) {
    const data = await api("/api/caja/cuenta-corriente/" + id);
    st.cliente = data.cliente;
    st.abiertos = data.abiertos || [];
    st.montos = Object.fromEntries(st.abiertos.map((c) => [c.id, String(c.saldo)]));
    pintar();
  }

  if (preCli && (!st.cliente || String(st.cliente.id) !== String(preCli))) {
    try { await cargarCliente(preCli); } catch (e) { toast(e.message, true); }
  }

  function pintar() {
    const totalSel = Math.round(
      Object.entries(st.montos).reduce((s, [, v]) => s + (parseMonto(v) || 0), 0) * 100
    ) / 100;
    app().innerHTML = `
      <p><a href="#/deudas">← Deudas</a></p>
      <h1>🧾 Generar recibo e imputar</h1>
      <p class="lead">Elegí el cliente, marcá las facturas a cancelar (parcial o total) y emití el recibo.</p>
      <div class="card">
        <div class="field"><label>Buscar cliente con deuda</label>
          <input id="rec-cli-q" placeholder="Código, nombre o CUIT…" value="">
          <div id="rec-cli-sug" class="cli-live-list" hidden></div>
        </div>
        ${st.cliente ? `<div class="cli-elegido" style="margin-top:10px">
          <strong>${esc(st.cliente.codigo ? st.cliente.codigo + " · " : "")}${esc(st.cliente.nombre)}</strong>
          <small>${esc(st.cliente.cuit || "")}</small>
          <button type="button" class="btn ghost" id="rec-quit-cli">Cambiar</button>
        </div>` : ""}
      </div>
      ${st.cliente ? `
      <div class="card" style="margin-top:12px">
        <h3 style="margin-top:0">Imputar a comprobantes</h3>
        ${st.abiertos.length ? `
          <div class="table-wrap"><table>
            <thead><tr><th></th><th>Comprobante</th><th>Fecha</th><th>Vence</th><th>Saldo</th><th>A imputar</th><th></th></tr></thead>
            <tbody>
              ${st.abiertos.map((c) => `
                <tr>
                  <td><input type="checkbox" class="rec-chk" data-id="${c.id}" ${st.montos[c.id] != null ? "checked" : ""}></td>
                  <td>${esc(c.tipo_label || c.tipo)} ${esc(c.numero_txt)}</td>
                  <td>${esc(fmtFecha(c.fecha))}</td>
                  <td class="mono">${esc(fmtFecha(c.fecha_vencimiento || c.fecha))}</td>
                  <td>${money(c.saldo)}</td>
                  <td><input class="rec-monto" data-id="${c.id}" inputmode="decimal" value="${esc(st.montos[c.id] ?? "")}" ${st.montos[c.id] == null ? "disabled" : ""} style="width:110px"></td>
                  <td><a class="btn ghost" href="#/comprobante/${c.id}/imprimir" target="_self">📄 Ver</a></td>
                </tr>`).join("")}
            </tbody>
          </table></div>
          <div class="caja-medios-inline" style="margin:12px 0">
            ${[["efectivo","Efectivo"],["transferencia","Transfer."],["tarjeta","Tarjeta"],["cheque","Cheque"],["echeq","ECHEQ"]].map(([id,n]) =>
              `<button type="button" class="btn big-soft ${st.medio === id ? "on" : ""}" data-rec="medio" data-m="${id}">${n}</button>`
            ).join("")}
          </div>
          ${st.medio === "cheque" || st.medio === "echeq" ? htmlChequeForm("rec", { ...st.cheque, tipo: st.medio }, totalSel) : ""}
          <div class="field"><label>Observaciones</label><input id="rec-obs" value="${esc(st.obs || "")}" placeholder="Opcional"></div>
          <button type="button" class="btn copper btn-grabar" id="rec-emitir" ${totalSel <= 0 ? "disabled" : ""}>🧾 Emitir recibo ${money(totalSel)}</button>
        ` : `<p class="empty">Este cliente no tiene comprobantes abiertos.</p>`}
      </div>` : ""}`;

    const q = $("#rec-cli-q");
    let t;
    if (q) {
      q.oninput = () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const term = q.value.trim();
          const box = $("#rec-cli-sug");
          if (term.length < 1) { box.hidden = true; return; }
          const data = await api("/api/caja/deudas?q=" + encodeURIComponent(term));
          const rows = data.deudas || [];
          box.innerHTML = rows.slice(0, 12).map((c) =>
            `<li data-cid="${c.cliente_id}"><strong>${esc(c.cliente_nombre)}</strong><small>Deuda ${money(c.saldo)}</small></li>`
          ).join("") || `<li class="empty-li">Sin deudas con ese dato</li>`;
          box.hidden = false;
          box.querySelectorAll("[data-cid]").forEach((li) => {
            li.onclick = () => cargarCliente(li.dataset.cid).catch((e) => toast(e.message, true));
          });
        }, 220);
      };
    }
    $("#rec-quit-cli")?.addEventListener("click", () => {
      st.cliente = null;
      st.abiertos = [];
      st.montos = {};
      pintar();
    });
    app().querySelectorAll("[data-rec=medio]").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll(".rec-monto").forEach((inp) => {
          if (!inp.disabled) st.montos[inp.dataset.id] = inp.value;
        });
        st.medio = b.dataset.m;
        if (b.dataset.m === "cheque" || b.dataset.m === "echeq") st.cheque.tipo = b.dataset.m;
        pintar();
      };
    });
    document.querySelectorAll(".rec-chk").forEach((chk) => {
      chk.onchange = () => {
        const id = chk.dataset.id;
        const open = st.abiertos.find((x) => String(x.id) === String(id));
        if (chk.checked) st.montos[id] = String(open?.saldo ?? "");
        else delete st.montos[id];
        pintar();
      };
    });
    document.querySelectorAll(".rec-monto").forEach((inp) => {
      inp.oninput = () => { st.montos[inp.dataset.id] = inp.value; };
    });
    $("#rec-emitir")?.addEventListener("click", async () => {
      document.querySelectorAll(".rec-monto").forEach((inp) => {
        if (!inp.disabled) st.montos[inp.dataset.id] = inp.value;
      });
      st.obs = $("#rec-obs")?.value || "";
      const aplicaciones = Object.entries(st.montos)
        .map(([id, v]) => ({ comprobante_id: Number(id), monto: parseMonto(v) }))
        .filter((a) => a.monto > 0);
      if (!aplicaciones.length) return toast("Indicá montos a imputar", true);
      const body = {
        cliente_id: st.cliente.id,
        medio_pago: st.medio,
        observaciones: st.obs,
        aplicaciones,
      };
      if (st.medio === "cheque" || st.medio === "echeq") {
        body.cheque = leerChequeForm("rec");
        body.medio_pago = body.cheque.tipo || st.medio;
      }
      try {
        const r = await api("/api/caja/cobros", { method: "POST", body });
        state.genRecibo = null;
        toast("Recibo emitido");
        location.hash = "#/recibo-cliente/" + r.cobro_id;
      } catch (err) { toast(err.message, true); }
    });
  }
  pintar();
}

async function vistaCheques(params) {
  setNav("cheques");
  const estado = params.get("estado") || "";
  const tipo = params.get("tipo") || "";
  const q = new URLSearchParams();
  if (estado) q.set("estado", estado);
  if (tipo) q.set("tipo", tipo);
  const data = await api("/api/caja/cheques" + (q.toString() ? "?" + q : ""));
  const filtrosEst = [
    ["", "Todos"],
    ["en_cartera", "En cartera"],
    ["endosado", "Endosados"],
    ["depositado", "Depositados"],
    ["cobrado", "Cobrados"],
    ["rechazado", "Rechazados"],
    ["fuera_cartera", "Fuera de cartera"],
  ];
  app().innerHTML = `
    <h1>Cartera de cheques</h1>
    <p class="lead">Cheques y ECHEQ en cartera · endosar a proveedores · depositar o sacar de cartera.</p>
    <div class="toolbar">
      ${filtrosEst.map(([id, nom]) =>
        `<a class="btn secondary ${estado === id ? "on" : ""}" href="#/cheques?estado=${id}${tipo ? "&tipo=" + tipo : ""}">${nom}</a>`
      ).join("")}
      <a class="btn secondary ${tipo === "cheque" ? "on" : ""}" href="#/cheques?tipo=cheque${estado ? "&estado=" + estado : ""}">Cheque</a>
      <a class="btn secondary ${tipo === "echeq" ? "on" : ""}" href="#/cheques?tipo=echeq${estado ? "&estado=" + estado : ""}">ECHEQ</a>
      <button type="button" class="btn" id="ch-nuevo">Cargar cheque</button>
      <a class="btn ghost" href="#/ventas">← Ventas</a>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Tipo</th><th>Nº</th><th>Banco</th><th>Cliente</th><th>Monto</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          ${(data.cheques || []).map((c) => `
            <tr>
              <td>${esc(c.tipo === "echeq" ? "ECHEQ" : "Cheque")}</td>
              <td class="mono">${esc(c.numero)}</td>
              <td>${esc(c.banco || "")}</td>
              <td>${esc(c.cliente_nombre || "—")}</td>
              <td><strong>${money(c.monto)}</strong></td>
              <td>${esc(c.fecha_pago ? fmtFecha(c.fecha_pago) : "—")}</td>
              <td><span class="badge">${esc(c.estado === "fuera_cartera" ? "Fuera de cartera" : c.estado)}</span></td>
              <td class="toolbar" style="margin:0">
                ${c.estado === "en_cartera" ? `<button type="button" class="btn secondary" data-ch="endosar" data-id="${c.id}">Endosar a proveedor</button>` : ""}
                ${c.estado === "en_cartera" ? `<button type="button" class="btn ghost" data-ch="estado" data-id="${c.id}" data-e="depositado">Depositar</button>` : ""}
                ${c.estado === "en_cartera" || c.estado === "endosado" ? `<button type="button" class="btn ghost" data-ch="estado" data-id="${c.id}" data-e="fuera_cartera">Sacar de cartera</button>` : ""}
                ${c.estado === "depositado" ? `<button type="button" class="btn ghost" data-ch="estado" data-id="${c.id}" data-e="cobrado">Cobrado</button>` : ""}
                ${c.estado === "en_cartera" || c.estado === "depositado" ? `<button type="button" class="btn ghost" data-ch="estado" data-id="${c.id}" data-e="rechazado" style="color:#9b2c2c">Rechazar</button>` : ""}
              </td>
            </tr>`).join("") || `<tr><td colspan="8" class="empty">Sin cheques</td></tr>`}
        </tbody>
      </table>
    </div>
    <div id="ch-modal" class="modal-back" hidden></div>`;
  $("#ch-nuevo").onclick = () => abrirAltaCheque();
  app().onclick = (ev) => {
    const b = ev.target.closest("[data-ch]");
    if (!b) return;
    const act = b.getAttribute("data-ch");
    const id = b.dataset.id;
    if (act === "endosar") abrirEndoso(id);
    else if (act === "estado") {
      (async () => {
        try {
          await api("/api/caja/cheques/" + id, { method: "PUT", body: { estado: b.dataset.e } });
          toast("Estado actualizado");
          vistaCheques(params);
        } catch (e) { toast(e.message, true); }
      })();
    }
  };
}

function abrirAltaCheque() {
  const box = $("#ch-modal");
  box.hidden = false;
  box.innerHTML = `
    <div class="modal card">
      <h2>Cargar cheque / ECHEQ</h2>
      ${htmlChequeForm("new", { tipo: "cheque" })}
      <div class="toolbar" style="margin-top:12px">
        <button type="button" class="btn" id="ch-save">Guardar</button>
        <button type="button" class="btn secondary" id="ch-cancel">Cancelar</button>
      </div>
    </div>`;
  box.onclick = (ev) => { if (ev.target === box) box.hidden = true; };
  $("#ch-cancel").onclick = () => { box.hidden = true; };
  $("#ch-save").onclick = async () => {
    try {
      const body = leerChequeForm("new");
      if (!body.numero) { toast("Falta el número", true); return; }
      await api("/api/caja/cheques", { method: "POST", body });
      toast("Cheque cargado");
      box.hidden = true;
      vistaCheques(new URLSearchParams());
    } catch (e) { toast(e.message, true); }
  };
}

function abrirEndoso(id) {
  const box = $("#ch-modal");
  box.hidden = false;
  box.innerHTML = `
    <div class="modal card">
      <h2>Endosar a proveedor / tercero</h2>
      <p class="lead">El cheque sale de cartera. Para que también baje la deuda del proveedor y genere el recibo, cargá el pago en Compras → Cuenta corriente.</p>
      <div class="field"><label>Endosatario (proveedor / beneficiario)</label><input id="end-nom" required placeholder="Nombre del proveedor"></div>
      <div class="field"><label>Fecha</label><input id="end-fecha" type="date" value="${hoyInput()}"></div>
      <div class="field"><label>Observaciones</label><input id="end-obs"></div>
      <div class="toolbar">
        <button type="button" class="btn" id="end-ok">Confirmar endoso</button>
        <button type="button" class="btn secondary" id="end-cancel">Cancelar</button>
      </div>
    </div>`;
  box.onclick = (ev) => { if (ev.target === box) box.hidden = true; };
  $("#end-cancel").onclick = () => { box.hidden = true; };
  $("#end-ok").onclick = async () => {
    try {
      const endosatario = $("#end-nom").value.trim();
      if (!endosatario) { toast("Indicá el endosatario", true); return; }
      await api("/api/caja/cheques/" + id + "/endosar", {
        method: "POST",
        body: { endosatario, fecha: $("#end-fecha").value, observaciones: $("#end-obs").value },
      });
      toast("Cheque endosado");
      box.hidden = true;
      vistaCheques(new URLSearchParams(location.hash.split("?")[1] || ""));
    } catch (e) { toast(e.message, true); }
  };
}

function esFilaMedicinal(v) {
  return String(v.cliente_rubro || "").toLowerCase() === "medicinal";
}

function claseFilaVenta(v) {
  if (v.tipo === "salida") return "fila-salida";
  if (v.tipo === "recibo") return "fila-recibo";
  if (esNcFila(v) || Number(v.anulada) || v.comprobante_estado === "anulado" || Number(v.nc_count)) return "fila-nc";
  if (esFilaMedicinal(v)) return "fila-medicinal";
  const tipoFc = String(v.comprobante_tipo || v.tipo || "");
  if (tipoFc === "factura_b" || tipoFc === "nota_credito_b" || tipoFc === "nota_debito_b") return "fila-facturado-b";
  if (v.comprobante_cae || v.afip_cae || v.cae) return "fila-facturado";
  return "";
}

function htmlMenuVenta(v) {
  if (v.tipo === "recibo") {
    return `
    <details class="menu-3p">
      <summary title="Más opciones">⋯</summary>
      <div class="menu-3p-panel">
        <a href="#/recibo-cliente/${v.cobro_id}">📄 Recibo</a>
        ${v.cliente_id ? `<a href="#/deudas?cliente_id=${v.cliente_id}">Cuenta corriente</a>` : ""}
      </div>
    </details>`;
  }
  const cid = v.comprobante_id || v.id_comprobante;
  const tipoFc = String(v.comprobante_tipo || v.tipo || "");
  const fiscal = ["factura_a", "factura_b", "factura_c"].includes(tipoFc) && (v.comprobante_cae || v.cae);
  const pdf = v.tipo === "salida"
    ? `#/venta/${v.id}/imprimir`
    : (cid ? `#/comprobante/${cid}/imprimir` : `#/venta/${v.id}/imprimir`);
  const pdfTxt = v.tipo === "salida" ? "Orden de pago" : "PDF";
  return `
    <details class="menu-3p">
      <summary title="Más opciones">⋯</summary>
      <div class="menu-3p-panel">
        <a href="${pdf}">📄 ${pdfTxt}</a>
        ${v.id && !fiscal ? `<button type="button" data-edit-v="${v.id}">✎ Editar</button>` : ""}
        ${fiscal ? `<button type="button" data-nc-total="${cid}">Comprobante cancelatorio</button>` : ""}
        ${fiscal ? `<button type="button" data-nc-parcial="${cid}">Cancelatorio por artículo</button>` : ""}
      </div>
    </details>`;
}

function nroCbteMini(v) {
  const nro = v.comprobante_numero || v.numero_txt || "";
  if (!nro) return "";
  const t = String(v.comprobante_tipo || v.tipo || "");
  let lab = "";
  if (t.startsWith("nota_credito")) lab = "NC";
  else if (t === "factura_a") lab = "FA";
  else if (t === "factura_b") lab = "FB";
  else if (t === "factura_c") lab = "FC";
  else if (t === "remito_interno") lab = "R";
  else if (t === "factura_x") lab = "FX";
  else if (t === "presupuesto") lab = "P";
  return `<small class="cbte-mini">${esc(lab ? lab + " " + nro : nro)}</small>`;
}

/** Descarga filas de ventas como Excel (.xls legible por Excel / LibreOffice). */
function descargarExcelVentas(filas, nombreArchivo) {
  const cols = ["Fecha", "Hora", "Tipo", "Detalle", "Cliente", "CUIT", "Pago", "Total", "Estado", "Número", "Usuario"];
  const escXml = (v) => String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  const celda = (v) => {
    if (v == null || v === "") return `<Cell><Data ss:Type="String"></Data></Cell>`;
    if (typeof v === "number" || /^-?\d+(\.\d+)?$/.test(String(v))) {
      return `<Cell><Data ss:Type="Number">${escXml(v)}</Data></Cell>`;
    }
    return `<Cell><Data ss:Type="String">${escXml(v)}</Data></Cell>`;
  };
  const fila = (vals) => `<Row>${vals.map(celda).join("")}</Row>`;
  const rows = (filas || []).map((v) => {
    const ct = String(v.comprobante_tipo || v.tipo || "");
    const estado = ct === "presupuesto" || v.estado_factura === "presupuesto"
      ? "Presupuesto"
      : (v.tipo === "salida" ? "Salida" : (v.comprobante_cae || v.cae ? "Facturado" : (v.estado_factura || "Contado")));
    return [
      v.fecha || "",
      v.hora || "",
      ct || v.tipo || "",
      v.descripcion || "",
      v.cliente_nombre || "",
      v.cliente_cuit || "",
      etiquetaMedio(v.medio_pago) || "",
      Number(v.total || 0),
      estado,
      v.comprobante_numero || v.numero_txt || "",
      v.usuario_nombre || "",
    ];
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Ventas">
  <Table>
   ${fila(cols)}
   ${rows.map(fila).join("\n   ")}
  </Table>
 </Worksheet>
</Workbook>`;
  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombreArchivo || `ventas-${hoyInput()}.xls`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 800);
}

let ultimaPantallaNoImpresion = "";
function registrarPantallaParaVolver() {
  const h = location.hash || "";
  if (!h || /\/imprimir(\?|$)/.test(h)) return;
  ultimaPantallaNoImpresion = h;
}

function volverPantallaAnterior(fallback) {
  const destino = ultimaPantallaNoImpresion || fallback || "#/ventas";
  if (location.hash === destino) route();
  else location.hash = destino;
}

function hashVentas(f) {
  const p = new URLSearchParams();
  if (f.desde) p.set("desde", f.desde);
  if (f.hasta) p.set("hasta", f.hasta);
  if (f.estado) p.set("estado", f.estado);
  if (f.q) p.set("q", f.q);
  if (f.medio) p.set("medio", f.medio);
  if (f.cond) p.set("cond", f.cond);
  if (f.cliente) p.set("cliente", f.cliente);
  if (f.gas) p.set("gas", f.gas);
  if (f.total_min) p.set("total_min", f.total_min);
  if (f.total_max) p.set("total_max", f.total_max);
  if (f.panel) p.set("panel", f.panel);
  if (f.ver) p.set("ver", f.ver);
  if (f.prod) p.set("prod", f.prod);
  if (f.pto) p.set("pto", f.pto);
  return "#/ventas?" + p.toString();
}
const hashFacturacion = hashVentas;

async function actualizarBadgeVentas() {
  const a = document.querySelector('[data-nav="ventas"]');
  if (!a) return;
  if (rolActual() !== "admin" && rolActual() !== "cobrador") {
    a.classList.remove("nav-alerta");
    a.querySelector(".nav-badge")?.remove();
    return;
  }
  try {
    const r = await api("/api/caja/ventas?desde=" + hoyInput() + "&hasta=" + hoyInput());
    const n = Number(r.resumen?.pendientes_total || 0);
    let b = a.querySelector(".nav-badge");
    if (n > 0) {
      if (!b) {
        b = document.createElement("span");
        b.className = "nav-badge";
        a.appendChild(b);
      }
      b.textContent = n > 99 ? "99+" : String(n);
      a.classList.add("nav-alerta");
    } else {
      b?.remove();
      a.classList.remove("nav-alerta");
    }
  } catch (_) { /* ignore */ }
}

/** Badge rojo en el menú de órdenes de servicio: pendientes / abiertas (no entregadas ni canceladas). */
async function actualizarBadgeOrdenesServicio() {
  const a = document.querySelector('[data-nav="ordenes-servicio"]');
  if (!a) return;
  const puedeVer =
    puede("admin", "cobrador", "despacho", "reparto") ||
    puedePermiso("cajas.ordenes_servicio", "cajas.ver");
  if (!puedeVer || a.style.display === "none") {
    a.classList.remove("nav-alerta");
    a.querySelector(".nav-badge")?.remove();
    return;
  }
  try {
    const r = await api("/api/caja/ordenes-servicio?estado=abiertas", { silent: true });
    const n = (r.ordenes || []).filter((o) =>
      ["pendiente", "en_proceso", "listo"].includes(String(o.estado || "").toLowerCase()),
    ).length;
    let b = a.querySelector(".nav-badge");
    if (n > 0) {
      if (!b) {
        b = document.createElement("span");
        b.className = "nav-badge";
        a.appendChild(b);
      }
      b.textContent = n > 99 ? "99+" : String(n);
      a.classList.add("nav-alerta");
    } else {
      b?.remove();
      a.classList.remove("nav-alerta");
    }
  } catch (_) { /* ignore */ }
}

function mesAnteriorRango() {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth(); // 0-based current
  const desde = new Date(y, m - 1, 1);
  const hasta = new Date(y, m, 0);
  const p = (n) => String(n).padStart(2, "0");
  return {
    desde: `${desde.getFullYear()}-${p(desde.getMonth() + 1)}-${p(desde.getDate())}`,
    hasta: `${hasta.getFullYear()}-${p(hasta.getMonth() + 1)}-${p(hasta.getDate())}`,
  };
}

async function vistaAdminCae(params) {
  setNav("cae");
  const desde = params.get("desde") || primerDiaMes();
  const hasta = params.get("hasta") || hoyInput();
  const qTxt = (params.get("q") || "").trim().toLowerCase();
  const filtro = params.get("filtro") || "";
  const [comps, cfg] = await Promise.all([
    api("/api/caja/comprobantes?desde=" + desde + "&hasta=" + hasta).catch(() => ({ comprobantes: [] })),
    api("/api/config").catch(() => ({ config: {} })),
  ]);
  const cfgMap = cfg.config || {};
  const afipOk = !!(cfgMap.afip_cuit || cfgMap.afip_cert_ok);
  let rows = comps.comprobantes || [];
  if (qTxt) {
    rows = rows.filter((c) =>
      String(c.numero_txt || "").toLowerCase().includes(qTxt)
      || String(c.cliente_nombre || "").toLowerCase().includes(qTxt)
      || String(c.cae || "").toLowerCase().includes(qTxt)
    );
  }
  if (filtro === "con") rows = rows.filter((c) => c.cae);
  if (filtro === "sin") rows = rows.filter((c) => !c.cae && String(c.tipo || "").startsWith("factura_") && c.tipo !== "factura_x");
  const nCon = (comps.comprobantes || []).filter((c) => c.cae).length;
  const nSin = (comps.comprobantes || []).filter((c) => !c.cae && String(c.tipo || "").startsWith("factura_") && c.tipo !== "factura_x").length;
  const hashCae = (extra) => {
    const p = new URLSearchParams({ desde, hasta, ...extra });
    if (qTxt && !extra.q) p.set("q", params.get("q") || "");
    return "#/ventas/cae?" + p.toString();
  };
  app().innerHTML = `
    <h1>Administración de CAE</h1>
    <p class="lead">CAE de facturas electrónicas emitidas a ARCA / AFIP. El certificado se carga en <a href="#/config">Empresa</a>.</p>
    ${afipOk ? `<div class="banner-ok">AFIP configurado${cfgMap.afip_ambiente === "prod" ? " · producción" : " · homologación"}.</div>` : `<div class="banner-fact">Todavía no hay certificado ARCA. Las facturas se graban, pero el CAE queda pendiente hasta configurar Empresa.</div>`}
    <div class="grid stats">
      <div class="card stat cargado"><div class="n">${nCon}</div><small>Con CAE</small></div>
      <div class="card stat vacio"><div class="n">${nSin}</div><small>Fiscales sin CAE</small></div>
    </div>
    <form class="toolbar hist-filtros-compact" id="form-cae" style="margin-top:12px">
      <div class="field"><label>Desde</label><input type="date" name="desde" value="${esc(desde)}"></div>
      <div class="field"><label>Hasta</label><input type="date" name="hasta" value="${esc(hasta)}"></div>
      <div class="field" style="flex:1"><label>Buscar</label><input name="q" value="${esc(params.get("q") || "")}" placeholder="Número, cliente o CAE"></div>
      <input type="hidden" name="filtro" value="${esc(filtro)}">
      <button class="btn" type="submit">Filtrar</button>
      <a class="btn ${filtro === "con" ? "" : "secondary"}" href="${hashCae({ filtro: "con" })}">Con CAE</a>
      <a class="btn ${filtro === "sin" ? "" : "secondary"}" href="${hashCae({ filtro: "sin" })}">Sin CAE</a>
      <a class="btn ghost" href="#/ventas/cae">Todos</a>
    </form>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th>CAE</th><th>Vto. CAE</th><th>Total</th><th></th></tr></thead>
        <tbody>
          ${rows.map((c) => `
            <tr>
              <td class="mono">${esc(fmtFecha(c.fecha))}</td>
              <td>${esc(c.tipo_label || c.tipo)} ${esc(c.numero_txt || "")}</td>
              <td>${esc(c.cliente_nombre || "—")}</td>
              <td class="mono">${c.cae ? esc(c.cae) : "<em>Pendiente</em>"}</td>
              <td class="mono">${c.cae_vto ? esc(fmtFecha(c.cae_vto)) : "—"}</td>
              <td class="mono">${money(c.total)}</td>
              <td><a class="btn ghost" href="#/comprobante/${c.id}/imprimir">📄 Ver</a></td>
            </tr>`).join("") || `<tr><td colspan="7" class="empty">No hay comprobantes en el período.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#form-cae").onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const p = new URLSearchParams();
    if (fd.desde) p.set("desde", fd.desde);
    if (fd.hasta) p.set("hasta", fd.hasta);
    if (fd.q) p.set("q", fd.q);
    if (fd.filtro) p.set("filtro", fd.filtro);
    location.hash = "#/ventas/cae?" + p.toString();
  };
}

async function emitirNcComprobante(id, extra = {}) {
  const r = await api("/api/caja/comprobantes/" + id + "/nota-credito", { method: "POST", body: extra });
  toast("NC " + (r.comprobante?.numero_txt || "") + (r.comprobante?.cae ? " · CAE " + r.comprobante.cae : ""));
  if (r.comprobante?.id) location.hash = "#/comprobante/" + r.comprobante.id + "/imprimir";
}

async function confirmarNcTotal(id, saldo) {
  if (!confirm("¿Emitir comprobante cancelatorio (nota de crédito) por el total de esta factura?")) return;
  const cancelar = Number(saldo || 0) <= 0.009 || confirm("Esta factura tiene saldo. ¿Cancelar la deuda?");
  const anularVenta = confirm("¿Anular esta venta en las estadísticas?\nAceptar = sí (recomendado).");
  await emitirNcComprobante(id, { cancelar_deuda: cancelar, anular_venta: anularVenta });
}

async function abrirNcParcial(id) {
  const data = await api("/api/caja/comprobantes/" + id + "/imprimir");
  const c = data.comprobante || {};
  const items = c.items || [];
  if (!items.length) { toast("La factura no tiene artículos", true); return; }
  abrirModal(`
    <h2>Nota de crédito por artículo</h2>
    <p class="lead">${esc(c.tipo_label || c.tipo)} ${esc(c.numero_txt || "")} · ${esc(c.cliente_nombre || "")}</p>
    <form id="form-nc-par" class="grid form">
      <div class="table-wrap full"><table>
        <thead><tr><th></th><th>Artículo</th><th>Cant. orig.</th><th>A acreditar</th><th>P.U.</th></tr></thead>
        <tbody>
          ${items.map((it) => `
            <tr>
              <td><input type="checkbox" name="on_${it.id}" checked></td>
              <td>${esc(it.descripcion || "")}</td>
              <td class="mono">${esc(it.cantidad)}</td>
              <td><input name="cant_${it.id}" inputmode="decimal" value="${esc(it.cantidad)}" style="width:5.5rem"></td>
              <td class="mono">${money(it.precio_unitario)}</td>
            </tr>`).join("")}
        </tbody>
      </table></div>
      ${Number(c.saldo) > 0.009 ? `<label class="field full"><input type="checkbox" name="cancelar_deuda" checked> Cancelar el saldo / deuda de esta factura</label>` : ""}
      <label class="field full"><input type="checkbox" name="anular_venta" checked> Anular la venta en estadísticas (si es el total)</label>
      <div class="field full"><button class="btn copper" type="submit">Emitir NC</button></div>
    </form>`);
  $("#form-nc-par").onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const sel = [];
    for (const it of items) {
      if (!fd.get("on_" + it.id)) continue;
      const cant = parseMonto(fd.get("cant_" + it.id)) || Number(it.cantidad || 0);
      if (cant > 0) sel.push({ id: it.id, cantidad: cant });
    }
    if (!sel.length) { toast("Marcá al menos un artículo", true); return; }
    try {
      cerrarModal();
      await emitirNcComprobante(id, {
        items: sel,
        cancelar_deuda: fd.get("cancelar_deuda") !== null,
        anular_venta: fd.get("anular_venta") !== null,
      });
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaFacturacion(params) {
  setNav("ventas");
  actualizarBadgeVentas();
  const esAdmin = rolActual() === "admin";
  const desde = params.get("desde") || primerDiaMes();
  const hasta = params.get("hasta") || hoyInput();
  const estado = params.get("estado") || "";
  const qTxt = params.get("q") || "";
  const medio = params.get("medio") || "";
  const condF = params.get("cond") || "";
  const clienteF = params.get("cliente") || "";
  const gasF = params.get("gas") || "";
  const panel = params.get("panel") || "";
  const ver = params.get("ver") || "todo";
  const prodQ = params.get("prod") || "";
  const ptoF = params.get("pto") || "";
  const ptoInd = String(state.config?.afip_pto_vta || "").replace(/\D/g, "");
  const ptoMed = String(state.config?.afip_pto_vta_medicinal || "").replace(/\D/g, "");
  const q = new URLSearchParams({ desde, hasta });
  if (estado) q.set("estado", estado);
  if (ptoF) q.set("pto", ptoF);
  if (qTxt) q.set("q", qTxt);
  if (medio) q.set("medio", medio);
  if (condF) q.set("cond", condF);
  if (clienteF) q.set("cliente", clienteF);
  if (gasF) q.set("gas", gasF);
  const [data, comps] = await Promise.all([
    api("/api/caja/ventas?" + q.toString()),
    api("/api/caja/comprobantes?desde=" + desde + "&hasta=" + hasta).catch(() => ({ comprobantes: [] })),
  ]);
  const precios = data.precios || [];
  const gases = precios.filter((p) => p.tipo === "gas");
  const r = data.resumen || {};
  const porProd = data.por_producto || [];
  const totalProd = porProd.reduce((s, x) => s + Number(x.total || 0), 0);
  const nVentas = (data.ventas || []).filter((v) => v.tipo !== "salida").length;
  let comprobantes = comps.comprobantes || [];
  const estadosSel = estado.split(",").filter(Boolean);
  if (estadosSel.includes("caja") && !estadosSel.includes("facturado") && !estadosSel.includes("nc") && !estadosSel.includes("comprobantes")) comprobantes = [];
  else if (estadosSel.includes("salida") && estadosSel.length === 1) comprobantes = [];
  else if (estadosSel.includes("facturado") && !estadosSel.includes("nc") && !estadosSel.includes("caja")) comprobantes = comprobantes.filter((c) => c.cae);
  else if (estadosSel.includes("nc") && estadosSel.length === 1) comprobantes = comprobantes.filter((c) => String(c.tipo || "").startsWith("nota_credito"));
  else if (estadosSel.includes("contado") && estadosSel.length === 1) comprobantes = comprobantes.filter((c) => !c.cae && (c.tipo === "factura_x" || c.tipo === "remito_interno"));
  else if (estadosSel.includes("presupuesto") && estadosSel.length === 1) comprobantes = comprobantes.filter((c) => c.tipo === "presupuesto");
  const mesAnt = mesAnteriorRango();
  const condsFiltro = data.condiciones_filtro || [];
  const condsActivas = condsFiltro.filter((c) => Number(c.activo) && !Number(c.borrado));
  const condsBaja = condsFiltro.filter((c) => !Number(c.activo) || Number(c.borrado));
  const optCond = (c, suf = "") => `<option value="${c.id}" ${condF === String(c.id) ? "selected" : ""}>${esc(c.nombre)}${suf}</option>`;
  const baseHash = { desde, hasta, estado, q: qTxt, medio, cond: condF, cliente: clienteF, gas: gasF, ver, prod: prodQ, pto: ptoF };
  const filtrosEstado = [
    ["caja", "Ventas de caja"],
    ["facturado", "Facturadas (con CAE)"],
    ["cuenta", "Cuenta corriente"],
    ["recibo", "Recibos (pagos)"],
    ["comprobantes", "Comprobantes"],
    ["presupuesto", "Presupuestos"],
    ["nc", "Notas de crédito"],
    ["contado", "Contado / remito"],
    ["salida", "Salidas"],
  ];
  const verLabel = !estadosSel.length
    ? "Todos"
    : filtrosEstado.filter(([id]) => estadosSel.includes(id)).map(([, n]) => n).join(" + ") || "Ver";
  const ayer = fechaOffset(-1);
  const d7 = fechaOffset(-6);
  const gasLabel = gasF === "general" ? "Otros / general" : ((gases.find((g) => g.gas === gasF) || {}).nombre || gasF);
  const listasExp = [
    ["", "Todo el período", "Ventas y presupuestos del rango de fechas."],
    ["facturado", "Facturadas (CAE)", "Solo comprobantes con CAE."],
    ["caja", "Ventas de caja", "Cobros sin factura electrónica."],
    ["presupuesto", "Presupuestos", "Solo presupuestos guardados."],
    ["contado", "Contado / remito", "Ventas cobradas en negro o remito X."],
  ];
  app().innerHTML = `
    <h1>🧾 Ventas</h1>
    <p class="lead">${esc(fmtFecha(desde))} – ${esc(fmtFecha(hasta))} · ${nVentas} movimiento(s)${gasF ? " · filtro " + esc(gasLabel) : ""}.</p>

    <div class="toolbar fact-acciones">
      <a class="btn copper" href="#/facturar">➕ Nueva factura</a>
      <div class="dl-menu">
        <button type="button" class="btn secondary" id="btn-listados">⬇ Exportar ▾</button>
        <div class="dl-panel" id="dl-ventas" hidden>
          <div class="dl-grupo">Excel</div>
          ${listasExp.map(([est, nom, tip]) => {
            const qq = new URLSearchParams({ desde, hasta });
            if (est) qq.set("estado", est);
            return `<a class="dl-item" href="/api/caja/ventas.xlsx?${qq}" title="${esc(tip)}"><strong>${esc(nom)}</strong><small>${esc(tip)}</small></a>`;
          }).join("")}
          <div class="dl-grupo">CSV</div>
          ${listasExp.map(([est, nom, tip]) => {
            const qq = new URLSearchParams({ desde, hasta });
            if (est) qq.set("estado", est);
            return `<a class="dl-item" href="/api/caja/ventas.csv?${qq}" title="${esc(tip)}"><strong>${esc(nom)} · CSV</strong><small>${esc(tip)}</small></a>`;
          }).join("")}
        </div>
      </div>
      <a class="btn secondary" href="${hashVentas({ ...baseHash, panel: panel === "stats" ? "" : "stats" })}">${panel === "stats" ? "📋 Historial" : "📊 Estadísticas"}</a>
      <a class="btn ghost" href="#/deudas">📉 Deudas</a>
      <a class="btn ghost" href="#/cobrar">💵 Cobrar</a>
      ${esAdmin ? `<a class="btn ghost" href="#/caja/config">⚙ Precios</a>` : ""}
    </div>
    <div class="toolbar hist-rapidos">
      <a class="btn ${desde === hoyInput() && hasta === hoyInput() ? "" : "ghost"}" href="${hashVentas({ ...baseHash, desde: hoyInput(), hasta: hoyInput() })}">Hoy</a>
      <a class="btn ${desde === ayer && hasta === ayer ? "" : "ghost"}" href="${hashVentas({ ...baseHash, desde: ayer, hasta: ayer })}">Ayer</a>
      <a class="btn ${desde === d7 && hasta === hoyInput() ? "" : "ghost"}" href="${hashVentas({ ...baseHash, desde: d7, hasta: hoyInput() })}">7 días</a>
      <a class="btn ${desde === primerDiaMes() && hasta === hoyInput() ? "" : "ghost"}" href="${hashVentas({ ...baseHash, desde: primerDiaMes(), hasta: hoyInput() })}">Este mes</a>
    </div>

    ${panel === "stats" ? `
    <div class="card" id="panel-stats" style="margin:14px 0">
      <div class="toolbar" style="justify-content:space-between">
        <h3 style="margin:0">📊 Estadísticas del período</h3>
        <a class="btn ghost" href="${hashVentas(baseHash)}">Cerrar</a>
      </div>
      <div class="resumen-caja resumen-fact" style="margin-top:10px">
        <div class="card"><small>Total vendido</small><div class="n">${money(r.ventas)}</div></div>
        <div class="card"><small>Efectivo</small><div class="n">${money(r.efectivo)}</div></div>
        <div class="card"><small>Transf. / tarjeta</small><div class="n">${money((r.transferencia || 0) + (r.tarjeta || 0))}</div></div>
        <div class="card"><small>Cheques</small><div class="n">${money((r.cheque || 0) + (r.echeq || 0))}</div></div>
        <div class="card"><small>Facturado (CAE)</small><div class="n">${money(r.facturado)}</div></div>
        <div class="card"><small>En caja</small><div class="n">${money(r.en_caja)}</div></div>
      </div>
      <h4 style="margin:16px 0 8px">Por producto</h4>
      <form id="form-prod-busca" class="toolbar" style="margin-bottom:8px">
        <a class="btn ghost" href="${hashVentas({ ...baseHash, panel: "stats", desde: primerDiaMes(), hasta: hoyInput() })}">Este mes</a>
        <a class="btn ghost" href="${hashVentas({ ...baseHash, panel: "stats", desde: mesAnt.desde, hasta: mesAnt.hasta })}">Mes anterior</a>
        <a class="btn ghost" href="${hashVentas({ ...baseHash, panel: "stats", desde: hoyInput(), hasta: hoyInput() })}">Hoy</a>
        <input name="prod" value="${esc(prodQ)}" placeholder="Buscar un producto…" style="min-width:180px">
        <button class="btn" type="submit">Ver movimientos</button>
        ${gasF || prodQ ? `<a class="btn secondary" href="${hashVentas({ ...baseHash, panel: "stats", gas: "", prod: "" })}">Quitar filtro</a>` : ""}
      </form>
      <div id="prod-movs"></div>
      <div class="grid bruto-mes fact-prod-grid">
        ${porProd.map((p) => {
          const key = p.clave === "general" ? "general" : (String(p.clave).startsWith("reg:") ? p.clave.slice(4) : p.clave);
          const on = gasF === key || gasF === p.clave;
          return `<a class="card stat ${on ? "cargado" : "en_cliente"}"
             href="${hashVentas({ ...baseHash, panel: "stats", gas: key })}">
            <small>${esc(p.nombre)}</small>
            <div class="n" style="font-size:1.1rem">${money(p.total)}</div>
            <small>${esc(fmtCantCaja(p.cantidad))} · ${p.n} · ${totalProd ? Math.round(100 * p.total / totalProd) : 0}%</small>
          </a>`;
        }).join("") || `<p class="empty">Sin ventas de productos.</p>`}
      </div>
      ${gasF ? `<p class="lead" style="margin-top:10px">Filtrado: <b>${esc(gasLabel)}</b>. Las líneas del historial abajo corresponden a este producto.</p>` : ""}
    </div>` : ""}

    <h2 style="margin:18px 0 8px;font-size:1.1rem">Historial</h2>
    <form id="form-hist-filtros" class="card toolbar hist-filtros-compact">
      <div class="field"><label>Desde</label><input type="date" name="desde" value="${esc(desde)}"></div>
      <div class="field"><label>Hasta</label><input type="date" name="hasta" value="${esc(hasta)}"></div>
      <div class="field" style="flex:1.2"><label>Buscar</label><input name="q" value="${esc(qTxt)}" placeholder="Detalle o cliente"></div>
      <div class="field filtro-ver">
        <label>Ver</label>
        <button type="button" class="btn secondary" id="btn-ver-combo">${esc(verLabel)} ▾</button>
        <div class="dl-panel" id="ver-panel" hidden>
          ${filtrosEstado.map(([id, nom]) =>
            `<label class="dl-item"><input type="checkbox" name="estado_multi" value="${esc(id)}" ${estadosSel.includes(id) ? "checked" : ""}> ${esc(nom)}</label>`
          ).join("")}
          <button type="submit" class="btn" style="margin:8px">Aplicar</button>
        </div>
      </div>
      <div class="field"><label>Pago</label>
        <select name="medio">
          <option value="">Todos</option>
          ${[["efectivo","Efectivo"],["transferencia","Transfer."],["tarjeta","Tarjeta"],["cheque","Cheque"],["echeq","ECHEQ"],["cuenta_corriente","Cuenta corriente"]].map(([k,n]) =>
            `<option value="${k}" ${medio === k ? "selected" : ""}>${n}</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>Condición de pago</label>
        <select name="cond">
          <option value="">Todas</option>
          ${condsActivas.map((c) => optCond(c)).join("")}
          ${condsBaja.length ? `<optgroup label="Borradas o inactivas">${condsBaja.map((c) => optCond(c, Number(c.borrado) ? " (borrada)" : " (inactiva)")).join("")}</optgroup>` : ""}
          <option value="sin" ${condF === "sin" ? "selected" : ""}>Sin condición</option>
        </select>
      </div>
      <div class="field"><label>Punto de venta</label>
        <select name="pto">
          <option value="">Todos</option>
          ${ptoInd ? `<option value="${esc(ptoInd)}" ${ptoF === ptoInd ? "selected" : ""}>${esc(ptoInd)} · Industrial</option>` : ""}
          ${ptoMed ? `<option value="${esc(ptoMed)}" ${ptoF === ptoMed ? "selected" : ""}>${esc(ptoMed)} · Medicinal</option>` : ""}
        </select>
      </div>
      <input type="hidden" name="gas" value="${esc(gasF)}">
      <input type="hidden" name="cliente" value="${esc(clienteF)}">
      <button class="btn" type="submit">Filtrar</button>
      <a class="btn ghost" href="#/ventas">Limpiar</a>
    </form>

    <div class="toolbar" style="margin:8px 0">
      <button type="button" class="btn ghost" id="btn-sel-todas">Seleccionar / deseleccionar todo</button>
      <button type="button" class="btn secondary" id="btn-pdf-sel">⬇ PDF de seleccionados</button>
      <button type="button" class="btn secondary" id="btn-excel-sel">⬇ Excel de seleccionados</button>
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr>
          <th></th>
          <th>Fecha</th><th>Detalle</th><th>Cliente</th><th>Pago</th><th>Total</th><th>Estado</th><th>Cobró</th><th></th>
        </tr></thead>
        <tbody>
          ${(data.ventas || []).map((v) => `
            <tr class="${claseFilaVenta(v)}">
              <td><input type="checkbox" class="hist-chk" ${v.tipo === "recibo" ? "" : "checked"} data-total="${v.tipo === "salida" ? -Number(v.total || 0) : Number(v.total || 0)}" data-cid="${v.comprobante_id || ""}" data-vid="${v.id || ""}"></td>
              <td class="mono">${fmtFecha(v.fecha)} ${esc(v.hora || "")}</td>
              <td>${esc(v.descripcion)}</td>
              <td>${esc(v.cliente_nombre || "—")}</td>
              <td>${esc(etiquetaMedio(v.medio_pago) || "—")}${v.condicion_pago_nombre ? `<br><small>${esc(v.condicion_pago_nombre)}</small>` : ""}</td>
              <td class="mono">${v.tipo === "salida" ? "−" : ""}${money(v.total)}</td>
              <td>${etiquetaMov(v)} ${nroCbteMini(v)}</td>
              <td><small>${esc(v.usuario_nombre || "")}</small></td>
              <td class="actions">${htmlMenuVenta(v)}</td>
            </tr>`).join("") || `<tr><td colspan="9" class="empty">No hay movimientos con esos filtros.</td></tr>`}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5" style="text-align:right;font-weight:700">Suma de seleccionados</td>
            <td class="mono" id="suma-hist" colspan="4"></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
  $("#form-hist-filtros").onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const multi = [...e.target.querySelectorAll("input[name=estado_multi]:checked")].map((x) => x.value);
    fd.estado = multi.join(",");
    if (panel === "stats") fd.panel = "stats";
    location.hash = hashVentas(fd);
  };
  const vp = $("#ver-panel");
  $("#btn-ver-combo")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (vp) vp.hidden = !vp.hidden;
  });
  vp?.addEventListener("click", (e) => e.stopPropagation());
  const recalcSuma = () => {
    let s = 0;
    let n = 0;
    document.querySelectorAll(".hist-chk:checked").forEach((chk) => {
      s += Number(chk.dataset.total || 0);
      n++;
    });
    const el = $("#suma-hist");
    if (el) el.innerHTML = `${n} · <b>${money(s)}</b>`;
  };
  document.querySelectorAll(".hist-chk").forEach((chk) => chk.addEventListener("change", recalcSuma));
  recalcSuma();
  $("#btn-sel-todas")?.addEventListener("click", () => {
    const chks = [...document.querySelectorAll(".hist-chk")];
    const allOn = chks.length && chks.every((c) => c.checked);
    chks.forEach((c) => { c.checked = !allOn; });
    recalcSuma();
  });
  $("#btn-pdf-sel")?.addEventListener("click", () => {
    const cids = [...document.querySelectorAll(".hist-chk:checked")].map((c) => c.dataset.cid).filter(Boolean);
    if (!cids.length) { toast("Las líneas seleccionadas no tienen comprobante para PDF", true); return; }
    location.hash = "#/ventas/lote?c=" + encodeURIComponent(cids.join(","));
  });
  $("#btn-excel-sel")?.addEventListener("click", () => {
    const chks = [...document.querySelectorAll(".hist-chk:checked")];
    if (!chks.length) { toast("Seleccioná al menos una línea", true); return; }
    const porVid = Object.fromEntries((data.ventas || []).filter((v) => v.id != null).map((v) => [String(v.id), v]));
    const porCid = Object.fromEntries((data.ventas || []).filter((v) => v.comprobante_id).map((v) => [String(v.comprobante_id), v]));
    const filas = chks.map((chk) => {
      const vid = chk.dataset.vid;
      const cid = chk.dataset.cid;
      return (vid && porVid[vid]) || (cid && porCid[cid]) || null;
    }).filter(Boolean);
    if (!filas.length) { toast("No se pudieron armar las filas para Excel", true); return; }
    descargarExcelVentas(filas, `ventas-${desde}_${hasta}.xls`);
    toast(`Excel: ${filas.length} registro(s)`);
  });
  const dl = $("#dl-ventas");
  $("#btn-listados").onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dl.hidden = !dl.hidden;
  };
  dl.addEventListener("click", (e) => e.stopPropagation());
  setTimeout(() => document.addEventListener("click", () => { dl.hidden = true; }, { once: true }), 0);
  const porId = Object.fromEntries((data.ventas || []).filter((v) => v.id != null).map((v) => [v.id, v]));
  document.querySelectorAll("[data-edit-v]").forEach((b) => {
    b.onclick = () => abrirEdicionVenta(porId[b.dataset.editV]);
  });
  document.querySelectorAll("[data-nc-total]").forEach((b) => {
    b.onclick = () => {
      const c = comprobantes.find((x) => String(x.id) === String(b.dataset.ncTotal))
        || (data.ventas || []).find((x) => String(x.comprobante_id) === String(b.dataset.ncTotal));
      confirmarNcTotal(b.dataset.ncTotal, c?.saldo || c?.comprobante_saldo || 0).catch((err) => toast(err.message, true));
    };
  });
  document.querySelectorAll("[data-nc-parcial]").forEach((b) => {
    b.onclick = () => abrirNcParcial(b.dataset.ncParcial).catch((err) => toast(err.message, true));
  });
  $("#form-prod-busca")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const prod = e.target.prod.value.trim();
    location.hash = hashVentas({ ...baseHash, panel: "stats", prod });
  });
  if (panel === "stats" && prodQ) {
    const box = $("#prod-movs");
    if (box) {
      box.innerHTML = `<p class="lead">Buscando movimientos de <b>${esc(prodQ)}</b>…</p>`;
      api("/api/caja/producto-movimientos?q=" + encodeURIComponent(prodQ) + "&desde=" + desde + "&hasta=" + hasta)
        .then((r) => {
          const movs = r.movimientos || [];
          box.innerHTML = `
            <h4>Movimientos de ${esc(prodQ)} (${movs.length})</h4>
            <div class="table-wrap"><table>
              <thead><tr><th>Fecha</th><th>Hora</th><th>Cliente</th><th>Comprobante</th><th>Cant.</th><th>Total</th></tr></thead>
              <tbody>
                ${movs.map((m) => `
                  <tr class="${Number(m.anulada) || String(m.venta_tipo || "").startsWith("nota_credito") ? "fila-nc" : ""}">
                    <td class="mono">${esc(fmtFecha(m.fecha))}</td>
                    <td class="mono">${esc(m.hora || "")}</td>
                    <td>${esc(m.cliente_nombre || "—")}</td>
                    <td>${m.comprobante_id
                      ? `<a href="#/comprobante/${m.comprobante_id}/imprimir">${esc((m.comprobante_tipo || "") + " " + (m.numero_txt || ""))}</a>`
                      : `<a href="#/venta/${m.venta_id}/imprimir">Venta ${m.venta_id}</a>`}</td>
                    <td class="mono">${esc(fmtCantCaja(m.cantidad))}</td>
                    <td class="mono">${money(m.total)}</td>
                  </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin movimientos de ese producto.</td></tr>`}
              </tbody>
            </table></div>`;
        })
        .catch((err) => { box.innerHTML = `<p class="empty">${esc(err.message)}</p>`; });
    }
  }
}


async function vistaImprimirLote(params) {
  setNav("ventas");
  const cids = String(params.get("c") || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!cids.length) {
    app().innerHTML = `<p class="empty">No hay comprobantes para imprimir.</p><p><button type="button" class="btn" id="btn-volver-lote">← Volver</button></p>`;
    $("#btn-volver-lote").onclick = () => volverPantallaAnterior("#/ventas");
    return;
  }
  const bloques = [];
  for (const id of cids) {
    try {
      const data = await api("/api/caja/comprobantes/" + id + "/imprimir");
      const c = data.comprobante || {};
      const cfg = data.empresa || {};
      const condNom = c.condicion?.nombre || (Number(c.saldo) > 0.009 ? "CUENTA CORRIENTE" : "CONTADO");
      bloques.push(htmlDocGn({
        artId: "art-lote-" + id,
        cfg,
        tipo: c.tipo,
        titulo: String(c.tipo_label || "").toUpperCase(),
        numero: c.numero_txt,
        fechaTxt: fmtFecha(c.fecha),
        fechaIso: c.fecha,
        cliente: {
          nombre: c.cliente_nombre,
          codigo: c.cliente_codigo,
          cuit: c.cliente_cuit,
          direccion: c.cliente_direccion,
          localidad: c.cliente_localidad,
          provincia: c.cliente_provincia,
          telefono: c.cliente_telefono,
          factura_tipo: c.cliente_factura_tipo,
          rubro: c.cliente_rubro,
        },
        items: c.items || [],
        total: c.total,
        neto: c.neto,
        iva: c.iva,
        ivaAlic: c.iva_alicuota,
        ivaDetalle: c.iva_detalle,
        condicion: String(condNom || "").toUpperCase(),
        cae: c.cae,
        caeVto: c.cae_vto,
        puntoVenta: c.punto_venta_afip,
        tipoAfip: c.tipo_afip,
        nroCmp: c.numero,
        vendedor: c.usuario_nombre,
        modo: String(c.tipo || "").startsWith("recibo") ? "recibo" : "factura",
      }));
    } catch (err) {
      bloques.push(`<p class="empty">Comprobante ${esc(id)}: ${esc(err.message)}</p>`);
    }
  }
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn copper" id="btn-print-lote">🖨 Imprimir / Guardar PDF</button>
      <button type="button" class="btn ghost" id="btn-volver-lote">← Volver</button>
    </div>
    ${bloques.join(`<div class="salto-pagina"></div>`)}`;
  $("#btn-print-lote").onclick = () => imprimirDocumentoGn();
  $("#btn-volver-lote").onclick = () => volverPantallaAnterior("#/ventas");
}

function refrescarTrasEditarVenta(desdeCobrar) {
  if (desdeCobrar || (location.hash || "").startsWith("#/cobrar")) return vistaCobrar();
  return route();
}

function abrirAjusteTotal(v, desdeCobrar) {
  if (!v) return;
  const totTxt = String(v.total ?? "").replace(".", ",");
  abrirModal(`
    <h2>Ajustar total cobrado</h2>
    <p class="lead">${esc(v.descripcion)}${v.cliente_nombre ? `<br><small>${esc(v.cliente_nombre)}</small>` : ""}</p>
    <p>Actual: <strong>${money(v.total)}</strong>${Number(v.cantidad) ? ` · ${esc(fmtCantCaja(v.cantidad))} × ${money(v.precio_unitario)}` : ""}</p>
    <form id="form-aj-tot" class="grid form">
      <div class="field full"><label>Total a cobrar</label>
        <input name="total" class="total-edit-input" inputmode="decimal" value="${esc(totTxt)}" required>
      </div>
      <div class="field full"><button class="btn copper" type="submit">Guardar total</button></div>
    </form>`);
  const form = $("#form-aj-tot");
  form.total.focus();
  form.total.select();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const raw = String(form.total.value || "").trim();
    if (!raw) return toast("Indicá el total", true);
    try {
      await api("/api/caja/ventas/" + v.id, {
        method: "PUT",
        body: {
          total: raw,
          cantidad: v.cantidad,
          descripcion: v.descripcion,
        },
      });
      cerrarModal();
      toast("Total actualizado");
      await refrescarTrasEditarVenta(desdeCobrar);
    } catch (err) { toast(err.message, true); }
  };
}

function abrirEdicionVenta(v, desdeCobrar) {
  if (!v) return;
  const totTxt = String(v.total ?? "").replace(".", ",");
  const puTxt = String(v.precio_unitario ?? "").replace(".", ",");
  const medio = String(v.medio_pago || "efectivo").toLowerCase() || "efectivo";
  abrirModal(`
    <h2>Modificar venta</h2>
    <p class="lead">Podés cambiar el total y el medio de pago.</p>
    <form id="form-ed-v" class="grid form">
      <div class="field full"><label>Descripción</label><input name="descripcion" value="${esc(v.descripcion)}" required></div>
      <div class="field"><label>Cantidad</label><input name="cantidad" inputmode="decimal" value="${esc(v.cantidad)}"></div>
      <div class="field"><label>Precio unitario</label><input name="precio_unitario" inputmode="decimal" value="${esc(puTxt)}"></div>
      <div class="field full"><label>Total a cobrar</label><input name="total" class="total-edit-input" inputmode="decimal" value="${esc(totTxt)}"></div>
      ${v.tipo === "salida" ? (
        (medio === "cheque" || medio === "echeq")
          ? `<p class="lead">Medio: ${etiquetaMedio(medio)} de la cartera. No se cambia desde acá.</p>`
          : `<div class="field full"><label>Con qué salió</label>
              <select name="medio_pago">
                <option value="efectivo" ${medio === "efectivo" || !medio ? "selected" : ""}>Efectivo</option>
                <option value="transferencia" ${medio === "transferencia" ? "selected" : ""}>Transferencia</option>
              </select>
            </div>`
      ) : `
        <div class="field full"><label>Cómo pagó</label>
          <select name="medio_pago">
            <option value="efectivo" ${medio === "efectivo" ? "selected" : ""}>Efectivo</option>
            <option value="transferencia" ${medio === "transferencia" ? "selected" : ""}>Transferencia</option>
            <option value="tarjeta" ${medio === "tarjeta" ? "selected" : ""}>Tarjeta</option>
          </select>
        </div>
        <div class="field full"><label>Cliente (nombre o CUIT, si cambia)</label><input id="ed-cli-q" placeholder="${esc(v.cliente_nombre || "Buscar cliente")}"></div>
        <div id="ed-cli-res" class="cant-rapida"></div>
        <input type="hidden" name="cliente_id" id="ed-cli-id" value="${v.cliente_id || ""}">
      `}
      <div class="field full"><button class="btn copper" type="submit">Guardar cambios</button></div>
    </form>`);
  const form = $("#form-ed-v");
  const q = $("#ed-cli-q");
  if (q) {
    let timer;
    q.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const s = q.value.trim();
        const box = $("#ed-cli-res");
        if (!box || s.length < 2) { if (box) box.innerHTML = ""; return; }
        const res = await api("/api/clientes?q=" + encodeURIComponent(s));
        box.innerHTML = res.clientes.slice(0, 8).map((c) => `<button type="button" class="btn ghost" data-pick="${c.id}">${esc(c.nombre)}</button>`).join("");
        box.querySelectorAll("[data-pick]").forEach((b) => {
          b.onclick = () => {
            $("#ed-cli-id").value = b.dataset.pick;
            q.value = b.textContent;
            box.innerHTML = "";
          };
        });
      }, 250);
    };
  }
  let editandoTotal = false;
  form.total.addEventListener("focus", () => { editandoTotal = true; });
  form.total.addEventListener("blur", () => { editandoTotal = false; });
  const syncDesdeUnitario = () => {
    if (editandoTotal || document.activeElement === form.total) return;
    const cant = parseMonto(form.cantidad.value) || 0;
    const pu = parseMonto(form.precio_unitario.value) || 0;
    form.total.value = String(Math.round(cant * pu * 100) / 100).replace(".", ",");
  };
  const syncDesdeTotal = () => {
    const cant = parseMonto(form.cantidad.value) || 0;
    const tot = parseMonto(form.total.value) || 0;
    if (cant > 0) form.precio_unitario.value = String(Math.round((tot / cant) * 100) / 100).replace(".", ",");
  };
  form.cantidad.addEventListener("input", syncDesdeUnitario);
  form.precio_unitario.addEventListener("input", syncDesdeUnitario);
  form.total.addEventListener("input", syncDesdeTotal);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form).entries());
    const body = {
      descripcion: fd.descripcion,
      cantidad: fd.cantidad,
      precio_unitario: fd.precio_unitario,
      total: fd.total,
    };
    if (fd.medio_pago) body.medio_pago = fd.medio_pago;
    if (v.tipo !== "salida") {
      if (fd.cliente_id) body.cliente_id = Number(fd.cliente_id);
    }
    try {
      await api("/api/caja/ventas/" + v.id, { method: "PUT", body });
      cerrarModal();
      toast("Venta actualizada");
      await refrescarTrasEditarVenta(desdeCobrar);
    } catch (err) { toast(err.message, true); }
  };
}

function tabsCompras(activo) {
  const items = [
    ["hub", "Menú", "#/compras"],
    ["factura", "Factura", "#/compras/factura"],
    ["ordenes", "Órdenes", "#/compras/ordenes"],
    ["historial", "Historial", "#/compras/historial"],
    ["cuenta", "Cuentas", "#/compras/cuenta"],
    ["stats", "Estadística", "#/compras/estadisticas"],
  ];
  return `<div class="toolbar no-print">${items.map(([id, nom, href]) =>
    `<a class="btn ${activo === id ? "" : "ghost"}" href="${href}">${nom}</a>`
  ).join("")}</div>`;
}

function labelCondicionCompra(c) {
  if (c === "contado") return "Contado";
  if (c === "transferencia") return "Transferencia";
  return "Cuenta corriente";
}

async function vistaComprasHub() {
  setNav("compras");
  const [resumen, cuentas] = await Promise.all([
    api("/api/compras/resumen").catch(() => ({})),
    api("/api/compras/cuentas").catch(() => ({ deuda_total: 0 })),
  ]);
  app().innerHTML = `
    <h1>Compras</h1>
    <p class="lead">Elegí qué querés hacer. Los proveedores se administran desde Catálogo.</p>
    <div class="grid stats">
      <div class="card stat total"><div class="n">${money(resumen.total_mes || 0)}</div><small>Compras del mes</small></div>
      <div class="card stat cargado"><div class="n">${resumen.n_mes || 0}</div><small>Comprobantes del mes</small></div>
      <a class="card stat en_cliente" href="#/compras/cuenta"><div class="n">${money(cuentas.deuda_total || 0)}</div><small>Deuda proveedores</small></a>
    </div>
    <div class="grid form envios-hub" style="margin-top:16px">
      <a class="card envio-pick despacho" href="#/compras/factura">
        <strong>Factura proveedor</strong>
        <p class="lead">Cargar factura, remito o ticket con condición de pago</p>
      </a>
      <a class="card envio-pick" href="#/compras/ordenes">
        <strong>Órdenes de compra</strong>
        <p class="lead">Pedidos que todavía no generan deuda</p>
      </a>
      <a class="card envio-pick recepcion" href="#/compras/historial">
        <strong>Historial</strong>
        <p class="lead">Compras, pagos, NC y ND en una sola lista limpia</p>
      </a>
      <a class="card envio-pick" href="#/compras/cuenta">
        <strong>Cuentas corrientes</strong>
        <p class="lead">Deuda por proveedor y órdenes de pago</p>
      </a>
      <a class="card envio-pick" href="#/compras/estadisticas">
        <strong>Estadística</strong>
        <p class="lead">Totales y búsqueda de comprobantes</p>
      </a>
    </div>`;
}

function medioPagoLabel(m) {
  if (m === "transferencia") return "Transferencia";
  if (m === "cheque") return "Cheque endosado";
  if (m === "echeq") return "ECHEQ endosado";
  return "Efectivo";
}

function membreteLineas(cfg) {
  return [
    cfg.cuit ? "CUIT " + cfg.cuit : "",
    cfg.condicion_iva || "",
    [cfg.direccion, cfg.localidad].filter(Boolean).join(" · "),
    [cfg.telefono, cfg.email].filter(Boolean).join(" · "),
  ].filter(Boolean);
}

/** Código corto para mostrar en factura y armar el nombre de archivo. */
function codigoClienteArchivo(cliente) {
  const nom = String(cliente?.nombre || "").trim();
  if (/consumidor\s*final/i.test(nom)) return "CF";
  const raw = String(cliente?.codigo || "").trim();
  if (!raw || /^(cf|c\.f\.|9000)$/i.test(raw)) return "CF";
  return raw;
}

/** Nombre: CODIGO_PUNTOVENTA_NUMERO (sin espacios raros). */
function nombreArchivoComprobante({ codigo, puntoVenta, numero, fallback }) {
  const cod = String(codigo || "CF").trim() || "CF";
  const nroTxt = String(numero || fallback || "").trim();
  let pto = String(puntoVenta || "").replace(/\D/g, "");
  let nro = nroTxt;
  if (nroTxt.includes("-")) {
    const parts = nroTxt.split("-");
    if (!pto) pto = String(parts[0] || "").replace(/\D/g, "");
    nro = String(parts[parts.length - 1] || "").replace(/\D/g, "") || nroTxt;
  }
  if (!pto) pto = "0000";
  pto = pto.padStart(Math.max(4, pto.length), "0");
  const safe = (s) => String(s).replace(/[^\w.\-]+/g, "_");
  return `${safe(cod)}_${safe(pto)}_${safe(nro)}`;
}

function codAfipTipo(tipo) {
  return ({
    factura_a: "01", factura_b: "06", factura_c: "11", factura_x: "99",
    nota_debito_a: "02", nota_debito_b: "07", nota_debito_c: "12",
    nota_credito_a: "03", nota_credito_b: "08", nota_credito_c: "13",
    recibo: "15", remito_interno: "91", presupuesto: "", orden_pago: "99",
  })[tipo] || "00";
}

function letraDocTipo(tipo) {
  return ({
    factura_a: "A", factura_b: "B", factura_c: "C", factura_x: "X",
    nota_debito_a: "A", nota_debito_b: "B", nota_debito_c: "C",
    nota_credito_a: "A", nota_credito_b: "B", nota_credito_c: "C",
    recibo: "I", remito_interno: "R", presupuesto: "P", orden_pago: "OP", orden_servicio: "OS",
  })[tipo] || "X";
}

function ivaClienteLabel(t) {
  const k = String(t || "").toLowerCase();
  if (k === "ri" || k === "a") return "Responsable Inscripto";
  if (k === "exento") return "Exento";
  if (k === "c" || k.includes("mono")) return "Monotributo";
  if (k === "b" || k === "x" || k === "cf" || !k) return "Consumidor Final";
  return "Consumidor Final";
}

function fmtCuit(v) {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length !== 11) return String(v || "");
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
}

function fmtNroCbte(txt) {
  const m = String(txt || "").match(/^(\d+)-(\d+)$/);
  if (!m) return String(txt || "");
  return `${m[1].slice(-4).padStart(4, "0")}-${m[2].padStart(8, "0")}`;
}

function docImporte(n) {
  return (Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function unidadALetras(n) {
  const u = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"];
  const d = ["", "diez", "veinte", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
  const e = ["", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve"];
  const c = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];
  n = Math.floor(n);
  if (n === 0) return "cero";
  if (n === 100) return "cien";
  if (n < 10) return u[n];
  if (n < 20) return n === 10 ? "diez" : e[n - 10];
  if (n < 30) return n === 20 ? "veinte" : "veinti" + (n === 21 ? "uno" : u[n - 20]);
  if (n < 100) return d[Math.floor(n / 10)] + (n % 10 ? " y " + u[n % 10] : "");
  if (n < 1000) return (c[Math.floor(n / 100)] + (n % 100 ? " " + unidadALetras(n % 100) : "")).trim();
  if (n < 1000000) {
    const m = Math.floor(n / 1000);
    const r = n % 1000;
    const mil = m === 1 ? "mil" : unidadALetras(m).replace(/\buno$/, "un") + " mil";
    return (mil + (r ? " " + unidadALetras(r) : "")).trim();
  }
  const mill = Math.floor(n / 1000000);
  const r = n % 1000000;
  const t = mill === 1 ? "un millón" : unidadALetras(mill).replace(/\buno$/, "un") + " millones";
  return (t + (r ? " " + unidadALetras(r) : "")).trim();
}

function numeroALetras(n) {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  const ent = Math.floor(v);
  const cts = Math.round((v - ent) * 100);
  const txt = unidadALetras(ent).toUpperCase().replace("VEINTIUNO", "VEINTIÚN");
  return `${txt} CON ${String(cts).padStart(2, "0")}/100 CENTAVOS`;
}

function urlQrAfip(opts) {
  const cuit = Number(String(opts.cuit || "").replace(/\D/g, "") || 0);
  const doc = Number(String(opts.docRec || "").replace(/\D/g, "") || 0);
  const payload = {
    ver: 1,
    fecha: String(opts.fecha || "").slice(0, 10),
    cuit,
    ptoVta: Number(opts.ptoVta || 0),
    tipoCmp: Number(opts.tipoCmp || 0),
    nroCmp: Number(opts.nroCmp || 0),
    importe: Number(opts.importe || 0),
    moneda: "PES",
    ctz: 1,
    tipoDocRec: doc ? 80 : 99,
    nroDocRec: doc || 0,
    tipoCodAut: "E",
    codAut: Number(String(opts.cae || "").replace(/\D/g, "") || 0),
  };
  return "https://www.afip.gob.ar/fe/qr/?p=" + btoa(JSON.stringify(payload));
}

function htmlQrCae(url) {
  if (!url) return "";
  try {
    if (typeof qrcode === "function") {
      const qr = qrcode(0, "M");
      qr.addData(url);
      qr.make();
      return `<div class="gn-qr">${qr.createSvgTag(2, 1)}</div>`;
    }
  } catch { /* fallback */ }
  return `<div class="gn-qr"><img alt="QR CAE" src="https://api.qrserver.com/v1/create-qr-code/?size=120x120&margin=0&data=${encodeURIComponent(url)}"></div>`;
}

function codigoDeItem(it) {
  const propio = String(it.codigo || "").trim();
  if (propio) return propio;
  const k = String(it.precio_caja_clave || it.precio_clave || "").trim();
  if (k) {
    const precios = state.caja?.precios || state.facturar?.precios || [];
    const p = precios.find((x) => x.clave === k);
    if (p?.codigo) return String(p.codigo).trim();
  }
  if (it.gas && it.tipo) {
    const pref = it.tipo === "regulador" ? "reg:" : "gas:";
    const precios = state.caja?.precios || state.facturar?.precios || [];
    const p = precios.find((x) => x.clave === pref + it.gas);
    if (p?.codigo) return String(p.codigo).trim();
  }
  const part = k.includes(":") ? k.split(":")[1] : (it.gas || k);
  return String(part || "").replace(/_/g, " ").toUpperCase();
}

function htmlCajasPieGn(medio) {
  const m = String(medio || "").toLowerCase();
  const ef = m === "efectivo";
  const ch = m === "cheque" || m === "echeq";
  const tr = m === "transferencia" || m === "tarjeta";
  return `
    <div class="gn-pie-boxes">
      <div class="gn-mini"><div class="tit">Devolución de cilindros</div></div>
      <div class="gn-mini">
        <div class="tit">Forma de pago</div>
        <div class="gn-pago-line">
          <span class="gn-chk ${ef ? "on" : ""}"><i></i> Efvo.</span>
          <span class="gn-chk ${ch ? "on" : ""}"><i></i> Ch. Banco</span>
        </div>
        <div>Nro. ${tr ? "Transf. / tarjeta" : ""}</div>
      </div>
      <div class="gn-mini">
        <div class="gn-firmas-mini"><span>Firma</span><span>Aclaración</span></div>
      </div>
    </div>`;
}

function labelDocTipo(tipo) {
  return ({
    factura_a: "FACTURA A",
    factura_b: "FACTURA B",
    factura_c: "FACTURA C",
    factura_x: "FACTURA X",
    nota_credito_a: "NOTA DE CRÉDITO A",
    nota_credito_b: "NOTA DE CRÉDITO B",
    nota_credito_c: "NOTA DE CRÉDITO C",
    nota_debito_a: "NOTA DE DÉBITO A",
    nota_debito_b: "NOTA DE DÉBITO B",
    nota_debito_c: "NOTA DE DÉBITO C",
    recibo: "RECIBO",
    remito_interno: "REMITO",
    presupuesto: "PRESUPUESTO",
    orden_pago: "ORDEN DE PAGO",
    orden_servicio: "ORDEN DE SERVICIO",
  })[tipo] || "COMPROBANTE";
}

function discriminaIvaEnComprobante(tipo) {
  return /_a$/.test(String(tipo || ""));
}

function esComprobanteMedicinal(opts) {
  const rubro = String(opts?.cliente?.rubro || opts?.rubro || "").trim().toLowerCase();
  return rubro === "medicinal";
}

function temaComprobanteGn(opts) {
  if (esComprobanteMedicinal(opts)) return { clase: "gn-doc gn-doc--medicinal", sufijo: "-medicinal" };
  const letra = String(opts?.letra || letraDocTipo(opts?.tipo || "")).trim().toUpperCase();
  if (letra === "B") return { clase: "gn-doc gn-doc--violeta", sufijo: "-violeta" };
  return { clase: "gn-doc", sufijo: "" };
}

function htmlDocGn(opts) {
  const cfg = opts.cfg || {};
  const tipo = opts.tipo || "factura_x";
  const letra = opts.letra || letraDocTipo(tipo);
  const cod = opts.cod || (tipo === "recibo" ? "" : codAfipTipo(tipo));
  const cliente = opts.cliente || {};
  const tema = temaComprobanteGn({ ...opts, letra: opts.letra || letraDocTipo(tipo) });
  const items = opts.items || [];
  const modo = opts.modo || (tipo === "recibo" ? "recibo" : tipo === "orden_pago" ? "op" : "factura");
  const cuitEmp = fmtCuit("30586832596");
  const iibb = "021-080347-7";
  const inicio = "20/04/1980";
  const tel = String(cfg.telefono || cfg.whatsapp || "3415989500").trim() || "3415989500";
  const dir = String(cfg.direccion || "Dr. Riva 1215").trim() || "Dr. Riva 1215";
  const loc = String(cfg.localidad || "Rosario").trim() || "Rosario";
  const mail = String(cfg.email || "gasonor1@gmail.com").trim() || "gasonor1@gmail.com";
  const web = String(cfg.web || "gasonorsrl.com").trim().replace(/^https?:\/\//i, "") || "gasonorsrl.com";
  const nro = fmtNroCbte(opts.numero);
  const locCli = [cliente.cp, cliente.localidad, cliente.provincia].filter(Boolean).join(" - ");
  const codigoCliArchivo = codigoClienteArchivo(cliente);
  const nomCli = (() => {
    const nom = cliente.nombre || (codigoCliArchivo === "CF" ? "CONSUMIDOR FINAL" : "");
    if (!nom) return "Consumidor final";
    return `${nom} (${codigoCliArchivo})`;
  })();
  const ivaCli = ivaClienteLabel(cliente.factura_tipo);
  const medio = opts.medio || "";
  const total = Number(opts.total || 0);
  const neto = opts.neto != null ? Number(opts.neto) : null;
  const iva = opts.iva != null ? Number(opts.iva) : null;
  const alic = opts.ivaAlic != null ? Number(opts.ivaAlic) : 21;
  const ivaDetalle = (() => {
    try {
      const arr = typeof opts.ivaDetalle === "string" ? JSON.parse(opts.ivaDetalle) : opts.ivaDetalle;
      return Array.isArray(arr) ? arr.filter((g) => Number.isFinite(Number(g.alicuota))) : [];
    } catch { return []; }
  })();
  const titulo = String(opts.titulo || labelDocTipo(tipo))
    .replace(/^FACTURA [ABCX]$/i, "FACTURA")
    .replace(/^REMITO.*/i, "REMITO")
    .replace(/^PRESUPUESTO.*/i, "PRESUPUESTO")
    .replace(/^RECIBO.*/i, "RECIBO");
  const copia = opts.copia || (tipo === "presupuesto" ? "PRESUPUESTO" : "ORIGINAL");
  let qrHtml = "";
  if (opts.cae && modo === "factura") {
    const pto = Number(String(opts.puntoVenta || nro.split("-")[0] || "").replace(/\D/g, "") || 0);
    const nroN = Number(String(opts.nroCmp || nro.split("-")[1] || "").replace(/\D/g, "") || 0);
    qrHtml = htmlQrCae(urlQrAfip({
      fecha: opts.fechaIso || "",
      cuit: cfg.cuit || cfg.afip_cuit,
      ptoVta: pto,
      tipoCmp: Number(opts.tipoAfip || codAfipTipo(tipo)),
      nroCmp: nroN,
      importe: total,
      docRec: cliente.cuit,
      cae: opts.cae,
    }));
  }
  const filasFactura = items.map((it) => `
    <tr>
      <td class="cen">${Number(it.cantidad || 0).toFixed(2)}</td>
      <td>${esc(codigoDeItem(it))}</td>
      <td>${esc(it.descripcion || "")}</td>
      <td class="der">${docImporte(it.precio_unitario)}</td>
      <td class="der">${docImporte(it.subtotal != null ? it.subtotal : it.total)}</td>
    </tr>`).join("");
  const rec = opts.recibo || {};
  const cuerpoRecibo = `
    <div class="gn-sec">Detalle del comprobante <span></span></div>
    <div class="gn-imp-line"><span></span><span>${docImporte(total)}</span></div>
    <div class="gn-sec">Detalle de imputaciones <span></span></div>
    ${(rec.imputaciones || []).map((a) => `
      <div class="gn-imp-line">
        <span>${esc(a.tipo_label || a.tipo || "FACTURA")} ${esc(fmtNroCbte(a.numero_txt))} ${esc(fmtFecha(a.fecha))} PESO</span>
        <span>${docImporte(a.monto)}</span>
      </div>`).join("") || `<div class="gn-imp-line"><span>—</span><span></span></div>`}
    <div class="gn-sec">Detalle del ${esc((rec.medioLabel || etiquetaMedio(medio) || "efectivo").toLowerCase())} <span></span></div>
    <div class="gn-imp-line">
      <span>PESO ${docImporte(total)} COTIZ.: 1.000</span>
      <span>${docImporte(total)}</span>
    </div>
    ${rec.obs ? `<p class="gn-son">${esc(rec.obs)}</p>` : ""}`;
  const cuerpoOp = `
    <div class="gn-sec">Detalle del pago <span></span></div>
    <div class="gn-imp-line"><span>${esc(opts.obs || "Orden de pago")}</span><span>${docImporte(total)}</span></div>
    <div class="gn-sec">Medio <span></span></div>
    <div class="gn-imp-line"><span>PESO ${esc(etiquetaMedio(medio) || "Efectivo")} COTIZ.: 1.000</span><span>${docImporte(total)}</span></div>`;
  const claseDoc = tema.clase;
  const sufijoMarca = tema.sufijo;
  const notaPie = tipo === "orden_servicio"
    ? (opts.obs || "Orden de servicio · Prueba hidráulica, cambio de gas y robinete.")
    : tipo === "presupuesto"
      ? "Documento no fiscal. Este presupuesto no implica compromiso de compra ni genera deuda."
      : "Los cilindros en comodato se entregan por 30 días corridos. Pasado dicho término se factura un nuevo cargo por cada 30 días.";
  return `
    <article class="${claseDoc}" id="${esc(opts.artId || "art-comp-print")}">
      <div class="gn-marca"><img src="/interno/img/membrete-marca${sufijoMarca}.png" alt=""></div>
      <div class="gn-front">
        <div class="gn-top">
          <div class="gn-box gn-emisor">
            <img src="/interno/img/membrete-logo${sufijoMarca}.png" alt="GASO'NOR S.R.L." onerror="this.style.display='none';var t=this.nextElementSibling;if(t)t.hidden=false;">
            <div class="gn-logo-txt" hidden>GASO'NOR S.R.L.</div>
            <div class="gn-serv">Adecuaciones · Reparaciones · Cilindros nuevos y usados<br>Insumos para soldaduras · Venta y service de reductores de presión</div>
            <div class="gn-contacto">Tel. / WhatsApp: ${esc(tel)} · Adm. y Planta: ${esc(dir)} - ${esc(loc)}<br>E-mail: ${esc(mail)} · ${esc(web)}</div>
            <div class="gn-iva-emp">I.V.A. RESPONSABLE INSCRIPTO</div>
          </div>
          <div class="gn-box gn-letra-box">
            <div class="gn-letra">${esc(letra)}</div>
            ${cod && /^\d{1,2}$/.test(String(cod)) && Number(cod) > 0 && Number(cod) < 90 && modo !== "recibo" ? `<div class="gn-cod">${esc(String(cod).padStart(2, "0"))}</div>` : ""}
          </div>
          <div class="gn-box gn-docdatos">
            <div class="gn-tipo">${esc(titulo)}</div>
            <div class="gn-nro">Nro. ${esc(nro)}</div>
            <div>Fecha: ${esc(opts.fechaTxt || "")}</div>
            <div>C.U.I.T: ${esc(cuitEmp)}${modo === "recibo" ? "" : ` · ${esc(copia)}`}</div>
            <div>Ing. Brutos: ${esc(iibb)}</div>
            <div>Fecha Inicio de Actividades: ${esc(inicio)}</div>
          </div>
        </div>
        <div class="gn-box gn-cli">
          <div class="gn-cli-grid">
            <div>
              <div>Nombre &nbsp;: ${esc(nomCli)}</div>
              <div>Dirección: ${esc(cliente.direccion || "—")}</div>
              <div>Localidad: ${esc(locCli || cliente.localidad || "—")}</div>
              ${cliente.telefono ? `<div>Teléfono : ${esc(cliente.telefono)}</div>` : ""}
              <div>I.V.A. &nbsp;: ${esc(ivaCli)}${modo !== "recibo" && String(cliente.cuit || "").replace(/\D/g, "").length >= 8 && !/^1+$/.test(String(cliente.cuit).replace(/\D/g, "")) ? ` - CUIT: ${esc(fmtCuit(cliente.cuit))}` : ""}</div>
              ${modo !== "recibo" && opts.condicion ? `<div>Condición: ${esc(opts.condicion)}</div>` : ""}
            </div>
            <div>
              ${opts.vendedor ? `<div>Vendedor : ${esc(opts.vendedor)}</div>` : ""}
              ${modo === "recibo" && cliente.cuit ? `<div>CUIT: ${esc(fmtCuit(cliente.cuit))}</div>` : ""}
            </div>
          </div>
        </div>
        <div class="gn-items-wrap">
          ${modo === "recibo" ? cuerpoRecibo : modo === "op" ? cuerpoOp : `
            <table class="gn-items">
              <thead><tr>
                <th style="width:8%">CANT.</th>
                <th style="width:12%">CODIGO</th>
                <th>DESCRIPCION</th>
                <th class="der" style="width:16%">PREC. UNITARIO</th>
                <th class="der" style="width:16%">PREC. TOTAL $</th>
              </tr></thead>
              <tbody>${filasFactura}</tbody>
            </table>`}
          <div class="gn-nota-com">${esc(notaPie)}</div>
          ${htmlCajasPieGn(medio)}
        </div>
        ${modo === "recibo" ? `
          <div class="gn-mov">
            <span>Cantidad de días promedio de pago con Total del Movimiento: 0.00</span>
            <span><b>$ ${docImporte(total)}</b></span>
          </div>
          <div class="gn-son">Son: ${esc(numeroALetras(total).toLowerCase())}</div>
          <div class="gn-foot">
            <div class="gn-legal">La recepción de este pago no implica renuncia a reclamar y/o debitar los intereses correspondientes al pago fuera de los términos convenidos.<br>(Art. 624 del Código Civil)</div>
            <div class="gn-recibi">Recibí conforme:<br><b>GASONOR SRL</b><br><br>Aclaración:<br>Judith Lefelman<br>Socio Gerente</div>
          </div>` : `
          <div class="gn-foot">
            <div>
              ${opts.cae ? `<div class="gn-cae-row">${qrHtml}<div class="gn-cae">Nro. de CAE: ${esc(opts.cae)}${opts.caeVto ? ` - Fecha de Vto.: ${esc(fmtFecha(opts.caeVto))}` : ""}</div></div>` : (modo === "op" ? `<div class="gn-cae">Orden de pago interna</div>` : `<div class="gn-cae"></div>`)}
              <div class="gn-son">Son: ${esc(numeroALetras(total))}</div>
            </div>
            <div class="gn-totales">
              ${discriminaIvaEnComprobante(tipo) && ivaDetalle.length > 1
                ? ivaDetalle.map((g) => `<div>Neto %${Number(g.alicuota).toFixed(1)}: &nbsp; ${docImporte(g.neto)}</div>
              <div>I.V.A.%${Number(g.alicuota).toFixed(1)}: &nbsp; ${docImporte(g.iva)}</div>`).join("")
                : `${discriminaIvaEnComprobante(tipo) && neto != null ? `<div>Neto %${alic.toFixed(1)}: &nbsp; ${docImporte(neto)}</div>` : ""}
              ${discriminaIvaEnComprobante(tipo) && iva != null ? `<div>I.V.A.%${alic.toFixed(1)}: &nbsp; ${docImporte(iva)}</div>` : ""}`}
              <div class="tot">Total &nbsp; : &nbsp; ${docImporte(total)}</div>
            </div>
          </div>`}
      </div>
    </article>`;
}

function htmlPlantillaComprobante(opts) {
  return htmlDocGn({
    ...opts,
    modo: opts.tipo === "orden_pago" ? "op" : opts.tipo === "recibo" ? "recibo" : "factura",
    medio: opts.medio || "",
  });
}

/** Imprime el comprobante respetando @page (márgenes A4) sin recortar el preview. */
function imprimirDocumentoGn() {
  prepararImpresionGn();
  window.print();
}

/** Achica el contenido de un comprobante largo para que entre en una sola hoja. */
function ajustarDocGn(doc) {
  const front = doc.querySelector(".gn-front");
  if (!front) return;
  front.removeAttribute("style");
  const cs = getComputedStyle(doc);
  const disponible = doc.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 4;
  const ancho = doc.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  front.style.flex = "0 0 auto";
  let alto = front.offsetHeight;
  if (alto <= disponible) {
    front.removeAttribute("style");
    return;
  }
  let z = disponible / alto;
  for (let i = 0; i < 4; i++) {
    front.style.width = `${ancho / z}px`;
    alto = front.offsetHeight;
    z = Math.min(1, disponible / alto);
  }
  front.style.width = `${ancho / z}px`;
  alto = front.offsetHeight;
  z = Math.min(z, disponible / alto);
  front.style.height = `${disponible / z}px`;
  front.style.transformOrigin = "top left";
  front.style.transform = `scale(${z})`;
}

function ajustarDocsGn() {
  document.querySelectorAll(".gn-doc").forEach(ajustarDocGn);
}

function prepararImpresionGn() {
  if (!document.querySelector("#app .gn-doc")) return;
  ajustarDocsGn();
  if (!document.getElementById("gn-page-style")) {
    const st = document.createElement("style");
    st.id = "gn-page-style";
    st.textContent = "@page { size: A4 portrait; margin: 0; }";
    document.head.appendChild(st);
  }
}

new MutationObserver(() => {
  const docs = document.querySelectorAll("#app .gn-doc");
  if (!docs.length) {
    document.getElementById("gn-page-style")?.remove();
    return;
  }
  prepararImpresionGn();
  docs.forEach((d) => d.querySelectorAll("img").forEach((img) => {
    if (!img.complete) img.addEventListener("load", () => ajustarDocGn(d), { once: true });
  }));
}).observe(document.getElementById("app"), { childList: true });
window.addEventListener("beforeprint", prepararImpresionGn);

let _pdfLibsReady = null;
function ensurePdfLibs() {
  if (window.html2canvas && window.jspdf?.jsPDF) return Promise.resolve();
  if (_pdfLibsReady) return _pdfLibsReady;
  const load = (src) => new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      const wait = () => (window.html2canvas && window.jspdf?.jsPDF) ? resolve() : setTimeout(wait, 40);
      wait();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("No se pudo cargar " + src));
    document.head.appendChild(s);
  });
  _pdfLibsReady = (async () => {
    await load("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js");
    await load("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    if (!window.html2canvas || !window.jspdf?.jsPDF) throw new Error("Faltan librerías PDF");
  })().catch((err) => {
    _pdfLibsReady = null;
    throw err;
  });
  return _pdfLibsReady;
}

async function descargarArticuloPrint(selector, nombreArchivo) {
  const art = document.querySelector(selector);
  if (!art) return toast("No hay comprobante para descargar", true);
  const nombre = (nombreArchivo || "comprobante").replace(/[^\w.\-]+/g, "_");
  try {
    mostrarCarga("Generando PDF", "Armando el archivo…", 20);
    await ensurePdfLibs();
    mostrarCarga("Generando PDF", "Renderizando la factura…", 55);
    if (art.classList.contains("gn-doc")) ajustarDocGn(art);
    const canvas = await window.html2canvas(art, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: "#ffffff",
      logging: false,
      scrollX: 0,
      scrollY: 0,
    });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = art.classList.contains("gn-doc") ? 0 : 4;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    const imgW = canvas.width;
    const imgH = canvas.height;
    const ratio = Math.min(maxW / imgW, maxH / imgH);
    const drawW = imgW * ratio;
    const drawH = imgH * ratio;
    const x = (pageW - drawW) / 2;
    const y = margin;
    const img = canvas.toDataURL("image/jpeg", 0.95);
    pdf.addImage(img, "JPEG", x, y, drawW, drawH, undefined, "FAST");
    pdf.save(nombre + ".pdf");
    ocultarCarga();
    toast("PDF descargado");
  } catch (err) {
    ocultarCarga();
    toast(err.message || "No se pudo generar el PDF", true);
  }
}

function labelTipoCompra(t) {
  return ({
    factura: "Factura",
    remito: "Remito",
    ticket: "Ticket",
    comprobante: "Comprobante",
    orden_compra: "Orden de compra",
    nota_credito: "Nota de crédito",
    nota_debito: "Nota de débito",
  })[t] || t || "—";
}

function esComprobanteBaseCompra(t) {
  const k = String(t || "factura");
  return ["factura", "remito", "ticket", "comprobante", "otro"].includes(k) || !t;
}

function abrirNotaSobreCompra(c, tipo) {
  const esNc = tipo === "nota_credito";
  abrirModal(`
    <h2 style="margin-top:0">${esNc ? "Nota de crédito" : "Nota de débito"}</h2>
    <p class="lead">Sobre ${esc(labelTipoCompra(c.tipo_comprobante))} ${esc(c.numero || "")} · ${esc(c.proveedor_nombre || "")}</p>
    <form id="form-nota-compra" class="grid form">
      <input type="hidden" name="proveedor_id" value="${c.proveedor_id}">
      <input type="hidden" name="tipo_comprobante" value="${tipo}">
      <input type="hidden" name="compra_origen_id" value="${c.id}">
      <input type="hidden" name="condicion_pago" value="cuenta">
      <div class="field"><label>Nº de nota</label><input name="numero" required placeholder="0001-00000001" autocomplete="off"></div>
      <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
      <div class="field"><label>Importe</label><input name="importe" inputmode="decimal" required placeholder="0,00" autocomplete="off"></div>
      <div class="field full"><label>Nota</label><input name="observaciones" placeholder="Motivo" autocomplete="off"></div>
      <div class="field full"><button class="btn copper" type="submit">${esNc ? "Guardar nota de crédito" : "Guardar nota de débito"}</button></div>
    </form>`);
  $("#form-nota-compra").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/compras", { method: "POST", body: fd });
      cerrarModal();
      toast(esNc ? "Nota de crédito guardada" : "Nota de débito guardada");
      route();
    } catch (err) { toast(err.message, true); }
  };
}

function bindNotasCompra(mapa) {
  const get = (id) => (mapa && mapa[String(id)]) || null;
  $$("[data-nc-id]").forEach((b) => {
    b.onclick = () => {
      const c = get(b.dataset.ncId);
      if (!c) return toast("No se pudo abrir la nota", true);
      abrirNotaSobreCompra(c, "nota_credito");
    };
  });
  $$("[data-nd-id]").forEach((b) => {
    b.onclick = () => {
      const c = get(b.dataset.ndId);
      if (!c) return toast("No se pudo abrir la nota", true);
      abrirNotaSobreCompra(c, "nota_debito");
    };
  });
}

function mapaComprasNotas(lista) {
  const m = {};
  (lista || []).forEach((c) => { m[String(c.id)] = c; });
  return m;
}

function filaAccionesCompra(c) {
  const base = esComprobanteBaseCompra(c.tipo_comprobante);
  return `${c.tiene_archivo ? `<a class="btn ghost" href="/api/compras/${c.id}/archivo" target="_blank" rel="noopener">Archivo</a>` : ""}
    ${base ? `<button type="button" class="btn ghost" data-nc-id="${c.id}">NC</button>
      <button type="button" class="btn ghost" data-nd-id="${c.id}">ND</button>` : ""}
    ${c.proveedor_id ? `<a class="btn ghost" href="#/compras/cuenta/${c.proveedor_id}">Cuenta</a>` : ""}`;
}

function fmtCuitProv(c) {
  const d = String(c || "").replace(/\D/g, "");
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : "";
}

function htmlPickerProveedor() {
  return `
    <div class="field prov-picker"><label>Proveedor *</label>
      <input class="prov-picker-q" type="search" autocomplete="off" placeholder="Buscá por código, nombre o CUIT…" required>
      <input type="hidden" name="proveedor_id">
      <ul class="prov-picker-lista" hidden></ul>
      <small class="hint prov-picker-info"></small>
    </div>`;
}

function bindPickerProveedor(form, provs) {
  const box = form.querySelector(".prov-picker");
  if (!box) return;
  const q = box.querySelector(".prov-picker-q");
  const hid = box.querySelector("input[name=proveedor_id]");
  const ul = box.querySelector(".prov-picker-lista");
  const info = box.querySelector(".prov-picker-info");
  const elegir = (p) => {
    hid.value = p.id;
    q.value = p.nombre;
    ul.hidden = true;
    info.textContent = [fmtCuitProv(p.cuit) ? "CUIT " + fmtCuitProv(p.cuit) : "Sin CUIT cargado", p.condicion_iva ? etiquetaCondicionIva(p.condicion_iva) : ""]
      .filter(Boolean).join(" · ");
  };
  const pintar = () => {
    const t = sinAcentos(q.value.trim());
    const dig = q.value.replace(/\D/g, "");
    hid.value = "";
    info.textContent = "";
    if (!t) { ul.hidden = true; return; }
    const hits = provs.filter((p) => sinAcentos(`${p.codigo || ""} ${p.nombre}`).includes(t)
      || (dig.length >= 3 && String(p.cuit || "").replace(/\D/g, "").includes(dig))).slice(0, 12);
    ul.innerHTML = hits.map((p, i) => `<li data-i="${i}"><b>${esc(p.nombre)}</b><small>${esc(p.codigo || "s/c")} · ${esc(fmtCuitProv(p.cuit) || "sin CUIT")}</small></li>`).join("")
      || `<li class="empty">Sin coincidencias</li>`;
    ul.hidden = false;
    ul.querySelectorAll("li[data-i]").forEach((li) => {
      li.onmousedown = (ev) => { ev.preventDefault(); elegir(hits[Number(li.dataset.i)]); };
    });
  };
  q.oninput = pintar;
  q.onkeydown = (ev) => {
    if (ev.key === "Enter" && !ul.hidden) {
      const first = ul.querySelector("li[data-i]");
      if (first) { ev.preventDefault(); first.dispatchEvent(new MouseEvent("mousedown")); }
    }
  };
  q.onblur = () => setTimeout(() => { ul.hidden = true; }, 120);
  form.addEventListener("submit", (ev) => {
    if (!hid.value) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      toast("Elegí el proveedor de la lista", true);
      q.focus();
    }
  }, true);
}

function letraSugeridaCompra(p) {
  const c = String(p?.condicion_iva || "");
  if (c === "responsable_inscripto") return "A";
  if (c === "monotributo" || c === "exento") return "C";
  return "B";
}

function lineaCompraCalc(it, letra) {
  const alic = letra === "C" ? 0 : Number(it.iva_alicuota || 0);
  const bruto = Math.round(Number(it.cantidad || 0) * Number(it.precio_unitario || 0) * 100) / 100;
  if (letra === "B") {
    const neto = Math.round((bruto / (1 + alic / 100)) * 100) / 100;
    return { alic, neto, iva: Math.round((bruto - neto) * 100) / 100, total: bruto };
  }
  const iva = Math.round(bruto * alic) / 100;
  return { alic, neto: bruto, iva, total: Math.round((bruto + iva) * 100) / 100 };
}

function totalesCompra(items, letra) {
  const grupos = {};
  let neto = 0, iva = 0, total = 0;
  for (const it of items) {
    const c = lineaCompraCalc(it, letra);
    const g = grupos[c.alic] || (grupos[c.alic] = { alicuota: c.alic, neto: 0, iva: 0 });
    g.neto += c.neto; g.iva += c.iva;
    neto += c.neto; iva += c.iva; total += c.total;
  }
  return { grupos: Object.values(grupos).sort((a, b) => b.alicuota - a.alicuota), neto, iva, total };
}

function numeroCompra(pv, nro) {
  const a = String(pv || "").replace(/\D/g, "");
  const b = String(nro || "").replace(/\D/g, "");
  if (!b) return "";
  return `${(a || "0").padStart(4, "0").slice(-5)}-${b.padStart(8, "0").slice(-8)}`;
}

async function verDetalleCompra(id) {
  try {
    const { compra: c, items, tubos } = await api("/api/compras/" + id);
    const llenos = tubos.filter((t) => t.tipo === "lleno").map((t) => t.numero);
    const vacios = tubos.filter((t) => t.tipo === "vacio").map((t) => t.numero);
    abrirModal(`
      <h2 style="margin-top:0">${esc(labelTipoCompra(c.tipo_comprobante))} ${esc(c.letra || "")} ${esc(c.numero || "")}</h2>
      <p class="lead">${esc(c.proveedor_codigo ? c.proveedor_codigo + " · " : "")}<b>${esc(c.proveedor_nombre || "")}</b> · comprobante ${fmtFecha(c.fecha)}${c.fecha_registro ? ` · registrado ${fmtFecha(c.fecha_registro)}` : ""} · ${esc(labelCondicionCompra(c.condicion_pago))}</p>
      ${items.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Código</th><th>Descripción</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">IVA</th><th class="num">Total</th></tr></thead>
        <tbody>${items.map((i) => `<tr><td class="mono">${esc(i.codigo || "—")}</td><td>${esc(i.descripcion)}</td>
          <td class="mono num">${Number(i.cantidad)}</td><td class="mono num">${money(i.precio_unitario)}</td>
          <td class="mono num">${fmtAlic(i.iva_alicuota)}</td><td class="mono num">${money(i.total)}</td></tr>`).join("")}</tbody>
      </table></div>` : `<p class="empty">Cargada sin detalle.</p>`}
      <p class="cf-tot-linea">${c.neto != null ? `Neto ${money(c.neto)} · IVA ${money(c.iva)} · ` : ""}${Number(c.impuestos_internos) ? `Imp. internos ${money(c.impuestos_internos)} · ` : ""}<b>Total ${money(c.importe)}</b></p>
      ${llenos.length ? `<p><b>Llenos recibidos (${llenos.length}):</b> <span class="mono">${llenos.map(esc).join(" · ")}</span></p>` : ""}
      ${vacios.length ? `<p><b>Vacíos entregados (${vacios.length}):</b> <span class="mono">${vacios.map(esc).join(" · ")}</span></p>` : ""}
      ${c.observaciones ? `<p class="lead">${esc(c.observaciones)}</p>` : ""}`);
  } catch (err) { toast(err.message, true); }
}

async function vistaCompraFactura(params) {
  if (!puede("admin")) { location.hash = "#/inicio"; return; }
  setNav("compras-factura");
  const [lista, provsData, artsData] = await Promise.all([
    api("/api/compras"),
    api("/api/proveedores"),
    api("/api/articulos?uso=compra").catch(() => ({ articulos: [] })),
  ]);
  const provs = provsData.proveedores || [];
  let arts = artsData.articulos || [];
  const compras = (lista.compras || []).filter((c) => esComprobanteBaseCompra(c.tipo_comprobante)).slice(0, 40);
  const hoy = hoyInput();
  const cf = { prov: null, letra: "A", items: [], llenos: [], vacios: [] };

  app().innerHTML = `
    <h1>Factura proveedor</h1>
    ${tabsCompras("factura")}
    <p class="lead">Factura, ticket de nafta u otro comprobante del proveedor. Cargá la fecha del comprobante, la fecha en que se registra, el neto, el IVA y los impuestos internos. Si el proveedor es una <b>planta</b>, también cargás los tubos llenos que entrega y los vacíos que se lleva.</p>
    <form id="form-compra" autocomplete="off">
      <section class="card cf-sec">
        <h3><span class="cf-n">1</span> Proveedor</h3>
        <div class="cf-prov-bar">
          <div class="field cf-cod"><label>Código</label><input id="cf-cod" class="mono" placeholder="Código + Enter" autofocus></div>
          <div class="field prov-picker" style="flex:1"><label>o buscá por nombre / CUIT</label>
            <input id="cf-q" type="search" placeholder="Nombre, fantasía o CUIT…">
            <ul class="prov-picker-lista" id="cf-q-lista" hidden></ul>
          </div>
        </div>
        <div id="cf-prov-card"></div>
      </section>

      <section class="card cf-sec">
        <h3><span class="cf-n">2</span> Comprobante</h3>
        <div class="grid form">
          <div class="field"><label>Tipo</label>
            <select name="tipo_comprobante" id="cf-tipo">
              <option value="factura">Factura</option>
              <option value="nota_credito">Nota de crédito</option>
              <option value="nota_debito">Nota de débito</option>
              <option value="remito">Remito</option>
              <option value="ticket">Ticket</option>
            </select>
          </div>
          <div class="field"><label>Letra</label>
            <div class="seg cf-letra">${["A", "B", "C"].map((l) => `<button type="button" data-letra="${l}">${l}</button>`).join("")}</div>
          </div>
          <div class="field"><label>Punto de venta</label><input id="cf-pv" class="mono" inputmode="numeric" placeholder="0001" maxlength="5"></div>
          <div class="field"><label>Número *</label><input id="cf-nro" class="mono" inputmode="numeric" placeholder="00001234" maxlength="8"></div>
          <div class="field"><label>Fecha del comprobante *</label><input name="fecha" type="date" value="${hoy}" required></div>
          <div class="field"><label>Fecha de registro *</label><input name="fecha_registro" type="date" value="${hoy}" required></div>
          <div class="field"><label>Impuestos internos</label><input name="impuestos_internos" id="cf-internos" inputmode="decimal" placeholder="0,00"><small class="hint">Los de la nafta u otros que no son IVA. Se suman al total y van al libro de IVA.</small></div>
          <div class="field"><label>Condición de pago</label>
            <select name="condicion_pago" id="compra-cond">
              <option value="cuenta">Cuenta corriente</option>
              <option value="contado">Contado</option>
              <option value="transferencia">Transferencia</option>
            </select>
          </div>
          <div class="field" id="wrap-compra-vto"><label>Vencimiento</label><input name="fecha_vencimiento" type="date"></div>
        </div>
      </section>

      <section class="card cf-sec">
        <h3><span class="cf-n">3</span> Detalle</h3>
        <div class="cf-linea-in">
          <div class="field cf-c-cod"><label>Código art.</label><input id="cf-a-cod" class="mono" placeholder="Opcional" list="cf-arts"></div>
          <div class="field cf-c-desc"><label>Descripción *</label><input id="cf-a-desc" placeholder="Qué se compró"></div>
          <div class="field cf-c-num"><label>Cantidad</label><input id="cf-a-cant" inputmode="decimal" value="1"></div>
          <div class="field cf-c-num"><label id="cf-lbl-precio">Precio unit. neto</label><input id="cf-a-precio" inputmode="decimal" placeholder="0,00"></div>
          <div class="field cf-c-iva"><label>IVA</label>
            <select id="cf-a-iva">${["21", "10.5", "27", "5", "2.5", "0"].map((v) => `<option value="${v}">${fmtAlic(v)}</option>`).join("")}</select>
          </div>
          <button type="button" class="btn copper" id="cf-a-add">Agregar</button>
        </div>
        <datalist id="cf-arts"></datalist>
        <p class="hint" style="margin:6px 0 0">Los códigos salen de <a href="#/articulos?uso=compra">Artículos proveedor</a>. <a href="#" id="cf-art-nuevo">+ Crear uno ahora</a></p>
        <div id="cf-lineas"></div>
      </section>

      <section class="card cf-sec" id="cf-sec-tubos" hidden>
        <h3><span class="cf-n">4</span> Tubos (trazabilidad con la planta)</h3>
        <div class="cf-tubos">
          <div class="cf-tubos-col">
            <h4>🟢 Llenos que entrega la planta</h4>
            <div class="field"><label>Nº de tubo + Enter</label><input id="cf-t-lleno" class="mono" placeholder="Número o código"></div>
            <div class="cf-chips" id="cf-chips-lleno"></div>
            <div class="grid form" style="margin-top:8px">
              <div class="field"><label>Lote de carga</label><input name="lote" id="cf-lote" style="text-transform:uppercase"></div>
              <div class="field"><label>Vto. lote</label><input name="fecha_vto" type="date"></div>
            </div>
            <small class="hint">Pasan de «en planta» a «cargado».</small>
          </div>
          <div class="cf-tubos-col">
            <h4>⚪ Vacíos que se lleva la planta</h4>
            <div class="field"><label>Nº de tubo + Enter</label><input id="cf-t-vacio" class="mono" placeholder="Número o código"></div>
            <div class="cf-chips" id="cf-chips-vacio"></div>
            <small class="hint">Pasan a «en planta» con este proveedor.</small>
          </div>
        </div>
      </section>

      <section class="card cf-sec cf-cierre">
        <div class="cf-cierre-izq">
          <div class="field"><label>Archivo (foto o PDF, máx. 700 KB)</label><input id="compra-archivo" type="file" accept="image/*,application/pdf"></div>
          <div class="field"><label>Observaciones</label><input name="observaciones"></div>
        </div>
        <div class="cf-totales" id="cf-totales"></div>
      </section>
      <div class="toolbar">
        <button class="btn copper" type="submit" id="cf-guardar">Guardar comprobante</button>
        <a class="btn ghost" href="#/compras/historial">Ver historial</a>
      </div>
    </form>

    <div class="card table-wrap" style="margin-top:12px">
      <h3 style="margin-top:0">Últimos comprobantes</h3>
      <table>
        <thead><tr><th>Comprobante</th><th>Registro</th><th>Proveedor</th><th>Tipo / Nº</th><th>Condición</th><th>Vence</th><th class="num">Neto</th><th class="num">IVA</th><th class="num">Imp. int.</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>
          ${compras.length ? compras.map((c) => {
            const venc = c.condicion_pago === "cuenta" && c.fecha_vencimiento && String(c.fecha_vencimiento) < hoy;
            return `<tr class="${venc ? "fila-deuda-vencida" : ""}">
              <td class="mono">${fmtFecha(c.fecha)}</td>
              <td class="mono">${c.fecha_registro ? fmtFecha(c.fecha_registro) : "—"}</td>
              <td>${c.proveedor_codigo ? `<small class="mono">${esc(c.proveedor_codigo)}</small> ` : ""}${esc(c.proveedor_nombre || "—")}</td>
              <td class="mono">${esc(labelTipoCompra(c.tipo_comprobante))} ${esc(c.letra || "")} ${esc(c.numero || "—")}${Number(c.n_tubos) ? ` <span class="badge en_planta">${c.n_tubos} tubos</span>` : ""}</td>
              <td>${esc(labelCondicionCompra(c.condicion_pago))}</td>
              <td class="mono">${c.fecha_vencimiento ? fmtFecha(c.fecha_vencimiento) : "—"}</td>
              <td class="mono num">${c.neto != null ? money(c.neto) : "—"}</td>
              <td class="mono num">${c.iva != null ? money(c.iva) : "—"}</td>
              <td class="mono num">${Number(c.impuestos_internos) ? money(c.impuestos_internos) : "—"}</td>
              <td class="mono num">${c.importe != null && c.importe !== "" ? money(c.importe) : "—"}</td>
              <td class="toolbar">${Number(c.n_items) || Number(c.n_tubos) ? `<button type="button" class="btn ghost" data-ver-compra="${c.id}">Ver</button>` : ""}${filaAccionesCompra(c)}</td>
            </tr>`;
          }).join("") : `<tr><td colspan="11" class="empty">Todavía no hay comprobantes cargados.</td></tr>`}
        </tbody>
      </table>
    </div>`;

  const esPlanta = () => !!cf.prov && String(cf.prov.clase || "planta") !== "generico";

  const pintarProv = () => {
    const p = cf.prov;
    $("#cf-prov-card").innerHTML = p ? `
      <div class="cf-prov-card ${esPlanta() ? "planta" : ""}">
        <div><span class="mono cf-prov-cod">${esc(p.codigo || "s/c")}</span> <b>${esc(p.nombre)}</b>
          <span class="badge ${esPlanta() ? "en_planta" : "empresa"}">${esPlanta() ? "🏭 Planta de carga" : "🧾 Proveedor de compra"}</span></div>
        <small>${fmtCuitProv(p.cuit) ? "CUIT " + esc(fmtCuitProv(p.cuit)) : "⚠ Sin CUIT: no va a salir en el TXT de compras ARCA"} · ${esc(p.condicion_iva ? etiquetaCondicionIva(p.condicion_iva) : "IVA sin cargar")}</small>
        <button type="button" class="btn ghost" id="cf-prov-x">Cambiar</button>
      </div>` : `<p class="empty" style="margin:6px 0 0">Poné el código del proveedor y Enter, o buscalo por nombre.</p>`;
    $("#cf-sec-tubos").hidden = !esPlanta();
    if ($("#cf-prov-x")) $("#cf-prov-x").onclick = () => { cf.prov = null; pintarProv(); $("#cf-cod").value = ""; $("#cf-cod").focus(); };
  };

  const elegirProv = (p) => {
    cf.prov = p;
    cf.letra = letraSugeridaCompra(p);
    $("#cf-cod").value = p.codigo || "";
    $("#cf-q").value = "";
    $("#cf-q-lista").hidden = true;
    if (!esPlanta()) { cf.llenos = []; cf.vacios = []; pintarChips(); }
    pintarProv();
    pintarLetra();
    $("#cf-pv").focus();
  };

  const pintarLetra = () => {
    $$(".cf-letra [data-letra]").forEach((b) => b.classList.toggle("on", b.dataset.letra === cf.letra));
    $("#cf-lbl-precio").textContent = cf.letra === "A" ? "Precio unit. neto" : "Precio unit. final";
    $("#cf-a-iva").disabled = cf.letra === "C";
    pintarLineas();
  };

  const pintarLineas = () => {
    const box = $("#cf-lineas");
    box.innerHTML = cf.items.length ? `
      <div class="table-wrap"><table class="cf-tabla">
        <thead><tr><th>Código</th><th>Descripción</th><th class="num">Cant.</th><th class="num">Precio</th><th class="num">IVA</th><th class="num">Neto</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${cf.items.map((it, i) => {
          const c = lineaCompraCalc(it, cf.letra);
          return `<tr>
            <td class="mono">${esc(it.codigo || "—")}</td><td>${esc(it.descripcion)}</td>
            <td class="mono num">${it.cantidad}</td><td class="mono num">${money(it.precio_unitario)}</td>
            <td class="num"><span class="badge-iva">${fmtAlic(c.alic)}</span></td>
            <td class="mono num">${money(c.neto)}</td><td class="mono num"><b>${money(c.total)}</b></td>
            <td><button type="button" class="btn ghost" data-quitar="${i}" title="Quitar">✕</button></td>
          </tr>`;
        }).join("")}</tbody>
      </table></div>` : `<p class="empty" style="margin:8px 0 0">Sin líneas todavía.</p>`;
    box.querySelectorAll("[data-quitar]").forEach((b) => {
      b.onclick = () => { cf.items.splice(Number(b.dataset.quitar), 1); pintarLineas(); };
    });
    const t = totalesCompra(cf.items, cf.letra);
    const internosN = parseMonto($("#cf-internos")?.value);
    const internos = Number.isFinite(internosN) ? Math.abs(internosN) : 0;
    $("#cf-totales").innerHTML = `
      ${cf.letra === "C" ? `<div><span>Total sin IVA discriminado</span><b></b></div>` : t.grupos.map((g) => `
        <div><span>Neto ${fmtAlic(g.alicuota)}</span><b class="mono">${money(g.neto)}</b></div>
        <div><span>IVA ${fmtAlic(g.alicuota)}</span><b class="mono">${money(g.iva)}</b></div>`).join("")}
      ${internos ? `<div><span>Impuestos internos</span><b class="mono">${money(internos)}</b></div>` : ""}
      <div class="cf-total"><span>Total</span><b class="mono">${money(t.total + internos)}</b></div>`;
  };

  const pintarChips = () => {
    for (const modo of ["lleno", "vacio"]) {
      const lista = modo === "lleno" ? cf.llenos : cf.vacios;
      const box = $("#cf-chips-" + modo);
      box.innerHTML = lista.map((t, i) => `<span class="cf-chip ${t.problema ? "mal" : ""}" title="${esc(t.problema || t.detalle || "")}">
        <b class="mono">${esc(t.numero)}</b>${t.problema ? ` <small>${esc(t.problema)}</small>` : t.detalle ? ` <small>${esc(t.detalle)}</small>` : ""}
        <button type="button" data-chip-x="${modo}:${i}">✕</button></span>`).join("")
        + (lista.length ? `<span class="cf-chips-n">${lista.length} tubo(s)</span>` : "");
    }
    $$("[data-chip-x]").forEach((b) => {
      b.onclick = () => {
        const [modo, i] = b.dataset.chipX.split(":");
        (modo === "lleno" ? cf.llenos : cf.vacios).splice(Number(i), 1);
        pintarChips();
      };
    });
  };

  const agregarTubo = async (modo) => {
    const inp = $("#cf-t-" + modo);
    const n = inp.value.trim();
    if (!n) return;
    const lista = modo === "lleno" ? cf.llenos : cf.vacios;
    if (cf.llenos.concat(cf.vacios).some((t) => t.numero === n)) { toast("Ese tubo ya está cargado", true); inp.select(); return; }
    inp.value = "";
    try {
      const r = await api(`/api/compras/tubo?modo=${modo}&numero=${encodeURIComponent(n)}`);
      const t = r.tubo;
      lista.push({
        numero: t ? String(t.numero) : n,
        problema: r.problema || "",
        detalle: t ? [t.articulo_descripcion || t.articulo_codigo, t.proveedor_nombre && modo === "lleno" ? t.proveedor_nombre : ""].filter(Boolean).join(" · ") : "",
      });
      if (r.problema) toast(`Tubo ${n}: ${r.problema}`, true);
    } catch (err) { toast(err.message, true); }
    pintarChips();
    inp.focus();
  };

  const pintarArts = () => {
    $("#cf-arts").innerHTML = arts.map((a) => `<option value="${esc(a.codigo)}">${esc(a.descripcion)}</option>`).join("");
  };
  pintarArts();
  $("#cf-art-nuevo").onclick = (ev) => {
    ev.preventDefault();
    modalArticulo(null, "compra", async () => {
      arts = (await api("/api/articulos?uso=compra")).articulos || [];
      pintarArts();
      $("#cf-a-cod").focus();
    });
  };

  const buscarArt = (cod) => {
    const c = String(cod || "").trim().toUpperCase();
    return c ? arts.find((a) => String(a.codigo || "").toUpperCase() === c) : null;
  };

  const agregarLinea = () => {
    const descripcion = $("#cf-a-desc").value.trim();
    const cantidad = parseMonto($("#cf-a-cant").value) || 0;
    const precio = parseMonto($("#cf-a-precio").value) || 0;
    if (!descripcion) { toast("Poné la descripción", true); $("#cf-a-desc").focus(); return; }
    if (!cantidad) { toast("Poné la cantidad", true); $("#cf-a-cant").focus(); return; }
    const art = buscarArt($("#cf-a-cod").value);
    cf.items.push({
      articulo_id: art ? art.id : null,
      codigo: $("#cf-a-cod").value.trim().toUpperCase(),
      descripcion,
      cantidad,
      precio_unitario: precio || 0,
      iva_alicuota: Number($("#cf-a-iva").value),
    });
    $("#cf-a-cod").value = "";
    $("#cf-a-desc").value = "";
    $("#cf-a-cant").value = "1";
    $("#cf-a-precio").value = "";
    pintarLineas();
    $("#cf-a-cod").focus();
  };

  $("#cf-cod").onkeydown = (ev) => {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    const c = ev.target.value.trim().toUpperCase();
    if (!c) return;
    const sinCeros = (s) => (/^\d+$/.test(s) ? String(Number(s)) : s);
    const p = provs.find((x) => String(x.codigo || "").toUpperCase() === c)
      || provs.find((x) => sinCeros(String(x.codigo || "").toUpperCase()) === sinCeros(c));
    if (p) elegirProv(p);
    else { toast("No hay proveedor con ese código. Buscalo por nombre.", true); $("#cf-q").focus(); }
  };
  let hitsQ = [];
  $("#cf-q").oninput = () => {
    const t = sinAcentos($("#cf-q").value.trim());
    const dig = $("#cf-q").value.replace(/\D/g, "");
    const ul = $("#cf-q-lista");
    if (!t) { ul.hidden = true; return; }
    hitsQ = provs.filter((p) => sinAcentos(`${p.codigo || ""} ${p.nombre} ${p.fantasia || ""}`).includes(t)
      || (dig.length >= 3 && String(p.cuit || "").includes(dig))).slice(0, 12);
    ul.innerHTML = hitsQ.map((p, i) => `<li data-i="${i}"><b>${esc(p.nombre)}</b><small>${esc(p.codigo || "s/c")} · ${esc(fmtCuitProv(p.cuit) || "sin CUIT")}</small></li>`).join("")
      || `<li class="empty">Sin coincidencias</li>`;
    ul.hidden = false;
    ul.querySelectorAll("li[data-i]").forEach((li) => {
      li.onmousedown = (ev) => { ev.preventDefault(); elegirProv(hitsQ[Number(li.dataset.i)]); };
    });
  };
  $("#cf-q").onkeydown = (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); if (hitsQ[0] && !$("#cf-q-lista").hidden) elegirProv(hitsQ[0]); }
  };
  $("#cf-q").onblur = () => setTimeout(() => { $("#cf-q-lista").hidden = true; }, 120);

  $$(".cf-letra [data-letra]").forEach((b) => { b.onclick = () => { cf.letra = b.dataset.letra; pintarLetra(); }; });
  const pad = (el, n) => { el.onblur = () => { const d = el.value.replace(/\D/g, ""); if (d) el.value = d.padStart(n, "0"); }; };
  pad($("#cf-pv"), 4);
  pad($("#cf-nro"), 8);
  $("#cf-pv").onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); $("#cf-nro").focus(); } };
  $("#cf-nro").onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); $("#cf-a-cod").focus(); } };
  $("#cf-internos")?.addEventListener("input", pintarLineas);

  $("#cf-a-cod").onchange = () => {
    const a = buscarArt($("#cf-a-cod").value);
    if (!a) return;
    $("#cf-a-desc").value = a.descripcion || "";
    if (Number(a.precio) > 0) $("#cf-a-precio").value = String(a.precio).replace(".", ",");
    if (a.iva_alicuota != null && a.iva_alicuota !== "") $("#cf-a-iva").value = String(Number(a.iva_alicuota));
  };
  const enterA = (id, sig) => {
    $(id).onkeydown = (ev) => {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      if (sig) $(sig).focus(); else agregarLinea();
    };
  };
  enterA("#cf-a-cod", "#cf-a-desc");
  enterA("#cf-a-desc", "#cf-a-cant");
  enterA("#cf-a-cant", "#cf-a-precio");
  enterA("#cf-a-precio", null);
  $("#cf-a-add").onclick = agregarLinea;

  for (const modo of ["lleno", "vacio"]) {
    $("#cf-t-" + modo).onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); agregarTubo(modo); } };
  }

  const cond = $("#compra-cond");
  const syncVto = () => { $("#wrap-compra-vto").hidden = cond.value !== "cuenta"; };
  cond.onchange = syncVto;
  syncVto();
  $$("[data-ver-compra]").forEach((b) => { b.onclick = () => verDetalleCompra(b.dataset.verCompra); });
  bindNotasCompra(mapaComprasNotas(compras));

  const preId = params && params.get && params.get("proveedor");
  const pre = preId && provs.find((p) => String(p.id) === String(preId));
  if (pre) elegirProv(pre);
  else { pintarProv(); pintarLetra(); }
  pintarChips();

  $("#form-compra").onsubmit = async (e) => {
    e.preventDefault();
    if (!cf.prov) { toast("Elegí el proveedor", true); $("#cf-cod").focus(); return; }
    const numero = numeroCompra($("#cf-pv").value, $("#cf-nro").value);
    if (!numero) { toast("Poné el número del comprobante", true); $("#cf-nro").focus(); return; }
    const tipo = $("#cf-tipo").value;
    if (["factura", "nota_credito", "nota_debito", "ticket"].includes(tipo) && !Number($("#cf-pv").value.replace(/\D/g, ""))) {
      toast("Poné el punto de venta del comprobante", true); $("#cf-pv").focus(); return;
    }
    if (!cf.items.length && ["factura", "nota_credito", "nota_debito", "ticket"].includes(tipo)) {
      toast("Cargá al menos una línea en el detalle", true); $("#cf-a-desc").focus(); return;
    }
    if (cf.llenos.concat(cf.vacios).some((t) => t.problema)) { toast("Hay tubos marcados en rojo: corregilos o quitalos", true); return; }
    if (cf.llenos.length && !$("#cf-lote").value.trim()) { toast("Poné el lote de carga de los llenos", true); $("#cf-lote").focus(); return; }
    const fd = Object.fromEntries(new FormData(e.target).entries());
    if (fd.condicion_pago !== "cuenta") delete fd.fecha_vencimiento;
    const btn = $("#cf-guardar");
    btn.disabled = true;
    try {
      const archivo = await leerArchivoCompra($("#compra-archivo"));
      const r = await api("/api/compras", {
        method: "POST",
        body: {
          ...fd,
          ...(archivo || {}),
          proveedor_id: cf.prov.id,
          tipo_comprobante: tipo,
          letra: cf.letra,
          numero,
          items: cf.items,
          tubos_llenos: cf.llenos.map((t) => t.numero),
          tubos_vacios: cf.vacios.map((t) => t.numero),
        },
      });
      const extra = [r.llenos ? `${r.llenos} llenos recibidos` : "", r.vacios ? `${r.vacios} vacíos a planta` : ""].filter(Boolean).join(" · ");
      toast("Comprobante guardado" + (extra ? " · " + extra : ""));
      (r.avisos || []).forEach((a) => toast(a, true));
      vistaCompraFactura(new URLSearchParams());
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  };
}

async function vistaCompraOrdenes() {
  if (!puede("admin")) { location.hash = "#/inicio"; return; }
  setNav("compras-ordenes");
  const [lista, provs] = await Promise.all([api("/api/compras"), api("/api/proveedores")]);
  const ordenes = (lista.compras || []).filter((c) => String(c.tipo_comprobante) === "orden_compra");
  app().innerHTML = `
    <h1>Órdenes de compra</h1>
    ${tabsCompras("ordenes")}
    <p class="lead">Pedidos al proveedor. No suman a la deuda hasta que cargues la factura.</p>
    <div class="card">
      <form id="form-orden-compra" class="grid form">
        ${htmlPickerProveedor()}
        <div class="field"><label>Nº orden *</label><input name="numero" required placeholder="OC-0001" autocomplete="off"></div>
        <div class="field"><label>Fecha *</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
        <div class="field"><label>Importe estimado</label><input name="importe" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
        <div class="field full"><label>Nota</label><input name="observaciones" autocomplete="off"></div>
        <input type="hidden" name="tipo_comprobante" value="orden_compra">
        <input type="hidden" name="condicion_pago" value="cuenta">
        <div class="field full"><button class="btn copper" type="submit">Guardar orden</button></div>
      </form>
    </div>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Fecha</th><th>Proveedor</th><th>Número</th><th>Importe</th><th>Nota</th></tr></thead>
        <tbody>
          ${ordenes.length ? ordenes.map((c) => `<tr>
            <td class="mono">${fmtFecha(c.fecha)}</td>
            <td>${esc(c.proveedor_nombre || "—")}</td>
            <td class="mono">${esc(c.numero || "—")}</td>
            <td class="mono">${c.importe != null && c.importe !== "" ? money(c.importe) : "—"}</td>
            <td>${esc(c.observaciones || "")}</td>
          </tr>`).join("") : `<tr><td colspan="5" class="empty">No hay órdenes de compra.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  bindPickerProveedor($("#form-orden-compra"), provs.proveedores || []);
  $("#form-orden-compra").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/compras", { method: "POST", body: fd });
      toast("Orden de compra guardada");
      vistaCompraOrdenes();
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaCompraEstadisticas(params) {
  if (!puede("admin")) { location.hash = "#/inicio"; return; }
  setNav("compras-stats");
  const qTxt = (params && params.get && params.get("q")) || "";
  const [resumen, lista, cuentas] = await Promise.all([
    api("/api/compras/resumen"),
    api("/api/compras"),
    api("/api/compras/cuentas"),
  ]);
  const stats = resumen || {};
  const porProv = stats.por_proveedor || [];
  let compras = lista.compras || [];
  if (qTxt) {
    const qn = qTxt.toLowerCase();
    compras = compras.filter((c) =>
      String(c.numero || "").toLowerCase().includes(qn)
      || String(c.proveedor_nombre || "").toLowerCase().includes(qn)
      || String(c.tipo_comprobante || "").toLowerCase().includes(qn)
      || String(c.observaciones || "").toLowerCase().includes(qn)
    );
  }
  app().innerHTML = `
    <h1>Estadística de compras</h1>
    ${tabsCompras("stats")}
    <p class="lead">Totales y búsqueda de comprobantes. El historial completo está en una pantalla aparte.</p>
    <div class="grid stats">
      <div class="card stat total"><div class="n">${money(stats.total_mes || 0)}</div><small>Compras del mes</small></div>
      <div class="card stat cargado"><div class="n">${stats.n_mes || 0}</div><small>Comprobantes del mes</small></div>
      <div class="card stat vacio"><div class="n">${money(stats.total || 0)}</div><small>Total cargado</small></div>
      <a class="card stat en_cliente" href="#/compras/cuenta"><div class="n">${money(cuentas.deuda_total || 0)}</div><small>Deuda proveedores</small></a>
    </div>
    ${porProv.length ? `<div class="card table-wrap" style="margin-top:12px">
      <h3 style="margin-top:0">Por proveedor</h3>
      <table><thead><tr><th>Proveedor</th><th>Comp.</th><th>Importe</th></tr></thead><tbody>
        ${porProv.map((p) => `<tr><td>${esc(p.proveedor_nombre || "—")}</td><td class="mono">${p.n || 0}</td><td class="mono">${money(p.importe || 0)}</td></tr>`).join("")}
      </tbody></table></div>` : ""}
    <form class="toolbar" id="form-compra-q" style="margin-top:12px">
      <div class="field" style="flex:1"><label>Buscar comprobante</label>
        <input name="q" value="${esc(qTxt)}" placeholder="Proveedor, número o tipo" autocomplete="off">
      </div>
      <button class="btn" type="submit">Buscar</button>
      <a class="btn ghost" href="#/compras/estadisticas">Limpiar</a>
      <a class="btn ghost" href="#/compras/historial">Ir al historial</a>
    </form>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Fecha</th><th>Proveedor</th><th>Tipo / Nº</th><th>Condición</th><th>Importe</th><th></th></tr></thead>
        <tbody>
          ${compras.length ? compras.map((c) => `<tr>
            <td class="mono">${fmtFecha(c.fecha)}</td>
            <td>${esc(c.proveedor_nombre || "—")}</td>
            <td class="mono">${esc(labelTipoCompra(c.tipo_comprobante))} ${esc(c.numero || "—")}${c.origen_numero ? ` <small>→ ${esc(c.origen_numero)}</small>` : ""}</td>
            <td>${esc(labelCondicionCompra(c.condicion_pago))}</td>
            <td class="mono">${c.importe != null && c.importe !== "" ? money(c.importe) : "—"}</td>
            <td class="toolbar">${filaAccionesCompra(c)}</td>
          </tr>`).join("") : `<tr><td colspan="6" class="empty">Sin resultados.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#form-compra-q").onsubmit = (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get("q") || "";
    location.hash = "#/compras/estadisticas" + (q ? "?q=" + encodeURIComponent(String(q)) : "");
  };
  bindNotasCompra(mapaComprasNotas(compras));
}

/** Compat: rutas viejas de notas redirigen al historial. */
async function vistaCompras(params, modo) {
  if (modo === "ordenes") return vistaCompraOrdenes();
  if (modo === "stats") return vistaCompraEstadisticas(params);
  if (modo === "notas") {
    location.hash = "#/compras/historial";
    return;
  }
  return vistaCompraFactura();
}

async function vistaCompraCuentas(params) {
  setNav("compras-cuenta");
  const panel = (params && params.get && params.get("panel")) || "deuda";
  if (panel === "pagos") return vistaOrdenesPago();
  const data = await api("/api/compras/cuentas");
  const cuentas = data.cuentas || [];
  app().innerHTML = `
    <h1>Cuentas corrientes</h1>
    ${tabsCompras("cuenta")}
    <div class="toolbar no-print">
      <a class="btn" href="#/compras/cuenta">Deuda por proveedor</a>
      <a class="btn ghost" href="#/compras/cuenta?panel=pagos">Órdenes de pago</a>
    </div>
    <p class="lead">La deuda es la suma de facturas menos los pagos. Las órdenes de pago están en el otro panel.</p>
    <div class="grid stats">
      <div class="card stat total"><div class="n">${money(data.deuda_total || 0)}</div><small>Deuda total</small></div>
      <div class="card stat cargado"><div class="n">${cuentas.filter((c) => Number(c.deuda) > 0).length}</div><small>Proveedores con saldo</small></div>
    </div>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Proveedor</th><th>CUIT</th><th>Compras</th><th>Pagos</th><th>Deuda</th></tr></thead>
        <tbody>
          ${cuentas.map((c) => `<tr>
            <td><a href="#/compras/cuenta/${c.proveedor_id}">${esc(c.nombre)}</a></td>
            <td class="mono">${esc(c.cuit || "—")}</td>
            <td class="mono">${money(c.compras || 0)}</td>
            <td class="mono">${money(c.pagos || 0)}</td>
            <td class="mono"><strong>${money(c.deuda || 0)}</strong></td>
          </tr>`).join("") || `<tr><td colspan="5" class="empty">No hay proveedores.</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

async function vistaOrdenesPago() {
  setNav("compras-cuenta");
  const [pagos, cuentas, cheques] = await Promise.all([
    api("/api/compras/pagos"),
    api("/api/compras/cuentas"),
    api("/api/caja/cheques?estado=en_cartera").catch(() => ({ cheques: [] })),
  ]);
  const lista = pagos.pagos || [];
  const provs = cuentas.cuentas || [];
  const cartera = cheques.cheques || [];
  app().innerHTML = `
    <h1>Órdenes de pago</h1>
    ${tabsCompras("cuenta")}
    <div class="toolbar no-print">
      <a class="btn ghost" href="#/compras/cuenta">Deuda por proveedor</a>
      <a class="btn" href="#/compras/cuenta?panel=pagos">Órdenes de pago</a>
    </div>
    <p class="lead">Imputá a la cuenta corriente de un proveedor o emití una orden genérica (alquiler, servicios, etc.).</p>
    <div class="card">
      <h3 style="margin-top:0">Nueva orden</h3>
      <form id="form-op" class="grid form">
        <div class="field full">
          <label class="check-inline"><input type="checkbox" id="op-gen"> Orden genérica (sin proveedor / no toca una cuenta)</label>
        </div>
        <div class="field" id="op-wrap-prov"><label>Proveedor</label>
          <select name="proveedor_id" id="op-prov">
            <option value="">Elegir…</option>
            ${provs.map((p) => `<option value="${p.proveedor_id}">${esc(p.nombre)} · deuda ${money(p.deuda)}</option>`).join("")}
          </select>
        </div>
        <div class="field full"><label>Concepto</label><input name="concepto" id="op-concepto" required placeholder="Ej. Pago factura 0003-00000012 / Alquiler noviembre"></div>
        <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
        <div class="field"><label>Medio</label>
          <select name="medio" id="op-medio">
            <option value="transferencia">Transferencia</option>
            <option value="efectivo">Efectivo</option>
            <option value="cheque">Cheque / ECHEQ de cartera</option>
          </select>
        </div>
        <div class="field" id="op-wrap-imp"><label>Importe</label><input name="importe" inputmode="decimal" required placeholder="0,00"></div>
        <div class="field" id="op-wrap-ch" hidden><label>Cheque</label>
          <select name="cheque_id">
            <option value="">Elegir…</option>
            ${cartera.map((c) => `<option value="${c.id}" data-tipo="${esc(c.tipo || "cheque")}">${c.tipo === "echeq" ? "ECHEQ" : "Cheque"} ${esc(c.numero)} · ${money(c.monto)}</option>`).join("")}
          </select>
        </div>
        <div class="field full"><button class="btn copper" type="submit">Emitir orden de pago</button></div>
      </form>
    </div>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Fecha</th><th>Número</th><th>Proveedor / concepto</th><th>Medio</th><th>Importe</th><th></th></tr></thead>
        <tbody>
          ${lista.length ? lista.map((p) => `<tr>
            <td class="mono">${fmtFecha(p.fecha)}</td>
            <td class="mono"><a href="#/compras/recibo/${p.id}">${esc(p.numero)}</a></td>
            <td>${esc(p.proveedor_nombre || "Genérica")} ${p.concepto ? `<br><small>${esc(p.concepto)}</small>` : ""}</td>
            <td>${esc(medioPagoLabel(p.medio))}</td>
            <td class="mono">${money(p.importe)}</td>
            <td><a class="btn ghost" href="#/compras/recibo/${p.id}">Ver</a></td>
          </tr>`).join("") : `<tr><td colspan="6" class="empty">Todavía no hay órdenes de pago.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  const gen = $("#op-gen");
  const medio = $("#op-medio");
  const sync = () => {
    $("#op-wrap-prov").hidden = !!gen.checked;
    const ch = medio.value === "cheque";
    $("#op-wrap-imp").hidden = ch;
    $("#op-wrap-ch").hidden = !ch;
  };
  gen.onchange = sync;
  medio.onchange = sync;
  $("#form-op").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const body = {
      fecha: fd.fecha,
      medio: fd.medio,
      concepto: fd.concepto,
      observaciones: fd.concepto,
      generica: gen.checked,
      tipo: "orden_pago",
    };
    if (!gen.checked) {
      if (!fd.proveedor_id) return toast("Elegí el proveedor o marcá orden genérica", true);
      body.proveedor_id = Number(fd.proveedor_id);
    }
    if (fd.medio === "cheque") {
      if (!fd.cheque_id) return toast("Elegí un cheque", true);
      body.cheque_id = Number(fd.cheque_id);
    } else {
      body.importe = fd.importe;
    }
    try {
      const r = await api("/api/compras/pagos", { method: "POST", body });
      toast("Orden " + (r.numero || "") + " emitida");
      location.hash = "#/compras/recibo/" + r.id;
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaCompraCuenta(pid) {
  setNav("compras-cuenta");
  const [data, cheques] = await Promise.all([
    api("/api/compras/cuentas/" + pid),
    api("/api/caja/cheques?estado=en_cartera").catch(() => ({ cheques: [] })),
  ]);
  const prov = data.proveedor || {};
  const movs = data.movimientos || [];
  const cartera = cheques.cheques || [];
  app().innerHTML = `
    <h1>${esc(prov.nombre || "Proveedor")}</h1>
    ${tabsCompras("cuenta")}
    <div class="toolbar no-print">
      <a class="btn ghost" href="#/compras/cuenta">← Todos</a>
      <a class="btn ghost" href="#/compras/cuenta?panel=pagos">Órdenes de pago</a>
      <a class="btn ghost" href="#/compras/factura">Nueva factura</a>
    </div>
    <p class="lead">${prov.cuit ? "CUIT " + esc(prov.cuit) : "Cuenta del proveedor"}</p>
    <div class="grid stats">
      <div class="card stat total"><div class="n">${money(data.deuda || 0)}</div><small>${Number(data.deuda) < 0 ? "Saldo a favor" : "Deuda actual"}</small></div>
      <div class="card stat vacio"><div class="n">${money(data.compras || 0)}</div><small>Compras</small></div>
      <div class="card stat cargado"><div class="n">${money(data.pagos || 0)}</div><small>Pagos</small></div>
    </div>
    <div class="card" style="margin-top:12px">
      <h3>Registrar pago</h3>
      <p class="lead">Si pagás con un cheque de la cartera, se endosa a este proveedor y deja de estar disponible.</p>
      <form id="form-pago" class="grid form">
        <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
        <div class="field"><label>Medio</label>
          <select name="medio" id="pago-medio">
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
            <option value="cheque">Cheque o ECHEQ de la cartera</option>
          </select>
        </div>
        <div class="field" id="wrap-importe"><label>Importe</label><input name="importe" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>
        <div class="field" id="wrap-cheque" hidden><label>Cheque en cartera</label>
          <select name="cheque_id" id="pago-cheque">
            <option value="">Elegir…</option>
            ${cartera.map((c) => `<option value="${c.id}" data-tipo="${esc(c.tipo || "cheque")}">${c.tipo === "echeq" ? "ECHEQ" : "Cheque"} ${esc(c.numero)} · ${esc(c.banco || "s/banco")} · ${money(c.monto)}</option>`).join("")}
          </select>
          ${cartera.length ? "" : `<small>No hay cheques en cartera. Cargalos en <a href="#/cheques?estado=en_cartera">Cheques</a>.</small>`}
        </div>
        <div class="field full"><label>Nota</label><input name="observaciones" placeholder="Opcional. Ej: pago factura 0001-00001234" autocomplete="off"></div>
        <div class="field full"><button class="btn copper" type="submit">Guardar pago y emitir recibo</button></div>
      </form>
    </div>
    <div class="card table-wrap" style="margin-top:12px">
      <h3>Movimientos</h3>
      <table>
        <thead><tr><th>Fecha</th><th>Detalle</th><th>Debe</th><th>Haber</th><th>Saldo</th></tr></thead>
        <tbody>
          ${movs.length ? movs.map((m) => `<tr>
            <td class="mono">${fmtFecha(m.fecha)}</td>
            <td>${m.mov === "pago"
              ? `<a href="#/compras/recibo/${m.ref_id}">Recibo ${esc(m.numero || "")}</a> · ${esc(medioPagoLabel(m.medio))}`
              : `${esc(m.detalle || "Compra")} ${esc(m.numero || "")}`}</td>
            <td class="mono">${m.debe ? money(m.debe) : ""}</td>
            <td class="mono">${m.haber ? money(m.haber) : ""}</td>
            <td class="mono">${money(m.saldo || 0)}</td>
          </tr>`).join("") : `<tr><td colspan="5" class="empty">Todavía no hay movimientos.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  const medio = $("#pago-medio");
  const syncMedio = () => {
    const ch = medio.value === "cheque";
    $("#wrap-importe").hidden = ch;
    $("#wrap-cheque").hidden = !ch;
  };
  medio.onchange = syncMedio;
  $("#form-pago").onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const body = {
      proveedor_id: Number(pid),
      fecha: fd.fecha,
      medio: fd.medio,
      observaciones: fd.observaciones || "",
    };
    if (fd.medio === "cheque") {
      const sel = $("#pago-cheque");
      if (!sel.value) return toast("Elegí un cheque de la cartera", true);
      body.cheque_id = Number(sel.value);
      body.medio = sel.selectedOptions[0]?.dataset.tipo === "echeq" ? "echeq" : "cheque";
    } else {
      body.importe = fd.importe;
      if (!String(fd.importe || "").trim()) return toast("Ingresá el importe", true);
    }
    try {
      const r = await api("/api/compras/pagos", { method: "POST", body });
      toast("Pago registrado " + (r.numero || ""));
      location.hash = "#/compras/recibo/" + r.id;
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaCompraHistorial(params) {
  setNav("compras-historial");
  const pid = params.get("proveedor_id") || "";
  const [data, provs, lista] = await Promise.all([
    api("/api/compras/historial" + (pid ? "?proveedor_id=" + encodeURIComponent(pid) : "")),
    api("/api/proveedores"),
    api("/api/compras"),
  ]);
  const movsRaw = data.movimientos || [];
  const movs = pid ? movsRaw : [...movsRaw].reverse();
  const porId = mapaComprasNotas(lista.compras || []);
  app().innerHTML = `
    <h1>Historial de compras y salidas</h1>
    ${tabsCompras("historial")}
    <p class="lead">Compras, pagos, notas de crédito y débito. Sobre cada factura podés emitir NC o ND.</p>
    <form class="toolbar" id="f-hist">
      <div class="field"><label>Proveedor</label>
        <select name="proveedor_id">
          <option value="">Todos</option>
          ${(provs.proveedores || []).map((p) => `<option value="${p.id}" ${String(p.id) === pid ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}
        </select>
      </div>
      <button class="btn" type="submit">Filtrar</button>
      <a class="btn ghost" href="#/compras/factura">Nueva factura</a>
    </form>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Fecha</th><th>Proveedor</th><th>Movimiento</th><th>Número</th><th>Debe</th><th>Haber</th>${pid ? "<th>Saldo</th>" : ""}<th></th></tr></thead>
        <tbody>
          ${movs.length ? movs.map((m) => {
            const compra = m.mov === "compra" ? porId[String(m.ref_id)] : null;
            const tipo = compra
              ? labelTipoCompra(compra.tipo_comprobante)
              : (m.mov === "pago" ? medioPagoLabel(m.medio) : labelTipoCompra(m.detalle));
            return `<tr>
            <td class="mono">${fmtFecha(m.fecha)}</td>
            <td><a href="#/compras/cuenta/${m.proveedor_id}">${esc(m.proveedor_nombre || "—")}</a></td>
            <td>${esc(tipo)}${compra && compra.origen_numero ? ` <small>sobre ${esc(compra.origen_numero)}</small>` : ""}</td>
            <td class="mono">${m.mov === "pago" ? `<a href="#/compras/recibo/${m.ref_id}">${esc(m.numero || "")}</a>` : esc(m.numero || "—")}</td>
            <td class="mono">${m.debe ? money(m.debe) : ""}</td>
            <td class="mono">${m.haber ? money(m.haber) : ""}</td>
            ${pid ? `<td class="mono">${money(m.saldo || 0)}</td>` : ""}
            <td class="toolbar">${compra ? filaAccionesCompra(compra) : (m.mov === "pago" ? `<a class="btn ghost" href="#/compras/recibo/${m.ref_id}">Ver</a>` : "")}</td>
          </tr>`;
          }).join("") : `<tr><td colspan="${pid ? 8 : 7}" class="empty">No hay movimientos.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#f-hist").onsubmit = (e) => {
    e.preventDefault();
    const id = new FormData(e.target).get("proveedor_id");
    location.hash = "#/compras/historial" + (id ? "?proveedor_id=" + encodeURIComponent(id) : "");
  };
  bindNotasCompra(porId);
}

function htmlFormCondicionesPago(condiciones, { volverHref = "#/caja/config" } = {}) {
  return `
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">💳 Condiciones de pago</h3>
      <p class="lead">El <b>nombre</b> es el texto que sale en la factura (sin mostrar recargo ni descuento). Si <b>genera deuda</b>, la factura va a cuenta corriente y no pide con qué paga. Recargo/descuento solo ajustan el precio unitario al cargar ítems.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Nombre (en factura)</th><th>Genera deuda</th><th>Plazo</th><th>Recargo %</th><th>Desc. %</th><th>Activa</th><th></th></tr></thead>
          <tbody>
            ${condiciones.map((c) => `
              <tr>
                <td><strong>${esc(c.nombre)}</strong></td>
                <td>${esGeneraDeudaCond(c) ? "Sí → cta. cte." : "No → contado"}</td>
                <td class="mono">${esc(c.plazo_dias)} d</td>
                <td class="mono">${esc(c.recargo_pct)}</td>
                <td class="mono">${esc(c.descuento_pct)}</td>
                <td>${Number(c.activo) ? "Sí" : "No"}</td>
                <td class="toolbar">
                  <button type="button" class="btn ghost" data-edit-cond="${c.id}">Editar</button>
                  <button type="button" class="btn ghost danger" data-del-cond="${c.id}">Borrar</button>
                </td>
              </tr>`).join("") || `<tr><td colspan="7" class="empty">Sin condiciones.</td></tr>`}
          </tbody>
        </table>
      </div>
      <form id="form-cond-nueva" class="grid form" style="margin-top:14px">
        <div class="field full"><label>Nombre que figura en la factura</label><input name="nombre" required placeholder="Ej. Cuenta corriente 30 días"></div>
        <div class="field"><label>Genera deuda</label>
          <select name="genera_deuda"><option value="1">Sí (cuenta corriente)</option><option value="0">No (contado)</option></select>
        </div>
        <div class="field"><label>Plazo (días)</label><input name="plazo_dias" type="number" min="0" value="30"></div>
        <div class="field"><label>Recargo % (interno)</label><input name="recargo_pct" inputmode="decimal" value="0"></div>
        <div class="field"><label>Descuento % (interno)</label><input name="descuento_pct" inputmode="decimal" value="0"></div>
        <div class="field full"><button class="btn copper" type="submit">Crear condición</button></div>
      </form>
      <p class="lead" style="margin-top:10px"><a href="${esc(volverHref)}">← Volver</a></p>
    </div>`;
}

function bindFormCondicionesPago(condiciones) {
  $("#form-cond-nueva")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    body.genera_deuda = body.genera_deuda === "1";
    try {
      await api("/api/caja/condiciones", { method: "POST", body });
      toast("Condición creada");
      route();
    } catch (err) { toast(err.message, true); }
  });
  app().querySelectorAll("[data-edit-cond]").forEach((b) => {
    b.onclick = () => {
      const c = condiciones.find((x) => String(x.id) === b.dataset.editCond);
      if (!c) return;
      abrirModal(`
        <h2>Editar condición</h2>
        <form id="form-cond-edit" class="grid form">
          <div class="field full"><label>Nombre que figura en la factura</label><input name="nombre" value="${esc(c.nombre)}" required></div>
          <div class="field"><label>Genera deuda</label>
            <select name="genera_deuda"><option value="1" ${esGeneraDeudaCond(c) ? "selected" : ""}>Sí (cuenta corriente)</option><option value="0" ${esGeneraDeudaCond(c) ? "" : "selected"}>No (contado)</option></select>
          </div>
          <div class="field"><label>Plazo días</label><input name="plazo_dias" type="number" value="${esc(c.plazo_dias)}"></div>
          <div class="field"><label>Recargo % (interno)</label><input name="recargo_pct" value="${esc(c.recargo_pct)}"></div>
          <div class="field"><label>Descuento % (interno)</label><input name="descuento_pct" value="${esc(c.descuento_pct)}"></div>
          <div class="field"><label>Activa</label>
            <select name="activo"><option value="1" ${Number(c.activo) ? "selected" : ""}>Sí</option><option value="0" ${Number(c.activo) ? "" : "selected"}>No</option></select>
          </div>
          <div class="field full toolbar">
            <button class="btn" type="submit">Guardar</button>
            <button class="btn ghost danger" type="button" id="btn-cond-del">Borrar</button>
          </div>
        </form>`);
      $("#form-cond-edit").onsubmit = async (ev) => {
        ev.preventDefault();
        const body = Object.fromEntries(new FormData(ev.target).entries());
        body.genera_deuda = body.genera_deuda === "1";
        body.activo = body.activo === "1";
        try {
          await api("/api/caja/condiciones/" + c.id, { method: "PUT", body });
          cerrarModal();
          toast("Condición actualizada");
          route();
        } catch (err) { toast(err.message, true); }
      };
      $("#btn-cond-del").onclick = async () => {
        if (!confirm("¿Borrar la condición «" + c.nombre + "»?")) return;
        try {
          const r = await api("/api/caja/condiciones/" + c.id, { method: "DELETE" });
          cerrarModal();
          toast(r.desactivada ? (r.mensaje || "Desactivada") : "Condición borrada");
          route();
        } catch (err) { toast(err.message, true); }
      };
    };
  });
  app().querySelectorAll("[data-del-cond]").forEach((b) => {
    b.onclick = async () => {
      const c = condiciones.find((x) => String(x.id) === b.dataset.delCond);
      if (!c) return;
      if (!confirm("¿Borrar la condición «" + c.nombre + "»?")) return;
      try {
        const r = await api("/api/caja/condiciones/" + c.id, { method: "DELETE" });
        toast(r.desactivada ? (r.mensaje || "Desactivada") : "Condición borrada");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

async function vistaCatalogoMantenimiento() {
  setNav("catalogo-mant");
  if (!puede("admin")) {
    app().innerHTML = `<p class="empty">Solo administración.</p>`;
    return;
  }
  const conds = await api("/api/caja/condiciones?todos=1");
  const condiciones = conds.condiciones || [];
  app().innerHTML = `
    ${htmlMigasCatalogo("Condiciones de pago")}
    <h1>Condiciones de pago</h1>
    <p class="lead">Opciones de pago para facturar: contado, cuenta corriente y condiciones especiales. El nombre es lo único que se imprime en la factura.</p>
    <p><a href="#/caja/config">Precios de caja</a> · <a href="#/clientes">Clientes</a></p>
    ${htmlFormCondicionesPago(condiciones, { volverHref: "#/catalogo/inicio" })}`;
  bindFormCondicionesPago(condiciones);
}

async function vistaConfigCaja() {
  setNav("caja-config");
  if (!puede("admin")) {
    app().innerHTML = `<p class="empty">Solo administración.</p>`;
    return;
  }
  const [ventas, conds, mediosRes] = await Promise.all([
    api("/api/caja/ventas").catch(() => ({ precios: [] })),
    api("/api/caja/condiciones?todos=1"),
    api("/api/caja/medios?todos=1").catch(() => ({ medios: [] })),
  ]);
  const precios = ventas.precios || [];
  const gases = precios.filter((p) => p.tipo === "gas");
  const servicios = precios.filter((p) => p.tipo === "servicio");
  const condiciones = conds.condiciones || [];
  const medios = mediosRes.medios || [];
  app().innerHTML = `
    <h1>⚙ Configuración de caja</h1>
    <p class="lead">Precios de Cobrar, trabajos de órdenes de servicio, medios de pago y condiciones.</p>
    <p class="cfg-caja-nav"><a href="#/ventas">← Ventas</a> · <a href="#/cobrar">Cobrar</a> · <a href="#/catalogo/mantenimiento">Catálogo · Mantenimiento</a></p>

    <nav class="cfg-caja-toc">
      <a href="#cfg-gases">Gases</a>
      <a href="#cfg-trabajos">Trabajos OS</a>
      <a href="#cfg-medios">Medios de pago</a>
      <a href="#cfg-condiciones">Condiciones</a>
    </nav>

    <section class="card cfg-caja-sec" id="cfg-gases">
      <h2>1. Gases y precios</h2>
      <p class="lead">Gas y regulador son productos distintos: cada uno tiene su código (ej. OXIG / REGO2). <b>Carga mínima</b>: cantidades menores a 1 se cobran ese importe; el botón «mín.» en Cobrar suma esa línea al ticket.</p>
      <form id="form-precios-caja">
        <div class="cfg-table-wrap">
          <table class="cfg-tabla">
            <thead><tr><th>Gas</th><th>Cód. gas</th><th>Unidad</th><th>Precio</th><th>Mínima</th><th>Cód. reg</th><th>Precio reg</th><th></th></tr></thead>
            <tbody>
              ${gases.map((g) => {
                const reg = precios.find((p) => p.clave === "reg:" + g.gas) || { precio: 0, codigo: "", clave: "reg:" + g.gas };
                const u = unidadGasCaja(g) === "kg" ? "kg" : "m3";
                return `<tr>
                  <td><strong>${esc(g.nombre)}</strong><br><small class="mono">${esc(g.gas)}</small></td>
                  <td><input name="codigo:${esc(g.clave)}" value="${esc(g.codigo || "")}" placeholder="OXIG" autocomplete="off"></td>
                  <td><select name="unidad:${esc(g.clave)}">
                    <option value="m3" ${u === "m3" ? "selected" : ""}>m³</option>
                    <option value="kg" ${u === "kg" ? "selected" : ""}>kg</option>
                  </select></td>
                  <td><input name="${esc(g.clave)}" inputmode="decimal" value="${esc(g.precio)}"></td>
                  <td><input name="minimo:${esc(g.clave)}" inputmode="decimal" value="${esc(g.precio_minimo || 0)}"></td>
                  <td><input name="codigo:${esc(reg.clave || ("reg:" + g.gas))}" value="${esc(reg.codigo || "")}" placeholder="REGO2" autocomplete="off"></td>
                  <td><input name="reg:${esc(g.gas)}" inputmode="decimal" value="${esc(reg.precio)}"></td>
                  <td><button type="button" class="btn ghost danger" data-del-gas="${esc(g.gas)}">Quitar</button></td>
                </tr>`;
              }).join("") || `<tr><td colspan="8" class="empty">No hay gases.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="toolbar" style="margin-top:12px"><button class="btn copper" type="submit">Guardar gases</button></div>
      </form>
      <form id="form-gas-nuevo" class="grid form cfg-caja-alta">
        <h3>Agregar gas</h3>
        <div class="field"><label>Nombre</label><input name="nombre" required placeholder="Ej. Acetileno" autocomplete="off"></div>
        <div class="field"><label>Código gas</label><input name="codigo" placeholder="ACET" autocomplete="off"></div>
        <div class="field"><label>Código regulador</label><input name="codigo_regulador" placeholder="REGACE" autocomplete="off"></div>
        <div class="field"><label>Unidad</label>
          <select name="unidad"><option value="m3">por m³</option><option value="kg">por kg</option></select>
        </div>
        <div class="field"><label>Precio</label><input name="precio" inputmode="decimal" value="0"></div>
        <div class="field"><label>Carga mínima</label><input name="precio_minimo" inputmode="decimal" value="0"></div>
        <div class="field"><label>Precio regulador</label><input name="precio_regulador" inputmode="decimal" value="0"></div>
        <div class="field full"><button class="btn copper" type="submit">Agregar gas</button></div>
      </form>
    </section>

    <section class="card cfg-caja-sec" id="cfg-trabajos">
      <h2>2. Trabajos de órdenes de servicio</h2>
      <p class="lead">Salen en el paso 3 al crear una orden. Podés editar nombre y precio, agregar o borrar.</p>
      <form id="form-servicios-caja">
        <div class="cfg-table-wrap">
          <table class="cfg-tabla">
            <thead><tr><th>Trabajo</th><th>Clave</th><th>Precio</th><th></th></tr></thead>
            <tbody>
              ${servicios.length ? servicios.map((s) => `
                <tr>
                  <td><input name="nombre:${esc(s.clave)}" value="${esc(s.nombre)}" required></td>
                  <td class="mono">${esc(s.clave)}</td>
                  <td><input name="precio:${esc(s.clave)}" inputmode="decimal" value="${esc(s.precio)}"></td>
                  <td><button type="button" class="btn ghost danger" data-del-serv="${esc(s.clave)}">Borrar</button></td>
                </tr>`).join("") : `<tr><td colspan="4" class="empty">No hay trabajos. Agregá uno abajo.</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="toolbar" style="margin-top:12px">
          <button class="btn copper" type="submit" ${servicios.length ? "" : "disabled"}>Guardar trabajos</button>
        </div>
      </form>
      <form id="form-serv-nuevo" class="grid form cfg-caja-alta">
        <h3>Agregar trabajo</h3>
        <div class="field"><label>Nombre</label><input name="nombre" required placeholder="Ej. Pintura de tubo" autocomplete="off"></div>
        <div class="field"><label>Precio</label><input name="precio" inputmode="decimal" value="0"></div>
        <div class="field full"><button class="btn copper" type="submit">Agregar trabajo</button></div>
      </form>
    </section>

    <section class="card cfg-caja-sec" id="cfg-medios">
      <h2>3. Medios de pago</h2>
      <p class="lead">Botones de Cobrar / salida de caja. Efectivo no se puede borrar.</p>
      <div class="cfg-table-wrap">
        <table class="cfg-tabla">
          <thead><tr><th>Nombre</th><th>Clave</th><th>En Cobrar</th><th>En salida</th><th>Activo</th><th></th></tr></thead>
          <tbody>
            ${medios.map((m) => `
              <tr>
                <td><strong>${esc(m.nombre)}</strong></td>
                <td class="mono">${esc(m.clave)}</td>
                <td>${Number(m.en_cobro) ? "Sí" : "No"}</td>
                <td>${Number(m.en_salida) ? "Sí" : "No"}</td>
                <td>${Number(m.activo) ? "Sí" : "No"}</td>
                <td class="toolbar">
                  <button type="button" class="btn ghost" data-edit-medio="${esc(m.clave)}">Editar</button>
                  ${m.clave === "efectivo" ? "" : `<button type="button" class="btn ghost danger" data-del-medio="${esc(m.clave)}">Borrar</button>`}
                </td>
              </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin medios.</td></tr>`}
          </tbody>
        </table>
      </div>
      <form id="form-medio-nuevo" class="grid form cfg-caja-alta">
        <h3>Agregar medio</h3>
        <div class="field"><label>Nombre</label><input name="nombre" required placeholder="Ej. Mercado Pago" autocomplete="off"></div>
        <div class="field"><label>En Cobrar</label>
          <select name="en_cobro"><option value="1">Sí</option><option value="0">No</option></select>
        </div>
        <div class="field"><label>En salida</label>
          <select name="en_salida"><option value="1">Sí</option><option value="0">No</option></select>
        </div>
        <div class="field full"><button class="btn copper" type="submit">Agregar medio</button></div>
      </form>
    </section>

    <section class="cfg-caja-sec" id="cfg-condiciones">
      <h2 style="margin:0 0 8px;padding:0 4px">4. Condiciones de pago</h2>
      ${htmlFormCondicionesPago(condiciones, { volverHref: "#/caja/config" })}
    </section>`;

  $("#form-precios-caja").onsubmit = async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const preciosBody = {};
    const unidades = {};
    const codigos = {};
    const minimos = {};
    Object.entries(raw).forEach(([k, v]) => {
      if (k.startsWith("unidad:")) unidades[k.slice(7)] = v;
      else if (k.startsWith("codigo:")) codigos[k.slice(7)] = v;
      else if (k.startsWith("minimo:")) minimos[k.slice(7)] = v;
      else preciosBody[k] = v;
    });
    try {
      await api("/api/caja/precios", { method: "PUT", body: { precios: preciosBody, unidades, codigos, minimos } });
      toast("Gases guardados");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#form-servicios-caja")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.target).entries());
    const byClave = {};
    Object.entries(raw).forEach(([k, v]) => {
      if (k.startsWith("nombre:")) {
        const clave = k.slice(7);
        byClave[clave] = byClave[clave] || { clave };
        byClave[clave].nombre = v;
      } else if (k.startsWith("precio:")) {
        const clave = k.slice(7);
        byClave[clave] = byClave[clave] || { clave };
        byClave[clave].precio = v;
      }
    });
    try {
      await api("/api/caja/precios/servicios", { method: "PUT", body: { items: Object.values(byClave) } });
      toast("Trabajos guardados");
      route();
    } catch (err) { toast(err.message, true); }
  });
  $("#form-serv-nuevo")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/caja/precios/servicio", { method: "POST", body });
      toast("Trabajo agregado");
      route();
    } catch (err) { toast(err.message, true); }
  });
  app().querySelectorAll("[data-del-serv]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("¿Borrar este trabajo de las órdenes de servicio?")) return;
      try {
        await api("/api/caja/precios/servicio/" + encodeURIComponent(b.dataset.delServ), { method: "DELETE" });
        toast("Trabajo borrado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#form-gas-nuevo").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/caja/precios/gas", { method: "POST", body });
      toast("Gas agregado");
      route();
    } catch (err) { toast(err.message, true); }
  };
  app().querySelectorAll("[data-del-gas]").forEach((b) => {
    b.onclick = async () => {
      const gas = b.dataset.delGas;
      const g = gases.find((x) => x.gas === gas);
      if (!confirm(`¿Quitar ${g?.nombre || gas} de Cobrar?`)) return;
      try {
        await api("/api/caja/precios/gas/" + encodeURIComponent(gas), { method: "DELETE" });
        toast("Gas quitado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#form-medio-nuevo")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target).entries());
    body.en_cobro = body.en_cobro === "1";
    body.en_salida = body.en_salida === "1";
    try {
      await api("/api/caja/medios", { method: "POST", body });
      toast("Medio agregado");
      route();
    } catch (err) { toast(err.message, true); }
  });
  app().querySelectorAll("[data-edit-medio]").forEach((b) => {
    b.onclick = () => {
      const m = medios.find((x) => x.clave === b.dataset.editMedio);
      if (!m) return;
      abrirModal(`
        <h2>Editar medio de pago</h2>
        <form id="form-medio-edit" class="grid form">
          <div class="field full"><label>Nombre</label><input name="nombre" value="${esc(m.nombre)}" required></div>
          <div class="field"><label>En Cobrar</label>
            <select name="en_cobro"><option value="1" ${Number(m.en_cobro) ? "selected" : ""}>Sí</option><option value="0" ${Number(m.en_cobro) ? "" : "selected"}>No</option></select>
          </div>
          <div class="field"><label>En salida</label>
            <select name="en_salida"><option value="1" ${Number(m.en_salida) ? "selected" : ""}>Sí</option><option value="0" ${Number(m.en_salida) ? "" : "selected"}>No</option></select>
          </div>
          <div class="field"><label>Activo</label>
            <select name="activo"><option value="1" ${Number(m.activo) ? "selected" : ""}>Sí</option><option value="0" ${Number(m.activo) ? "" : "selected"}>No</option></select>
          </div>
          <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
        </form>`);
      $("#form-medio-edit").onsubmit = async (ev) => {
        ev.preventDefault();
        const body = Object.fromEntries(new FormData(ev.target).entries());
        body.en_cobro = body.en_cobro === "1";
        body.en_salida = body.en_salida === "1";
        body.activo = body.activo === "1";
        try {
          await api("/api/caja/medios/" + encodeURIComponent(m.clave), { method: "PUT", body });
          cerrarModal();
          toast("Medio actualizado");
          route();
        } catch (err) { toast(err.message, true); }
      };
    };
  });
  app().querySelectorAll("[data-del-medio]").forEach((b) => {
    b.onclick = async () => {
      const m = medios.find((x) => x.clave === b.dataset.delMedio);
      if (!m) return;
      if (!confirm(`¿Borrar el medio «${m.nombre}»?`)) return;
      try {
        const r = await api("/api/caja/medios/" + encodeURIComponent(m.clave), { method: "DELETE" });
        toast(r.desactivado ? (r.mensaje || "Desactivado") : "Medio borrado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  bindFormCondicionesPago(condiciones);
}

async function vistaVentaImprimir(id, params) {
  setNav("ventas");
  const data = await api("/api/caja/ventas/" + id + "/imprimir");
  const v = data.venta || {};
  if (data.comprobante && data.comprobante.id && params.get("forzar") !== "1") {
    location.replace("#/comprobante/" + data.comprobante.id + "/imprimir");
    return;
  }
  const esSalida = v.tipo === "salida" || data.doc === "orden_pago";
  if (!esSalida && params.get("forzar") !== "1") {
    try {
      const r2 = await api("/api/caja/ventas/" + id + "/a-comprobante", {
        method: "POST",
        body: { tipo: "factura_x", fiscal: "interno" },
      });
      if (r2.comprobante?.id) {
        location.replace("#/comprobante/" + r2.comprobante.id + "/imprimir");
        return;
      }
    } catch (e) { /* sigue plantilla local */ }
  }
  const cfg = data.empresa || {};
  const items = (data.items || []).map((it) => ({
    descripcion: it.descripcion,
    cantidad: it.cantidad,
    precio_unitario: it.precio_unitario,
    subtotal: it.subtotal != null ? it.subtotal : it.total,
  }));
  const tipo = esSalida ? "orden_pago" : "factura_x";
  const nro = v.afip_numero
    || (esSalida ? ("OP-" + String(v.id).padStart(8, "0")) : ("0001-" + String(v.id).padStart(8, "0")));
  const cliente = {
    nombre: v.cliente_nombre || (esSalida ? v.descripcion : "Consumidor final"),
    cuit: v.cliente_cuit || "",
    direccion: "",
    factura_tipo: esSalida ? "" : "x",
    rubro: v.cliente_rubro || "",
  };
  const nomArchivo = nombreArchivoComprobante({
    codigo: codigoClienteArchivo(cliente),
    puntoVenta: String(nro).split("-")[0] || "",
    numero: nro,
    fallback: String(v.id || ""),
  });
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn copper" id="btn-print-v">🖨 Imprimir / Guardar PDF</button>
      <button type="button" class="btn secondary" id="btn-dl-v">⬇ Descargar PDF</button>
      <button type="button" class="btn ghost" id="btn-volver-v">← Volver</button>
      <a class="btn ghost" href="#/ventas">Ventas</a>
      <a class="btn ghost" href="#/cobrar">Cobrar</a>
    </div>
    ${htmlDocGn({
      artId: "art-venta-print",
      cfg,
      tipo,
      numero: nro,
      fechaTxt: `${fmtFecha(v.fecha)}${v.hora ? " " + v.hora : ""}`,
      fechaIso: v.fecha,
      cliente,
      items: esSalida ? [{ descripcion: v.descripcion, cantidad: 1, precio_unitario: v.total, subtotal: v.total }] : items,
      total: v.total,
      medio: v.medio_pago,
      condicion: esSalida ? "ORDEN DE PAGO" : "CONTADO",
      cae: v.afip_cae || "",
      caeVto: "",
      vendedor: v.usuario_nombre || "",
      obs: v.descripcion || "",
      modo: esSalida ? "op" : "factura",
    })}
    <p class="lead no-print">Para PDF: <b>Imprimir</b> → «Guardar como PDF». Márgenes: <b>Predeterminados</b>.</p>`;
  $("#btn-print-v").onclick = () => imprimirDocumentoGn();
  $("#btn-dl-v").onclick = () => descargarArticuloPrint("#art-venta-print", nomArchivo);
  $("#btn-volver-v").onclick = () => volverPantallaAnterior("#/ventas");
}

async function vistaComprobanteImprimir(id) {
  setNav("ventas");
  const data = await api("/api/caja/comprobantes/" + id + "/imprimir");
  const c = data.comprobante || {};
  const cfg = data.empresa || {};
  const items = c.items || [];
  const nomArchivo = nombreArchivoComprobante({
    codigo: codigoClienteArchivo({ codigo: c.cliente_codigo, nombre: c.cliente_nombre }),
    puntoVenta: c.punto_venta_afip || String(c.numero_txt || "").split("-")[0] || "",
    numero: c.numero_txt,
    fallback: String(id),
  });
  document.title = nomArchivo;
  const condNom = c.condicion?.nombre
    || (Number(c.saldo) > 0.009 ? "CUENTA CORRIENTE" : "CONTADO");
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn copper" id="btn-print-comp">🖨 Imprimir / Guardar PDF</button>
      <button type="button" class="btn secondary" id="btn-dl-comp">⬇ Descargar PDF</button>
      <button type="button" class="btn ghost" id="btn-volver-comp">← Volver</button>
      ${c.cliente_id ? `<a class="btn ghost" href="#/deudas?cliente_id=${c.cliente_id}">Cuenta corriente</a>` : ""}
      <a class="btn ghost" href="#/ventas">Ventas</a>
      <a class="btn ghost" href="#/facturar">Nueva factura</a>
      ${["factura_a", "factura_b", "factura_c"].includes(c.tipo) && c.cae ? `
        <button type="button" class="btn secondary" id="btn-nc">Nota de crédito</button>
        <button type="button" class="btn secondary" id="btn-nc-art">NC por artículo</button>` : ""}
    </div>
    ${htmlDocGn({
      artId: "art-comp-print",
      cfg,
      tipo: c.tipo,
      titulo: String(c.tipo_label || "").toUpperCase().replace(/ FACTURA/, "").replace(/^NOTA.*/, (x) => x),
      numero: c.numero_txt,
      fechaTxt: `${fmtFecha(c.fecha)}${c.creado_en && String(c.creado_en).length > 10 ? " " + String(c.creado_en).slice(11, 16) : ""}`,
      fechaIso: c.fecha,
      cliente: {
        nombre: c.cliente_nombre,
        codigo: c.cliente_codigo,
        cuit: c.cliente_cuit,
        direccion: c.cliente_direccion,
        localidad: c.cliente_localidad,
        provincia: c.cliente_provincia,
        telefono: c.cliente_telefono,
        factura_tipo: c.cliente_factura_tipo || (c.tipo === "factura_a" ? "ri" : c.tipo === "factura_c" ? "c" : "b"),
        rubro: c.cliente_rubro,
      },
      items,
      total: c.total,
      neto: c.neto,
      iva: c.iva,
      ivaAlic: c.iva_alicuota,
      ivaDetalle: c.iva_detalle,
      condicion: String(condNom || "").toUpperCase(),
      cae: c.cae,
      caeVto: c.cae_vto,
      puntoVenta: c.punto_venta_afip,
      tipoAfip: c.tipo_afip,
      nroCmp: c.numero,
      vendedor: c.usuario_nombre,
      medio: Number(c.saldo) > 0.009 ? "" : "efectivo",
      modo: String(c.tipo || "").startsWith("recibo") ? "recibo" : "factura",
    })}
    <p class="lead no-print">Para PDF: <b>Imprimir</b> → «Guardar como PDF». Márgenes: <b>Predeterminados</b>. El QR del CAE es el de AFIP (RG 4892).</p>`;
  $("#btn-print-comp").onclick = () => imprimirDocumentoGn();
  $("#btn-dl-comp").onclick = () => descargarArticuloPrint("#art-comp-print", nomArchivo);
  $("#btn-volver-comp").onclick = () => volverPantallaAnterior("#/ventas");
  $("#btn-nc")?.addEventListener("click", () => {
    confirmarNcTotal(id, c.saldo).catch((err) => toast(err.message, true));
  });
  $("#btn-nc-art")?.addEventListener("click", () => {
    abrirNcParcial(id).catch((err) => toast(err.message, true));
  });
}

async function vistaReciboCliente(id) {
  setNav("deudas");
  const data = await api("/api/caja/cobros/" + id + "/imprimir");
  const cobro = data.cobro || {};
  const cfg = data.empresa || {};
  const apps = data.aplicaciones || [];
  const nro = cobro.numero_txt || ("0001-" + String(cobro.id).padStart(8, "0"));
  const nomArchivo = `Recibo_${nro}`;
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn copper" id="btn-print-rc">🖨 Imprimir / Guardar PDF</button>
      <button type="button" class="btn secondary" id="btn-dl-rc">⬇ Descargar PDF</button>
      <a class="btn secondary" href="#/deudas?cliente_id=${cobro.cliente_id}">Volver a la cuenta</a>
      <a class="btn ghost" href="#/deudas?recibo=1">Otro recibo</a>
    </div>
    ${htmlDocGn({
      artId: "art-recibo-print",
      cfg,
      tipo: "recibo",
      modo: "recibo",
      titulo: "RECIBO",
      numero: nro,
      fechaTxt: fmtFecha(cobro.fecha),
      cliente: {
        nombre: cobro.cliente_nombre,
        codigo: cobro.cliente_codigo,
        cuit: cobro.cliente_cuit,
        direccion: cobro.cliente_direccion,
        localidad: cobro.cliente_localidad,
        provincia: cobro.cliente_provincia,
        telefono: cobro.cliente_telefono,
        factura_tipo: cobro.cliente_factura_tipo,
        rubro: cobro.cliente_rubro || "",
      },
      total: cobro.total,
      medio: cobro.medio_pago,
      vendedor: cobro.usuario_nombre,
      recibo: {
        imputaciones: apps,
        medioLabel: etiquetaMedio(cobro.medio_pago),
        obs: cobro.observaciones || "",
      },
    })}
    <p class="lead no-print">Para PDF: <b>Imprimir</b> → «Guardar como PDF». Márgenes: <b>Predeterminados</b>.</p>`;
  $("#btn-print-rc").onclick = () => imprimirDocumentoGn();
  $("#btn-dl-rc").onclick = () => descargarArticuloPrint("#art-recibo-print", nomArchivo);
}

async function vistaReciboPago(id) {
  setNav("compras-cuenta");
  const data = await api("/api/compras/pagos/" + id);
  const pago = data.pago || {};
  const cfg = data.empresa || {};
  const ch = data.cheque;
  const lineas = membreteLineas(cfg);
  app().innerHTML = `
    <div class="toolbar no-print">
      <button type="button" class="btn" id="btn-print-recibo">Imprimir recibo</button>
      <a class="btn secondary" href="#/compras/cuenta/${pago.proveedor_id}">Volver a la cuenta</a>
      <a class="btn ghost" href="#/compras/historial">Historial</a>
    </div>
    <article class="recibo">
      <div class="recibo-top">
        <div>
          <h2>${esc(cfg.empresa || "Gasonor SRL")}</h2>
          ${lineas.map((l) => `<p>${esc(l)}</p>`).join("")}
        </div>
        <div class="recibo-num">
          <span>RECIBO DE PAGO</span>
          <strong>${esc(pago.numero || "")}</strong>
          <p>${fmtFecha(pago.fecha)}</p>
        </div>
      </div>
      <p>Dejamos constancia del pago efectuado a <strong>${esc(pago.proveedor_nombre || "")}</strong>${pago.proveedor_cuit ? ", CUIT " + esc(pago.proveedor_cuit) : ""}${pago.proveedor_direccion ? ", " + esc(pago.proveedor_direccion) : ""}.</p>
      <table>
        <tr><td>Concepto</td><td>Pago a cuenta corriente de proveedor</td></tr>
        <tr><td>Medio</td><td>${esc(medioPagoLabel(pago.medio))}</td></tr>
        ${ch ? `<tr><td>Cheque</td><td>${esc(ch.tipo === "echeq" ? "ECHEQ" : "Cheque")} Nº ${esc(ch.numero || "")}${ch.banco ? " · " + esc(ch.banco) : ""}${ch.librador ? " · librador " + esc(ch.librador) : ""}${ch.fecha_pago ? " · pago " + fmtFecha(ch.fecha_pago) : ""}</td></tr>` : ""}
        <tr><td>Importe</td><td><strong>${money(pago.importe || 0)}</strong></td></tr>
        ${pago.observaciones ? `<tr><td>Nota</td><td>${esc(pago.observaciones)}</td></tr>` : ""}
        <tr><td>Saldo de la cuenta</td><td>${money(data.deuda || 0)}</td></tr>
      </table>
      <p>Emitido por ${esc(pago.usuario_nombre || "")}.</p>
      <div class="firmas">
        <div>Entregó<br>${esc(cfg.empresa || "")}</div>
        <div>Recibió<br>${esc(pago.proveedor_nombre || "")}</div>
      </div>
    </article>`;
  $("#btn-print-recibo").onclick = () => imprimirDocumentoGn();
}

async function vistaEmpleados(params) {
  setNav("empleados");
  const q = params.get("q") || "";
  const data = await api("/api/empleados" + (q ? "?q=" + encodeURIComponent(q) : ""));
  const rows = data.empleados || [];
  app().innerHTML = `
    <h1>Empleados</h1>
    <p class="lead">Ficha, notas, deudas que tenemos con ellos y control de horario.</p>
    <div class="toolbar">
      <div class="field" style="flex:1"><label>Buscar</label><input id="emp-q" value="${esc(q)}" placeholder="Nombre, DNI o puesto"></div>
      <button type="button" class="btn secondary" id="emp-buscar">Buscar</button>
      <a class="btn copper" href="#/empleados/nuevo">Cargar empleado</a>
    </div>
    <div class="card"><small>Deuda con empleados</small><div class="n" style="font-size:1.5rem">${money(data.deuda_total || 0)}</div></div>
    <div class="card table-wrap" style="margin-top:12px">
      <table>
        <thead><tr><th>Nombre</th><th>Puesto</th><th>Teléfono</th><th>Saldo</th><th></th></tr></thead>
        <tbody>
          ${rows.map((e) => `
            <tr>
              <td><strong>${esc(e.nombre_completo)}</strong>${e.dni ? `<br><small>DNI ${esc(e.dni)}</small>` : ""}</td>
              <td>${esc(e.puesto || "—")}</td>
              <td>${esc(e.telefono || "—")}</td>
              <td class="mono">${money(e.saldo || 0)}</td>
              <td><a class="btn" href="#/empleados/${e.id}">Abrir</a></td>
            </tr>`).join("") || `<tr><td colspan="5" class="empty">Todavía no hay empleados.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#emp-buscar").onclick = () => {
    const term = $("#emp-q").value.trim();
    location.hash = "#/empleados" + (term ? "?q=" + encodeURIComponent(term) : "");
  };
}

async function vistaEmpleadoNuevo() {
  setNav("empleados");
  app().innerHTML = `
    <p><a href="#/empleados">← Empleados</a></p>
    <h1>Cargar empleado</h1>
    <div class="card">
      <form id="form-emp" class="grid form">
        <div class="field"><label>Nombre</label><input name="nombre" required></div>
        <div class="field"><label>Apellido</label><input name="apellido"></div>
        <div class="field"><label>DNI</label><input name="dni"></div>
        <div class="field"><label>CUIL</label><input name="cuil"></div>
        <div class="field"><label>Teléfono</label><input name="telefono"></div>
        <div class="field"><label>Puesto</label><input name="puesto"></div>
        <div class="field"><label>Fecha de ingreso</label><input name="fecha_ingreso" type="date"></div>
        <div class="field full"><label>Dirección</label><input name="direccion"></div>
        <div class="field full"><label>Notas</label><textarea name="notas" rows="3"></textarea></div>
        <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
      </form>
    </div>`;
  $("#form-emp").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/api/empleados", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
      toast("Empleado cargado");
      location.hash = "#/empleados/" + r.empleado.id;
    } catch (err) { toast(err.message, true); }
  };
}

async function vistaEmpleadoFicha(id, params) {
  setNav("empleados");
  const tab = params.get("tab") || "datos";
  const data = await api("/api/empleados/" + id);
  const e = data.empleado;
  const movs = data.movimientos || [];
  const hors = data.horarios || [];
  const total = data.saldo || 0;
  app().innerHTML = `
    <p><a href="#/empleados">← Empleados</a></p>
    <h1>${esc(e.nombre_completo)}</h1>
    <p class="lead">${esc(e.puesto || "Sin puesto")}${e.dni ? " · DNI " + esc(e.dni) : ""} · saldo ${money(total)}</p>
    <div class="tabs">
      <a class="btn ${tab === "datos" ? "" : "secondary"}" href="#/empleados/${id}?tab=datos">Datos y notas</a>
      <a class="btn ${tab === "cuenta" ? "" : "secondary"}" href="#/empleados/${id}?tab=cuenta">Deudas y pagos</a>
      <a class="btn ${tab === "horario" ? "" : "secondary"}" href="#/empleados/${id}?tab=horario">Horario</a>
    </div>
    ${tab === "datos" ? `
      <div class="card">
        <form id="form-emp-edit" class="grid form">
          <div class="field"><label>Nombre</label><input name="nombre" value="${esc(e.nombre || "")}" required></div>
          <div class="field"><label>Apellido</label><input name="apellido" value="${esc(e.apellido || "")}"></div>
          <div class="field"><label>DNI</label><input name="dni" value="${esc(e.dni || "")}"></div>
          <div class="field"><label>CUIL</label><input name="cuil" value="${esc(e.cuil || "")}"></div>
          <div class="field"><label>Teléfono</label><input name="telefono" value="${esc(e.telefono || "")}"></div>
          <div class="field"><label>Puesto</label><input name="puesto" value="${esc(e.puesto || "")}"></div>
          <div class="field"><label>Fecha de ingreso</label><input name="fecha_ingreso" type="date" value="${esc(e.fecha_ingreso || "")}"></div>
          <div class="field full"><label>Dirección</label><input name="direccion" value="${esc(e.direccion || "")}"></div>
          <div class="field full"><label>Notas</label><textarea name="notas" rows="4">${esc(e.notas || "")}</textarea></div>
          <div class="field full"><button class="btn copper" type="submit">Guardar ficha</button></div>
        </form>
      </div>
    ` : ""}
    ${tab === "cuenta" ? `
      <div class="card">
        <h3 style="margin-top:0">Cargar deuda o pago</h3>
        <p class="lead">Debe: lo que le debemos. Haber: lo que le pagamos. El subtotal es el saldo después de cada línea.</p>
        <form id="form-emp-mov" class="grid form">
          <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}"></div>
          <div class="field" style="grid-column: span 1"><label>Concepto</label><input name="concepto" required placeholder="Adelanto, sueldo, pago…"></div>
          <div class="field"><label>Debe</label><input name="debe" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label>Haber</label><input name="haber" inputmode="decimal" placeholder="0"></div>
          <div class="field full"><button class="btn copper" type="submit">Agregar</button></div>
        </form>
      </div>
      <div class="card table-wrap" style="margin-top:12px">
        <table>
          <thead><tr><th>Fecha</th><th>Concepto</th><th>Debe</th><th>Haber</th><th>Subtotal</th><th></th></tr></thead>
          <tbody>
            ${movs.map((m) => `
              <tr>
                <td class="mono">${esc(fmtFecha(m.fecha))}</td>
                <td>${esc(m.concepto)}</td>
                <td class="mono">${Number(m.debe) ? money(m.debe) : ""}</td>
                <td class="mono">${Number(m.haber) ? money(m.haber) : ""}</td>
                <td class="mono"><strong>${money(m.subtotal)}</strong></td>
                <td><button type="button" class="btn ghost" data-del-mov="${m.id}">Quitar</button></td>
              </tr>`).join("") || `<tr><td colspan="6" class="empty">Sin movimientos.</td></tr>`}
            ${movs.length ? `<tr><td colspan="4"></td><td class="mono"><strong>Total ${money(total)}</strong></td><td></td></tr>` : ""}
          </tbody>
        </table>
      </div>
    ` : ""}
    ${tab === "horario" ? `
      <div class="card">
        <h3 style="margin-top:0">Cargar entrada y salida</h3>
        <form id="form-emp-hor" class="grid form">
          <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
          <div class="field"><label>Entrada</label><input name="hora_entrada" type="time"></div>
          <div class="field"><label>Salida</label><input name="hora_salida" type="time"></div>
          <div class="field full"><label>Observaciones</label><input name="observaciones" placeholder="Falta, extra, llegada tarde…"></div>
          <div class="field full"><button class="btn copper" type="submit">Guardar horario</button></div>
        </form>
      </div>
      <div class="card table-wrap" style="margin-top:12px">
        <table>
          <thead><tr><th>Fecha</th><th>Entrada</th><th>Salida</th><th>Notas</th><th></th></tr></thead>
          <tbody>
            ${hors.map((h) => `
              <tr>
                <td class="mono">${esc(fmtFecha(h.fecha))}</td>
                <td class="mono">${esc(h.hora_entrada || "—")}</td>
                <td class="mono">${esc(h.hora_salida || "—")}</td>
                <td>${esc(h.observaciones || "")}</td>
                <td><button type="button" class="btn ghost" data-del-hor="${h.id}">Quitar</button></td>
              </tr>`).join("") || `<tr><td colspan="5" class="empty">Sin horarios cargados.</td></tr>`}
          </tbody>
        </table>
      </div>
    ` : ""}`;
  $("#form-emp-edit") && ($("#form-emp-edit").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/empleados/" + id, { method: "PUT", body: Object.fromEntries(new FormData(ev.target)) });
      toast("Ficha guardada");
      route();
    } catch (err) { toast(err.message, true); }
  });
  $("#form-emp-mov") && ($("#form-emp-mov").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/empleados/" + id + "/movimientos", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) });
      toast("Movimiento cargado");
      location.hash = "#/empleados/" + id + "?tab=cuenta";
      route();
    } catch (err) { toast(err.message, true); }
  });
  $("#form-emp-hor") && ($("#form-emp-hor").onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      await api("/api/empleados/" + id + "/horarios", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) });
      toast("Horario cargado");
      location.hash = "#/empleados/" + id + "?tab=horario";
      route();
    } catch (err) { toast(err.message, true); }
  });
  document.querySelectorAll("[data-del-mov]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/empleados/" + id + "/movimientos/" + b.dataset.delMov, { method: "DELETE" });
        toast("Línea quitada");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  document.querySelectorAll("[data-del-hor]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/empleados/" + id + "/horarios/" + b.dataset.delHor, { method: "DELETE" });
        toast("Horario quitado");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

function mesCalendarioLabel(mes) {
  const [y, m] = String(mes || "").split("-").map(Number);
  const nombres = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  if (!y || !m) return mes || "";
  return `${nombres[m - 1]} ${y}`;
}

function shiftMes(mes, delta) {
  const [y, m] = String(mes).split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

async function vistaCalendario(params) {
  setNav("calendario");
  const mes = params.get("mes") || hoyInput().slice(0, 7);
  const diaSel = params.get("dia") || "";
  const data = await api("/api/prospeccion/calendario?mes=" + encodeURIComponent(mes));
  const porDia = data.por_dia || {};
  const [anio, mesN] = mes.split("-").map(Number);
  const primero = new Date(anio, mesN - 1, 1);
  const diasMes = new Date(anio, mesN, 0).getDate();
  const offset = (primero.getDay() + 6) % 7;
  const celdas = [];
  for (let i = 0; i < offset; i++) celdas.push(`<div class="cal-cell vacia"></div>`);
  for (let d = 1; d <= diasMes; d++) {
    const fecha = `${mes}-${String(d).padStart(2, "0")}`;
    const evs = porDia[fecha] || [];
    const esHoy = fecha === data.hoy;
    const sel = fecha === diaSel;
    const vencidas = evs.filter((e) => e.vencida).length;
    celdas.push(`
      <button type="button" class="cal-cell ${esHoy ? "hoy" : ""} ${sel ? "sel" : ""} ${vencidas ? "alerta" : ""}" data-dia="${fecha}">
        <span class="cal-num">${d}</span>
        ${evs.length ? `<span class="cal-n">${evs.length}</span>` : ""}
        ${evs.slice(0, 2).map((e) => `<span class="cal-chip ${e.tarea_estado === "hecha" ? "hecha" : e.vencida ? "vencida" : ""}">${esc((e.proxima_hora || "").slice(0, 5))} ${esc((e.quien || "").split(" ")[0] || e.clase)}</span>`).join("")}
      </button>`);
  }
  const listaDia = diaSel ? (porDia[diaSel] || []) : (data.eventos || []).filter((e) => e.tarea_estado === "pendiente").slice(0, 12);
  app().innerHTML = `
    <h1>Calendario</h1>
    <p class="lead">Actividades de prospección y seguimiento. Pendientes este mes: ${data.pendientes || 0} · hechas: ${data.hechas || 0}.</p>
    <div class="toolbar">
      <a class="btn ghost" href="#/calendario?mes=${shiftMes(mes, -1)}">← Mes anterior</a>
      <strong style="min-width:140px;text-align:center">${esc(mesCalendarioLabel(mes))}</strong>
      <a class="btn ghost" href="#/calendario?mes=${shiftMes(mes, 1)}">Mes siguiente →</a>
      <button type="button" class="btn copper" id="btn-cal-nueva">+ Asignar actividad</button>
      <a class="btn secondary" href="#/prospeccion">Prospección</a>
    </div>
    <div class="cal-grid">
      ${["Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"].map((d) => `<div class="cal-head">${d}</div>`).join("")}
      ${celdas.join("")}
    </div>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">${diaSel ? "Actividades del " + esc(fmtFecha(diaSel)) : "Próximas pendientes"}</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Cuándo</th><th>Quién</th><th>Tipo</th><th>Qué hacer</th><th></th></tr></thead>
          <tbody>
            ${listaDia.map((a) => `
              <tr class="${a.vencida ? "fila-sin-novedad" : ""}">
                <td class="mono">${esc(fmtFecha(a.proxima_fecha))} ${esc(a.proxima_hora || "")}</td>
                <td>${esc(a.quien)}${a.lugar_mostrar ? `<br><small>${esc(a.lugar_mostrar)}</small>` : ""}</td>
                <td>${esc(a.clase)}</td>
                <td>${esc(a.proxima_detalle || a.detalle || "")}</td>
                <td class="actions">
                  ${a.tarea_estado === "pendiente" ? `<button type="button" class="btn ghost" data-cal-hecha="${a.id}">Hecha</button>` : `<span class="badge badge-okfact">Hecha</span>`}
                  <a class="btn secondary" href="#/${a.cliente_id ? "clientes/" + a.cliente_id + "?tab=prospeccion" : "prospeccion?prospecto_id=" + a.prospecto_id}">Abrir</a>
                </td>
              </tr>`).join("") || `<tr><td colspan="5" class="empty">${diaSel ? "No hay actividades ese día." : "No hay pendientes."}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  app().querySelectorAll("[data-dia]").forEach((b) => {
    b.onclick = () => { location.hash = "#/calendario?mes=" + mes + "&dia=" + b.dataset.dia; };
  });
  app().querySelectorAll("[data-cal-hecha]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/prospeccion/notas/" + b.dataset.calHecha, { method: "PUT", body: { tarea_estado: "hecha" } });
        toast("Actividad marcada como hecha");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#btn-cal-nueva").onclick = () => {
    abrirModal(`
      <h2>Asignar actividad</h2>
      <form id="form-cal" class="grid form">
        <div class="field"><label>Fecha</label><input name="proxima_fecha" type="date" value="${esc(diaSel || hoyInput())}" required></div>
        <div class="field"><label>Hora</label><input name="proxima_hora" type="time"></div>
        <div class="field"><label>Tipo</label>
          <select name="clase">
            <option value="visita">Visita</option>
            <option value="llamada">Llamada</option>
            <option value="tarea">Tarea</option>
            <option value="nota">Nota</option>
          </select>
        </div>
        <div class="field full"><label>Qué hay que hacer</label><input name="detalle" required placeholder="Visitar, llamar, pasar a ofrecer…"></div>
        <div class="field full"><label>Lugar</label><input name="lugar" placeholder="Dirección o referencia"></div>
        <div class="field full"><label>Buscar cliente (opcional)</label>
          <input id="cal-cli-q" placeholder="Código o nombre">
          <input type="hidden" name="cliente_id" id="cal-cli-id">
          <div id="cal-cli-res" class="cant-rapida clientes-rapidos"></div>
        </div>
        <div class="field full"><button class="btn copper" type="submit">Guardar en el calendario</button></div>
      </form>`);
    const q = $("#cal-cli-q");
    let t;
    q.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const s = q.value.trim();
        const box = $("#cal-cli-res");
        if (s.length < 1) { box.innerHTML = ""; return; }
        const res = await api("/api/clientes?q=" + encodeURIComponent(s));
        box.innerHTML = (res.clientes || []).slice(0, 6).map((c) =>
          `<button type="button" class="btn big-soft" data-cid="${c.id}" data-nom="${esc(c.nombre)}">${c.codigo ? esc(c.codigo) + " · " : ""}${esc(c.nombre)}</button>`
        ).join("") || `<p class="empty">Sin clientes</p>`;
        box.querySelectorAll("[data-cid]").forEach((b) => {
          b.onclick = () => {
            $("#cal-cli-id").value = b.dataset.cid;
            q.value = b.dataset.nom;
            box.innerHTML = "";
          };
        });
      }, 220);
    };
    $("#form-cal").onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      if (!body.cliente_id) delete body.cliente_id;
      try {
        await api("/api/prospeccion/calendario", { method: "POST", body });
        cerrarModal();
        toast("Actividad asignada");
        location.hash = "#/calendario?mes=" + String(body.proxima_fecha || mes).slice(0, 7) + "&dia=" + (body.proxima_fecha || "");
      } catch (err) { toast(err.message, true); }
    };
  };
}

async function vistaProspeccion(params) {
  const clienteId = params.get("cliente_id");
  const prospectoId = params.get("prospecto_id");
  if (clienteId || prospectoId) return vistaProspeccionFicha(params);
  const data = await api("/api/prospeccion");
  const tab = params.get("tab") || "agenda";
  setNav(tab === "postulaciones" ? "postulaciones" : "prospeccion");
  if (tab === "postulaciones" && params.get("postulacion")) return vistaTrabajoCandidato(params.get("postulacion"));
  const estadoPost = ESTADOS_TRABAJO.some((x) => x[0] === params.get("estado")) ? params.get("estado") : "";
  let empleo = null;
  if (tab === "postulaciones") {
    empleo = await api("/api/empleo/admin" + (estadoPost ? "?estado=" + encodeURIComponent(estadoPost) : ""));
  }
  const fila = (frio, html) => `<tr class="${frio ? "fila-sin-novedad" : ""}">${html}</tr>`;
  const txtDias = (n, suf = "d") => (n == null ? "—" : `${n}${suf}`);
  const agenda = (data.agenda || []).map((a) => fila(a.vencida, `
    <td class="mono">${esc(fmtFecha(a.proxima_fecha))} ${esc(a.proxima_hora || "")}</td>
    <td class="mono">${a.vencida ? `<span class="badge badge-deuda-vencida">${txtDias(a.dias_atraso)} atraso</span>` : `<span class="badge">Al día</span>`}</td>
    <td><strong>${esc(a.cliente_asignado || a.quien || "—")}</strong>${a.lugar_mostrar ? `<br><small>${esc(a.lugar_mostrar)}</small>` : ""}</td>
    <td>${esc(a.clase || "")}<br><small>${esc(a.proxima_detalle || a.detalle || "")}</small></td>
    <td class="mono">${a.dias_ultimo == null ? "Sin contacto" : txtDias(a.dias_ultimo) + " sin novedad"}</td>
    <td>
      <button type="button" class="btn ghost" data-pros="hecha" data-id="${a.id}">Hecha</button>
      <a class="btn secondary" href="#/prospeccion?${a.prospecto_id ? "prospecto_id=" + a.prospecto_id : "cliente_id=" + a.cliente_id}">Abrir</a>
    </td>`)).join("") || `<tr><td colspan="6" class="empty">No hay actividades pendientes.</td></tr>`;
  const prospectos = (data.prospectos || []).map((p) => fila(p.frio, `
    <td>${esc(p.nombre)}${p.lugar ? `<br><small>${esc(p.lugar)}</small>` : ""}</td>
    <td>${esc(p.telefono || "—")}</td>
    <td class="mono">${p.ultimo ? esc(fmtFecha(p.ultimo)) : "Nunca"}</td>
    <td class="mono">${p.dias == null ? "—" : txtDias(p.dias)}</td>
    <td>${esc(p.ultimo_detalle || p.notas || "")}</td>
    <td><a class="btn secondary" href="#/prospeccion?prospecto_id=${p.id}">Abrir</a></td>`)).join("") || `<tr><td colspan="6" class="empty">No hay prospectos. Cargá el primero.</td></tr>`;
  const seguidos = (data.seguidos || []).map((p) => fila(p.frio, `
    <td class="mono">${esc(p.codigo || "—")}</td>
    <td>${esc(p.nombre)}</td>
    <td class="mono">${p.ultimo ? esc(fmtFecha(p.ultimo)) : "Nunca"}</td>
    <td class="mono">${p.dias == null ? "Sin contacto" : txtDias(p.dias)}</td>
    <td>${esc(p.ultimo_detalle || "")}</td>
    <td><a class="btn secondary" href="#/prospeccion?cliente_id=${p.id}">Abrir</a></td>`)).join("") || `<tr><td colspan="6" class="empty">Todavía no hay clientes con seguimiento. Activá el tilde en la ficha del cliente.</td></tr>`;
  const dejaron = (data.dejaron || []).map((p) => fila(true, `
    <td class="mono">${esc(p.codigo || "—")}</td>
    <td>${esc(p.nombre)}<br><small>${esc(p.direccion || "")}</small></td>
    <td>${money(p.anterior)}</td>
    <td class="mono">${esc(fmtFecha(p.ultima_compra))}</td>
    <td><a class="btn secondary" href="#/prospeccion?cliente_id=${p.id}">Seguir</a></td>`)).join("") || `<tr><td colspan="5" class="empty">No hay clientes de buen consumo que hayan dejado de comprar en el último mes.</td></tr>`;
  app().innerHTML = `
    <h1>Prospección</h1>
    <p class="lead">Prospectos aparte de los clientes. En rojo: sin novedades hace ${data.dias_frio || 21} días, o una visita vencida. Las visitas y llamados se agendan en el calendario.</p>
    <div class="toolbar">
      <button class="btn copper" type="button" id="btn-nuevo-pros">+ Nuevo prospecto</button>
      <a class="btn secondary" href="#/calendario">Calendario</a>
      <div class="field" style="flex:1"><label>Buscar cliente para seguir</label><input id="pros-cli" placeholder="Código o nombre"></div>
    </div>
    <div id="pros-cli-res" class="cant-rapida clientes-rapidos"></div>
    <div class="tabs">
      <button data-tab="agenda" class="${tab === "agenda" ? "active" : ""}">Agenda (${(data.agenda || []).length})</button>
      <button data-tab="prospectos" class="${tab === "prospectos" ? "active" : ""}">Prospectos (${(data.prospectos || []).length})</button>
      <button data-tab="postulaciones" class="${tab === "postulaciones" ? "active" : ""}">Postulaciones</button>
      <button data-tab="clientes" class="${tab === "clientes" ? "active" : ""}">Clientes en seguimiento</button>
      <button data-tab="dejaron" class="${tab === "dejaron" ? "active" : ""}">Dejaron de comprar (${(data.dejaron || []).length})</button>
    </div>
    ${tab === "postulaciones" ? htmlPostulaciones(empleo, estadoPost) : `<div class="card table-wrap">
      ${tab === "agenda" ? `<table><thead><tr><th>Cuándo</th><th>Atraso</th><th>Cliente / prospecto</th><th>Actividad</th><th>Último contacto</th><th></th></tr></thead><tbody>${agenda}</tbody></table>` : ""}
      ${tab === "prospectos" ? `<table><thead><tr><th>Prospecto / lugar</th><th>Teléfono</th><th>Último contacto</th><th>Días</th><th>Nota</th><th></th></tr></thead><tbody>${prospectos}</tbody></table>` : ""}
      ${tab === "clientes" ? `<table><thead><tr><th>Código</th><th>Cliente</th><th>Último contacto</th><th>Días sin novedad</th><th>Nota</th><th></th></tr></thead><tbody>${seguidos}</tbody></table>` : ""}
      ${tab === "dejaron" ? `<table><thead><tr><th>Código</th><th>Cliente</th><th>Compró antes</th><th>Última compra</th><th></th></tr></thead><tbody>${dejaron}</tbody></table>` : ""}
    </div>`}`;
  app().querySelectorAll("[data-tab]").forEach((b) => {
    b.onclick = () => { location.hash = "#/prospeccion?tab=" + b.dataset.tab; };
  });
  if (tab === "postulaciones") vincularTrabajoPagina();
  app().querySelectorAll("[data-pros='hecha']").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/prospeccion/notas/" + b.dataset.id, { method: "PUT", body: { tarea_estado: "hecha" } });
        toast("Actividad hecha");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#btn-nuevo-pros").onclick = () => {
    abrirModal(`
      <h2>Nuevo prospecto</h2>
      <form id="form-pros" class="grid form">
        <div class="field full"><label>Nombre</label><input name="nombre" required></div>
        <div class="field"><label>Teléfono</label><input name="telefono"></div>
        <div class="field"><label>CUIT</label><input name="cuit"></div>
        <div class="field full"><label>Lugar para visitar</label><input name="lugar" placeholder="Dirección o referencia"></div>
        <div class="field full"><label>Dirección</label><input name="direccion"></div>
        <div class="field"><label>Localidad</label><input name="localidad"></div>
        <div class="field"><label>Rubro</label><input name="rubro"></div>
        <div class="field full"><label>Nota</label><input name="notas"></div>
        <div class="field full"><button class="btn copper" type="submit">Guardar</button></div>
      </form>`);
    $("#form-pros").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await api("/api/prospeccion/prospectos", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
        cerrarModal();
        location.hash = "#/prospeccion?prospecto_id=" + r.prospecto.id;
      } catch (err) { toast(err.message, true); }
    };
  };
  const q = $("#pros-cli");
  let timer;
  q.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const s = q.value.trim();
      const box = $("#pros-cli-res");
      if (s.length < 1) { box.innerHTML = ""; return; }
      const res = await api("/api/clientes?q=" + encodeURIComponent(s));
      box.innerHTML = (res.clientes || []).slice(0, 8).map((c) =>
        `<a class="btn big-soft" href="#/prospeccion?cliente_id=${c.id}">${c.codigo ? esc(c.codigo) + " · " : ""}${esc(c.nombre)}</a>`
      ).join("") || `<p class="empty">Sin clientes con ese dato.</p>`;
    }, 220);
  };
}

async function vistaProspeccionFicha(params) {
  setNav("prospeccion");
  const clienteId = params.get("cliente_id");
  const prospectoId = params.get("prospecto_id");
  const qs = clienteId ? "cliente_id=" + clienteId : "prospecto_id=" + prospectoId;
  const data = await api("/api/prospeccion/ficha?" + qs);
  const e = data.entidad || {};
  const frio = data.frio;
  app().innerHTML = `
    <p><a href="#/prospeccion">← Prospección</a></p>
    <h1 class="${frio ? "titulo-frio" : ""}">${esc(e.nombre)}</h1>
    <p class="lead">
      ${e.tipo === "cliente" ? "Cliente" : "Prospecto"}
      ${e.codigo ? " · código " + esc(e.codigo) : ""}
      ${e.telefono ? " · " + esc(e.telefono) : ""}
      ${e.cuit ? " · CUIT " + esc(e.cuit) : ""}
      <br>${esc(e.lugar || e.direccion || "Sin lugar cargado")}
      ${frio ? ` · <strong>sin novedades${data.dias != null ? " hace " + data.dias + " días" : ""}</strong>` : ""}
    </p>
    <div class="card">
      <h3 style="margin-top:0">Nuevo contacto</h3>
      <form id="form-nota" class="grid form">
        <div class="field"><label>Tipo</label>
          <select name="clase">
            <option value="llamada">Llamada</option>
            <option value="visita">Visita</option>
            <option value="nota">Nota</option>
            <option value="tarea">Tarea</option>
          </select>
        </div>
        <div class="field"><label>Fecha</label><input name="fecha" type="date" value="${hoyInput()}"></div>
        <div class="field full"><label>Qué pasó</label><input name="detalle" required placeholder="Lo que se habló o se vio"></div>
        <div class="field full"><label>Lugar</label><input name="lugar" value="${esc(e.lugar || e.direccion || "")}"></div>
        <div class="field"><label>Próximo contacto</label><input name="proxima_fecha" type="date"></div>
        <div class="field"><label>Hora</label><input name="proxima_hora" type="time"></div>
        <div class="field full"><label>Qué hay que hacer</label><input name="proxima_detalle" placeholder="Volver a llamar, pasar a ver…"></div>
        <div class="field full"><button class="btn copper" type="submit">Guardar seguimiento</button></div>
      </form>
    </div>
    ${e.tipo === "prospecto" && e.estado === "activo" ? `<div class="toolbar"><button class="btn secondary" type="button" id="btn-a-cliente">Pasar a cliente</button><button class="btn ghost" type="button" id="btn-descartar">Descartar</button></div>` : ""}
    <div class="card table-wrap">
      <h3>Contactos</h3>
      <table>
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Detalle</th><th>Próximo</th></tr></thead>
        <tbody>
          ${(data.notas || []).map((n) => `
            <tr class="${n.tarea_estado === "pendiente" && n.proxima_fecha && n.proxima_fecha < hoyInput() ? "fila-sin-novedad" : ""}">
              <td class="mono">${esc(fmtFecha(n.fecha))} ${esc(n.hora || "")}</td>
              <td>${esc(n.clase)}${n.lugar ? `<br><small>${esc(n.lugar)}</small>` : ""}</td>
              <td>${esc(n.detalle)}</td>
              <td>${n.proxima_fecha ? esc(fmtFecha(n.proxima_fecha)) + " " + esc(n.proxima_detalle || "") + (n.tarea_estado === "hecha" ? " · hecha" : "") : "—"}</td>
            </tr>`).join("") || `<tr><td colspan="4" class="empty">Todavía no hay contactos.</td></tr>`}
        </tbody>
      </table>
    </div>`;
  $("#form-nota").onsubmit = async (ev) => {
    ev.preventDefault();
    const body = Object.fromEntries(new FormData(ev.target));
    if (clienteId) body.cliente_id = Number(clienteId);
    if (prospectoId) body.prospecto_id = Number(prospectoId);
    try {
      await api("/api/prospeccion/notas", { method: "POST", body });
      toast("Seguimiento guardado");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#btn-a-cliente")?.addEventListener("click", async () => {
    try {
      const r = await api("/api/prospeccion/prospectos/" + prospectoId + "/a-cliente", { method: "POST", body: {} });
      toast("Pasó a cliente");
      location.hash = "#/clientes/" + r.cliente_id;
    } catch (err) { toast(err.message, true); }
  });
  $("#btn-descartar")?.addEventListener("click", async () => {
    try {
      await api("/api/prospeccion/prospectos/" + prospectoId, { method: "PUT", body: { estado: "descartado" } });
      toast("Prospecto descartado");
      location.hash = "#/prospeccion?tab=prospectos";
    } catch (err) { toast(err.message, true); }
  });
}

const ESTADOS_TRABAJO = [
  ["inicial", "Fase inicial"],
  ["visto", "Vistos"],
  ["seleccionado", "Seleccionados para trabajar"],
  ["borrado", "Borrados"],
];

function etiquetaEstadoTrabajo(estado) {
  return (ESTADOS_TRABAJO.find((x) => x[0] === estado) || ["", estado || ""])[1];
}

async function vistaTrabajos(params) {
  const id = params.get("id") || params.get("postulacion") || "";
  const estado = params.get("estado") || "";
  location.hash = "#/prospeccion?tab=postulaciones" + (id ? "&postulacion=" + id : "") + (estado ? "&estado=" + encodeURIComponent(estado) : "");
}

function htmlPostulaciones(data, estado) {
  const conteo = {};
  (data.conteos || []).forEach((c) => { conteo[c.estado] = Number(c.n || 0); });
  const totalVisibles = ESTADOS_TRABAJO.reduce((n, [k]) => n + (k === "borrado" ? 0 : (conteo[k] || 0)), 0);
  return `
    <p class="lead">Datos de quienes se postulan para trabajar. Abajo se cambia el texto de la página y las preguntas, de respuesta larga o de sí / no.</p>
    <p><a class="btn secondary" href="/trabajar" target="_blank" rel="noopener">Ver la página pública</a></p>
    ${htmlTrabajoCandidatos(data.candidatos || [], estado, conteo, totalVisibles)}
    ${htmlTrabajoPagina(data.pagina || {}, data.preguntas || [])}
  `;
}

function htmlTrabajoCandidatos(candidatos, estado, conteo, totalVisibles) {
  const chips = [
    ["", "En curso", totalVisibles],
    ...ESTADOS_TRABAJO.map(([k, label]) => [k, label, conteo[k] || 0]),
  ];
  const base = "#/prospeccion?tab=postulaciones";
  return `
    <div class="toolbar" style="flex-wrap:wrap;gap:8px;margin:12px 0">
      ${chips.map(([k, label, n]) => `<a class="btn ${estado === k ? "" : "secondary"}" href="${base}${k ? "&estado=" + esc(k) : ""}">${esc(label)} (${n})</a>`).join("")}
    </div>
    <div class="card table-wrap">
      <table>
        <thead><tr><th>Candidato</th><th>Teléfono</th><th>Estado</th><th>Ingreso</th><th>Seguimiento</th><th></th></tr></thead>
        <tbody>
          ${candidatos.map((c) => `<tr>
            <td><b>${esc(c.nombre)}</b><br><small>${esc(c.localidad || "")}</small></td>
            <td>${esc(c.telefono || "")}</td>
            <td>${esc(etiquetaEstadoTrabajo(c.estado))}</td>
            <td class="mono">${esc(fmtFecha(c.creado_en))}</td>
            <td>${c.ultimo_seguimiento ? esc(fmtFecha(c.ultimo_seguimiento)) + " · " + esc(c.notas) + " nota(s)" : "Sin notas"}</td>
            <td><a class="btn secondary" href="${base}&postulacion=${c.id}">Abrir</a></td>
          </tr>`).join("") || `<tr><td colspan="6" class="empty">Todavía no hay postulaciones.</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

function vincularTrabajoLista() {}

function htmlTrabajoPagina(p, preguntas) {
  return `
    <form id="form-empleo-pagina" class="card grid form" style="margin-top:14px">
      <div class="field full"><label>Mostrar la búsqueda en la web</label>
        <select name="activo"><option value="1" ${p.activo ? "selected" : ""}>Sí, se puede postular</option><option value="0" ${p.activo ? "" : "selected"}>No, ocultar el formulario</option></select>
      </div>
      <div class="field full"><label>Título</label><input name="titulo" value="${esc(p.titulo || "")}" required></div>
      <div class="field full"><label>Mensaje de bienvenida</label><textarea name="bienvenida" rows="4">${esc(p.bienvenida || "")}</textarea></div>
      <div class="field"><label>Puesto</label><input name="puesto" value="${esc(p.puesto || "")}" required></div>
      <div class="field"><label>Modalidad</label><input name="modalidad" value="${esc(p.modalidad || "")}"></div>
      <div class="field full"><label>Descripción del trabajo</label><textarea name="descripcion" rows="4">${esc(p.descripcion || "")}</textarea></div>
      <div class="field full"><label>Requisitos</label><textarea name="requisitos" rows="6">${esc(p.requisitos || "")}</textarea>
        <small class="lead">Una línea por requisito.</small></div>
      <div class="field full"><label>Texto de cierre, arriba del formulario</label><textarea name="cierre" rows="3">${esc(p.cierre || "")}</textarea></div>
      <div class="field full"><button class="btn" type="submit">Guardar la página</button></div>
    </form>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">Preguntas del candidato</h3>
      <p class="lead">Cada pregunta es de respuesta larga o de sí / no. Solo las activas se ven en la web.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Pregunta</th><th>Tipo</th><th>En la web</th><th></th></tr></thead>
          <tbody>
            ${preguntas.map((q) => `<tr>
              <td><input data-preg-texto="${q.id}" value="${esc(q.texto)}" style="width:100%"></td>
              <td><select data-preg-tipo="${q.id}">
                <option value="texto" ${q.tipo === "si_no" ? "" : "selected"}>Respuesta larga</option>
                <option value="si_no" ${q.tipo === "si_no" ? "selected" : ""}>Sí / no</option>
              </select></td>
              <td><select data-preg-activa="${q.id}">
                <option value="1" ${q.activa ? "selected" : ""}>Sí</option>
                <option value="0" ${q.activa ? "" : "selected"}>No</option>
              </select></td>
              <td class="toolbar">
                <button type="button" class="btn secondary" data-preg-guardar="${q.id}">Guardar</button>
                <button type="button" class="btn ghost" data-preg-borrar="${q.id}">Quitar</button>
              </td>
            </tr>`).join("") || `<tr><td colspan="4" class="empty">Todavía no hay preguntas.</td></tr>`}
          </tbody>
        </table>
      </div>
      <form id="form-empleo-pregunta" class="grid form" style="margin-top:16px">
        <div class="field full"><label>Nueva pregunta</label><input name="texto" required placeholder="Por ejemplo: ¿Tenés carnet de camión vigente?"></div>
        <div class="field"><label>Tipo de respuesta</label>
          <select name="tipo"><option value="texto">Respuesta larga</option><option value="si_no">Sí / no</option></select>
        </div>
        <div class="field"><label>&nbsp;</label><button class="btn" type="submit">Agregar pregunta</button></div>
      </form>
    </div>`;
}

function vincularTrabajoPagina() {
  $("#form-empleo-pagina").onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    body.activo = body.activo === "1";
    try {
      await api("/api/empleo/pagina", { method: "PUT", body });
      toast("Página guardada");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#form-empleo-pregunta").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/empleo/preguntas", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
      toast("Pregunta agregada");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#view").querySelectorAll("[data-preg-guardar]").forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.pregGuardar;
      try {
        await api("/api/empleo/preguntas/" + id, {
          method: "PUT",
          body: {
            texto: $("#view").querySelector(`[data-preg-texto="${id}"]`).value,
            tipo: $("#view").querySelector(`[data-preg-tipo="${id}"]`).value,
            activa: $("#view").querySelector(`[data-preg-activa="${id}"]`).value === "1",
          },
        });
        toast("Pregunta guardada");
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#view").querySelectorAll("[data-preg-borrar]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("¿Quitar esta pregunta de la página?")) return;
      try {
        await api("/api/empleo/preguntas/" + b.dataset.pregBorrar, { method: "DELETE" });
        toast("Pregunta quitada");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

async function vistaTrabajoCandidato(id) {
  setNav("postulaciones");
  const data = await api("/api/empleo/candidatos/" + id);
  const c = data.candidato;
  const respuestas = data.respuestas || [];
  const notas = data.seguimiento || [];
  $("#view").innerHTML = `
    <p class="crumb"><a href="#/prospeccion?tab=postulaciones">← Postulaciones</a> · ${esc(c.nombre)}</p>
    <div class="page-head">
      <div>
        <h1>${esc(c.nombre)}</h1>
        <p class="lead">${esc(c.telefono || "")}${c.email ? " · " + esc(c.email) : ""}${c.localidad ? " · " + esc(c.localidad) : ""} · Ingresó ${esc(fmtFecha(c.creado_en))}</p>
      </div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">Clasificación</h3>
      <p class="lead">Ahora está en <b>${esc(etiquetaEstadoTrabajo(c.estado))}</b>.</p>
      <div class="toolbar" style="flex-wrap:wrap;gap:8px">
        ${ESTADOS_TRABAJO.map(([k, label]) => `<button type="button" class="btn ${c.estado === k ? "" : "secondary"}" data-estado="${k}">${esc(label)}</button>`).join("")}
      </div>
    </div>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">Respuestas</h3>
      ${respuestas.map((r) => `<p><b>${esc(r.pregunta_texto)}</b><br>${esc(r.tipo === "si_no" ? (r.valor === "si" ? "Sí" : "No") : r.valor)}</p>`).join("") || `<p class="empty">Sin respuestas.</p>`}
    </div>
    <div class="card" style="margin-top:14px">
      <h3 style="margin-top:0">Seguimiento por día</h3>
      <form id="form-empleo-nota" class="grid form">
        <div class="field"><label>Día</label><input name="fecha" type="date" value="${hoyInput()}" required></div>
        <div class="field full"><label>Comentario</label><textarea name="comentario" rows="3" required placeholder="Qué se habló, si vino, si queda para otra fecha…"></textarea></div>
        <div class="field full"><button class="btn" type="submit">Guardar comentario</button></div>
      </form>
      <div class="table-wrap" style="margin-top:16px">
        <table>
          <thead><tr><th>Día</th><th>Comentario</th><th></th></tr></thead>
          <tbody>
            ${notas.map((n) => `<tr>
              <td class="mono">${esc(fmtFecha(n.fecha))}</td>
              <td>${esc(n.comentario)}</td>
              <td><button type="button" class="btn ghost" data-nota-borrar="${n.id}">Quitar</button></td>
            </tr>`).join("") || `<tr><td colspan="3" class="empty">Todavía no hay comentarios.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  $("#view").querySelectorAll("[data-estado]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/empleo/candidatos/" + id, { method: "PUT", body: { estado: b.dataset.estado } });
        toast("Clasificación guardada");
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
  $("#form-empleo-nota").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api("/api/empleo/candidatos/" + id + "/seguimiento", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
      toast("Comentario guardado");
      route();
    } catch (err) { toast(err.message, true); }
  };
  $("#view").querySelectorAll("[data-nota-borrar]").forEach((b) => {
    b.onclick = async () => {
      try {
        await api("/api/empleo/seguimiento/" + b.dataset.notaBorrar, { method: "DELETE" });
        route();
      } catch (err) { toast(err.message, true); }
    };
  });
}

let routeGen = 0;

async function route() {
  registrarPantallaParaVolver();
  const my = ++routeGen;
  const { path: pathHash } = parseHash();
  const seccionHash = (pathHash.split("/").filter(Boolean)[0] || "inicio");
  cargaUi.lock = true;
  clearTimeout(cargaUi.timer);
  cargaUi.timer = setTimeout(() => {
    if (cargaUi.lock && my === routeGen) {
      mostrarCarga(etiquetaCargaRuta(seccionHash), "Preparando la pantalla…", 8);
    }
  }, 140);
  try {
    if (state._repF4Handler) {
      document.removeEventListener("keydown", state._repF4Handler);
      state._repF4Handler = null;
    }
    if (window.GasonorScan && typeof GasonorScan.isRunning === "function" && GasonorScan.isRunning()) {
      const corte = GasonorScan.stop();
      await Promise.race([
        Promise.resolve(corte).catch(() => {}),
        new Promise((r) => setTimeout(r, 450)),
      ]);
    }
    if (my !== routeGen) return;
    if (!state.usuario) {
      mostrarLogin(true);
      cargaUi.lock = false;
      ocultarCarga();
      return;
    }
    mostrarLogin(false);
    if (app()) app().onclick = null;
    aplicarPermisos();
    seguirRepartidor();
    limpiarMapaReparto();
    const { path, params } = parseHash();
    const parts = path.split("/").filter(Boolean);
    const seccion = parts[0] || "inicio";
    if (my !== routeGen) return;
    if (rolActual() === "cobrador" && !["cobrar", "facturacion", "ventas", "facturar", "deudas", "cheques", "comprobante", "recibo-cliente", "venta", "caja", "ordenes-servicio", "envios"].includes(seccion)) {
      location.hash = "#/cobrar";
      return;
    }
    if (!esCelular() && rutaSoloCelular(seccion, parts)) {
      toast("Despacho y recepción se usan desde el celular");
      location.hash = rolActual() === "cobrador" ? "#/cobrar" : "#/inicio";
      return;
    }
    if (esCelular() && ((seccion === "planta" && parts[1] === "completar") || seccion === "compras")) {
      toast("Completar despachos y recepciones, y compras, se usan desde la PC");
      location.hash = "#/inicio";
      return;
    }
    if (rolActual() === "despacho") {
      const okPlanta = seccion === "planta" && (parts[1] === "despacho" || parts[1] === "recepcion");
      const okEnviosPlanta = seccion === "envios" && parts[1] === "planta";
      const okOs = seccion === "ordenes-servicio" || (seccion === "envios" && parts[1] === "servicio");
      if (seccion !== "inicio" && !okPlanta && !okEnviosPlanta && !okOs) {
        location.hash = "#/inicio";
        return;
      }
    }
    if (seccion === "cobrar") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaCobrar();
    }
    if (seccion === "facturar") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaFacturar(params);
    }
    if (seccion === "deudas") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaDeudas(params);
    }
    if (seccion === "compras") {
      if (!puede("admin")) return vistaInicio();
      if (parts[1] === "cuenta" && parts[2]) return vistaCompraCuenta(parts[2]);
      if (parts[1] === "cuenta") return vistaCompraCuentas(params);
      if (parts[1] === "pagos") {
        location.hash = "#/compras/cuenta?panel=pagos";
        return;
      }
      if (parts[1] === "historial") return vistaCompraHistorial(params);
      if (parts[1] === "recibo" && parts[2]) return vistaReciboPago(parts[2]);
      if (parts[1] === "ordenes") return vistaCompraOrdenes();
      if (parts[1] === "notas") {
        location.hash = "#/compras/historial";
        return;
      }
      if (parts[1] === "estadisticas") return vistaCompraEstadisticas(params);
      if (parts[1] === "factura") return vistaCompraFactura(params);
      return vistaComprasHub();
    }
    if (seccion === "cheques") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaCheques(params);
    }
    if (seccion === "facturacion" || seccion === "ventas") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      if (parts[1] === "factura") return vistaFacturar(params);
      if (parts[1] === "cae") return vistaAdminCae(params);
      if (parts[1] === "lote") return vistaImprimirLote(params);
      if (parts[1] === "cuentas") return vistaDeudas(params);
      if (parts[1] === "estadisticas") {
        const p = new URLSearchParams(params);
        if (!p.get("panel")) p.set("panel", "stats");
        return vistaFacturacion(p);
      }
      return vistaFacturacion(params);
    }
    if (seccion === "caja" && parts[1] === "config") {
      if (!puede("admin")) return vistaInicio();
      return vistaConfigCaja();
    }
    if (seccion === "comprobante" && parts[1] && parts[2] === "imprimir") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaComprobanteImprimir(parts[1]);
    }
    if (seccion === "venta" && parts[1] && parts[2] === "imprimir") {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaVentaImprimir(parts[1], params);
    }
    if (seccion === "recibo-cliente" && parts[1]) {
      if (rolActual() !== "admin" && rolActual() !== "cobrador") return vistaInicio();
      return vistaReciboCliente(parts[1]);
    }
    if (seccion === "inicio") return vistaInicio();
    if (seccion === "catalogo" && parts[1] === "inicio") {
      if (!puede("admin")) return vistaInicio();
      return vistaCatalogoInicio();
    }
    if (seccion === "catalogo" && parts[1] === "mantenimiento") {
      if (!puede("admin")) return vistaInicio();
      return vistaCatalogoMantenimiento();
    }
    if (seccion === "articulos") {
      if (!puede("admin")) return vistaInicio();
      return vistaArticulos(params);
    }
    if (seccion === "catalogo" || seccion === "tubos") {
      if (!puede("admin")) return vistaInicio();
      return vistaCatalogo(params);
    }
    if (seccion === "tubo" && parts[1]) {
      if (!puede("admin")) return vistaInicio();
      return vistaTubo(parts[1]);
    }
    if (seccion === "prospeccion") {
      if (!puede("admin")) return vistaInicio();
      return vistaProspeccion(params);
    }
    if (seccion === "trabajos") {
      if (!puede("admin")) return vistaInicio();
      return vistaTrabajos(params);
    }
    if (seccion === "calendario") {
      if (!puede("admin")) return vistaInicio();
      return vistaCalendario(params);
    }
    if (seccion === "clientes") {
      if (!puede("admin")) return vistaInicio();
      if (parts[1] && /^\d+$/.test(parts[1])) return vistaClienteFicha(parts[1], params);
      return vistaClientes(params);
    }
    if (seccion === "operaciones") {
      if (!puede("admin")) return vistaInicio();
      return vistaOperaciones(params);
    }
    if (seccion === "ordenes-servicio" || (seccion === "envios" && parts[1] === "servicio")) {
      if (!puede("admin", "cobrador", "despacho", "reparto") && !puedePermiso("cajas.ordenes_servicio")) {
        return vistaInicio();
      }
      if (parts[1] && parts[2] === "imprimir") return vistaOrdenServicioImprimir(parts[1]);
      return vistaOrdenesServicio(params);
    }
    if (seccion === "envios") {
      if (!puede("admin", "despacho", "reparto")) return vistaInicio();
      const tipo = parts[1] === "cliente" ? "cliente" : "planta";
      if (tipo === "cliente" && !puede("admin", "reparto")) return vistaInicio();
      if (tipo === "planta" && !puede("admin", "despacho")) return vistaInicio();
      return vistaEnvios(tipo);
    }
    if (seccion === "informe" || seccion === "informes") {
      if (!puede("admin")) return vistaInicio();
      if (seccion === "informes" && parts[1] === "iva") return vistaLibroIva(params);
      return vistaInforme(params);
    }
    if (seccion === "movimientos") return vistaMovimientos(params);
    if (seccion === "config") return vistaConfig();
    if (seccion === "proveedores") {
      if (!puede("admin")) return vistaInicio();
      if (parts[1] === "nuevo") return vistaProveedorNuevo();
      if (parts[1] === "lista") return vistaProveedoresLista(params);
      if (parts[1] && /^\d+$/.test(parts[1])) return vistaProveedorFicha(parts[1], params);
      return vistaProveedoresMenu();
    }
    if (seccion === "empleados") {
      if (!puede("admin")) return vistaInicio();
      if (parts[1] === "nuevo") return vistaEmpleadoNuevo();
      if (parts[1] && /^\d+$/.test(parts[1])) return vistaEmpleadoFicha(parts[1], params);
      return vistaEmpleados(params);
    }
    if (seccion === "usuarios") {
      if (!puede("admin")) return vistaInicio();
      return vistaUsuarios();
    }
    if (seccion === "web") {
      if (!puede("admin") && !puedePermiso("administracion.web", "administracion.empresa")) return vistaInicio();
      return vistaWebAdmin(params);
    }
    if (seccion === "planta") {
      const modo = parts[1];
      const pid = parts[2];
      const conf = parts[3];
      if (modo === "completar") {
        if (!puede("admin")) return vistaInicio();
        if (pid) return vistaCerrarRecepcion(pid);
        return vistaCompletarRecepciones();
      }
      if (modo === "despacho" || modo === "recepcion") {
        if (!puede("admin", "despacho")) return vistaInicio();
        if (pid && conf === "confirmar") return vistaConfirmarPlanta(modo, pid);
        if (pid) return vistaScan(modo, pid);
        return elegirProveedor(modo);
      }
      return elegirProveedor("despacho");
    }
    if (seccion === "cliente") {
      if (!puede("admin", "reparto")) return vistaInicio();
      const modo = parts[1];
      const cid = parts[2];
      const conf = parts[3];
      if (modo === "despacho" || modo === "recepcion") {
        if (cid && conf === "confirmar") return vistaConfirmarCliente(modo, cid);
        if (cid) return vistaScanCliente(modo, cid);
        return elegirClienteOp(modo);
      }
      return elegirClienteOp("despacho");
    }
    if (seccion === "reparto") {
      if (!puede("admin", "reparto")) return vistaInicio();
      if (parts[1] === "nuevo" || parts[1] === "permisos" || parts[1] === "historial" || parts[1] === "mapa" || parts[1] === "editar") {
        if (!puede("admin")) return vistaReparto(params);
      }
      if (parts[1] === "editar" && parts[2]) return vistaRepartoNuevo(parts[2]);
      if (parts[1] === "nuevo") return vistaRepartoNuevo();
      if (parts[1] === "permisos") return vistaRepartoPermisos();
      if (parts[1] === "ubicacion") return vistaRepartoUbicacion();
      if (parts[1] === "historial") return vistaRepartoHistorial(params);
      if (parts[1] === "mapa") return vistaRepartoMapa(params);
      return vistaReparto(params);
    }
    return vistaInicio();
  } catch (err) {
    if (my === routeGen) {
      app().innerHTML = `<div class="card"><h2>No se pudo cargar</h2><p>${esc(err.message)}</p></div>`;
    }
  } finally {
    if (my === routeGen) {
      cargaUi.lock = false;
      if (!cargaUi.inflight) ocultarCarga();
    }
  }
}

$("#busqueda-global").onsubmit = (e) => {
  e.preventDefault();
  const q = $("#q-global").value.trim();
  location.hash = "#/catalogo" + (q ? "?q=" + encodeURIComponent(q) : "");
};

function tickReloj() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  $("#reloj").textContent = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

ajustarMonitorViejo();
window.addEventListener("resize", ajustarMonitorViejo);

$("#btn-menu")?.addEventListener("click", () => toggleMenuLateral());
$("#menu-backdrop")?.addEventListener("click", () => cerrarMenuLateral());
document.querySelectorAll(".sidebar nav a").forEach((a) => {
  a.addEventListener("click", () => cerrarMenuLateral());
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") cerrarMenuLateral();
});
$("#btn-salir")?.addEventListener("click", async () => {
  await api("/api/logout", { method: "POST", body: {} }).catch(() => {});
  state.usuario = null;
  state.caja = null;
  document.body.classList.remove("modo-cobrador");
  const busq = $("#busqueda-global");
  if (busq) busq.hidden = false;
  mostrarLogin(true);
});
$("#form-login")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  cargaUi.lock = true;
  mostrarCarga("Iniciando sesión", "Validando usuario y clave…", 12);
  try {
    pasoCarga("Validando usuario y clave…", 20);
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(fd),
    });
    const data = await r.json();
    if (!r.ok || !data.ok) throw new Error(data.error || "No se pudo entrar");
    state.usuario = data.usuario;
    mostrarLogin(false);
    pasoCarga("Abriendo el interno…", 55);
    aplicarPermisos();
    cargarCatalogos().catch(() => {});
    if (rolActual() === "cobrador") {
      const okCaja = ["#/cobrar", "#/facturar", "#/deudas", "#/cheques", "#/facturacion", "#/ventas"].some((p) => (location.hash || "").startsWith(p));
      if (!okCaja) location.hash = "#/cobrar";
      else await route();
      return;
    }
    pasoCarga("Cargando el inicio…", 70);
    await route();
  } catch (err) {
    cargaUi.lock = false;
    ocultarCarga();
    toast(err.message, true);
  }
});

window.quitarDeLista = quitarDeLista;
window.addEventListener("hashchange", route);
tickReloj();
setInterval(tickReloj, 15000);

(async function arranque() {
  mostrarCarga("Iniciando Gasonor", "Comprobando la sesión…", 8);
  cargaUi.lock = true;
  try {
    const s = await fetch("/api/sesion", { credentials: "same-origin" }).then((r) => r.json());
    state.usuario = s.usuario || null;
  } catch (_) {
    state.usuario = null;
  }
  if (!state.usuario) {
    cargaUi.lock = false;
    ocultarCarga();
    mostrarLogin(true);
    return;
  }
  mostrarLogin(false);
  pasoCarga("Abriendo el interno…", 40);
  aplicarPermisos();
  cargarCatalogos().catch(() => {});
  if (rolActual() === "cobrador") {
    const okCaja = ["#/cobrar", "#/facturar", "#/deudas", "#/cheques", "#/facturacion", "#/ventas"].some((p) => (location.hash || "").startsWith(p));
    if (!okCaja) location.hash = "#/cobrar";
    else await route();
    return;
  }
  pasoCarga("Cargando el inicio…", 65);
  try {
    await route();
  } catch (err) {
    toast(err.message, true);
  }
})();
