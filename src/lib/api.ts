import type { APIContext } from "astro";
import { all, count, one, run } from "./db";
import {
  clearSession,
  hashPassword,
  puede,
  puedeConceptos,
  puedePermiso,
  ROLES,
  ROLES_INFO,
  setSession,
  usuarioSesion,
  verifyPassword,
  type Usuario,
} from "./auth";
import { MODULOS_PERMISOS, parsePermisos, rolDesdePermisos, serializarPermisos, tienePermiso } from "./permisos";
import { ensureSchema } from "./schema";
import { ensureCaja, handleCaja } from "./caja";
import { ensureProspeccion, handleProspeccion } from "./prospeccion";
import { ensureEmpleo, handleEmpleo } from "./empleo";
import { ensureEmpleados, handleEmpleados } from "./empleados";
import { ensureWebAnalytics, handleWebAnalytics } from "./webAnalytics";
import { ahora, hoy } from "./tiempo";
import { APP_VERSION } from "./version";
import novedades from "./novedades.json";
import codigosPostales from "./codigosPostales.json";

type NovedadVersion = { version: string; fecha: string; titulo: string; cambios: string[] };

function compararVersion(a: string, b: string) {
  const [a1, a2] = a.split(".").map(Number);
  const [b1, b2] = b.split(".").map(Number);
  return (a1 - b1) || (a2 - b2);
}

const ESTADOS = ["vacio", "en_planta", "cargado", "en_cliente"] as const;
const CAMPOS_REPARTO = ["direccion", "telefono", "localidad", "tubos"] as const;
const TAREAS = ["dejar", "retirar", "cargar", "tarea", "recarga_propios", "recambio_gn", "retiro_equipo", "entrega_equipo"];
const TRANS: Record<string, [string, string, string]> = {
  "enviar-planta": ["vacio", "en_planta", "PLANSALI"],
  "recibir-planta": ["en_planta", "cargado", "PLANENTR"],
  "cargar-empresa": ["vacio", "cargado", "CARGA"],
  "enviar-cliente": ["cargado", "en_cliente", "TRANSALI"],
  "recibir-cliente": ["en_cliente", "vacio", "TRANSENT"],
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function err(mensaje: string, codigo = 400) {
  return json({ ok: false, error: mensaje }, codigo);
}

function texto(v: unknown) {
  return String(v ?? "").trim();
}

/** Vacío si no hay CUIT. null si el número no tiene 11 dígitos. */
function cuitProveedor(v: unknown): string | null {
  const s = texto(v).replace(/\D/g, "");
  if (!s) return "";
  if (s.length !== 11) return null;
  return s;
}

function claseProveedor(v: unknown): string | null {
  const s = texto(v).toLowerCase();
  if (s === "planta" || s === "generico") return s;
  return null;
}

function parseFecha(valor?: string | null) {
  if (!valor) return hoy();
  const v = String(valor).trim();
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (dmy) {
    const y = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  return hoy();
}

function parseImporte(valor: unknown) {
  const raw = String(valor ?? "").trim();
  if (!raw) return null;
  const n = raw.includes(",") ? Number(raw.replace(/\./g, "").replace(",", ".")) : Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Vacío = usa la alícuota general de Configuración. */
function alicuotaArticulo(valor: unknown): number | null {
  const raw = String(valor ?? "").trim().replace("%", "").replace(",", ".");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Precio de lista del artículo. Vacío = sin precio; undefined = inválido. */
function precioArticulo(valor: unknown): number | null | undefined {
  if (typeof valor === "number") return Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : undefined;
  let s = String(valor ?? "").trim().replace(/\s/g, "").replace(/\$/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

function codigoPostal(valor: unknown) {
  return String(valor ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 8);
}

function buscarCodigoPostal(valor: unknown) {
  const m = codigoPostal(valor).match(/^[A-Z]?(\d{4})(?:[A-Z]{3})?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (n >= 1000 && n <= 1499) return { provincia: "CAPITAL FEDERAL", localidades: ["CABA"] };
  const hit = (codigosPostales as unknown as Record<string, [string, string[]]>)[m[1]];
  return hit ? { provincia: hit[0], localidades: hit[1] } : null;
}

async function notasCliente(cid: number) {
  return all(
    `SELECT n.id, n.texto, n.creado_en, n.usuario_id, COALESCE(u.nombre, u.usuario) AS usuario_nombre
     FROM cliente_notas n LEFT JOIN usuarios u ON u.id=n.usuario_id
     WHERE n.cliente_id=? ORDER BY IFNULL(n.creado_en,'') DESC, n.id DESC`,
    [cid],
  );
}

async function sincronizarNotaCliente(cid: number) {
  const ultima = await one("SELECT texto FROM cliente_notas WHERE cliente_id=? ORDER BY id DESC LIMIT 1", [cid]);
  await run("UPDATE clientes SET notas=? WHERE id=?", [String(ultima?.texto || ""), cid]);
}

async function agregarNotaCliente(cid: number, texto: unknown, uid: number) {
  const t = String(texto ?? "").trim().slice(0, 4000);
  if (!t) return false;
  await run("INSERT INTO cliente_notas (cliente_id, texto, creado_en, usuario_id) VALUES (?,?,?,?)", [cid, t, ahora(), uid]);
  await sincronizarNotaCliente(cid);
  return true;
}

/** Código numérico sin ceros a la izquierda. 016 y 16 quedan en 16; 118 y 0118 no se mezclan si hay coincidencia exacta. */
function codigoClienteSinCeros(codigo: string) {
  const t = String(codigo || "").trim();
  if (!/^\d+$/.test(t)) return "";
  return t.replace(/^0+/, "") || "0";
}

const SQL_CODIGO_CLIENTE_DIGITOS = `TRIM(IFNULL(c.codigo,'')) GLOB '[0-9]*' AND TRIM(IFNULL(c.codigo,'')) NOT GLOB '*[^0-9]*'`;
const SQL_CODIGO_CLIENTE_SIN_CEROS = `(CASE WHEN ltrim(TRIM(IFNULL(c.codigo,'')),'0')='' THEN '0' ELSE ltrim(TRIM(IFNULL(c.codigo,'')),'0') END)`;

async function ensureComprasCols() {
  for (const sql of [
    "ALTER TABLE compras ADD COLUMN condicion_pago TEXT",
    "ALTER TABLE compras ADD COLUMN fecha_vencimiento TEXT",
    "ALTER TABLE compras ADD COLUMN compra_origen_id INTEGER",
    "ALTER TABLE compras ADD COLUMN fecha_registro TEXT",
    "ALTER TABLE compras ADD COLUMN impuestos_internos REAL",
  ]) {
    try {
      await run(sql);
    } catch {
      /* ya existe */
    }
  }
}

async function guardarCompra(
  u: Usuario,
  data: Record<string, unknown>,
  documentoId: number | null,
  proveedorId: number | null,
) {
  await ensureComprasCols();
  const numero = String(data.numero || "").trim();
  const archivo = String(data.archivo_b64 || "");
  if (!numero && !archivo) return null;
  if (!numero) return "Ingresá el número de comprobante.";
  if (archivo.length > 1_200_000) return "El comprobante es demasiado grande (máx. 700 KB).";
  const pid = proveedorId || Number(data.proveedor_id) || null;
  if (!pid) return "Elegí el proveedor.";
  const tipo = String(data.tipo_comprobante || "factura").trim() || "factura";
  let importe = parseImporte(data.importe);
  if (tipo === "nota_credito" && importe != null && importe > 0) importe = -importe;
  if (tipo === "nota_debito" && importe != null && importe < 0) importe = Math.abs(importe);
  let internos = parseImporte(data.impuestos_internos) ?? 0;
  if (tipo === "nota_credito" && internos > 0) internos = -internos;
  if (tipo === "nota_debito" && internos < 0) internos = Math.abs(internos);
  const fechaRegistro = parseFecha(String(data.fecha_registro || "")) || hoy();
  let condicion = String(data.condicion_pago || "cuenta").trim().toLowerCase();
  if (!["contado", "transferencia", "cuenta"].includes(condicion)) condicion = "cuenta";
  if (tipo === "orden_compra") condicion = "cuenta";
  let vto = String(data.fecha_vencimiento || "").trim() || null;
  if (condicion !== "cuenta") vto = null;
  else if (vto) vto = parseFecha(vto);
  const origenId = Number(data.compra_origen_id) || null;
  if ((tipo === "nota_credito" || tipo === "nota_debito") && origenId) {
    const origen = await one("SELECT id, proveedor_id FROM compras WHERE id=?", [origenId]);
    if (!origen) return "El comprobante de origen no existe.";
    if (Number(origen.proveedor_id) !== Number(pid)) return "La nota debe ser del mismo proveedor que el comprobante.";
  }
  const r = await run(
    `INSERT INTO compras (
      proveedor_id, documento_planta_id, tipo_comprobante, numero, fecha, importe, observaciones,
      archivo_nombre, archivo_mime, archivo_b64, creado_en, usuario_id,
      condicion_pago, fecha_vencimiento, compra_origen_id, fecha_registro, impuestos_internos
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      pid,
      documentoId,
      tipo,
      numero,
      parseFecha(String(data.fecha || "")),
      importe,
      String(data.observaciones || "").trim(),
      String(data.archivo_nombre || ""),
      String(data.archivo_mime || ""),
      archivo,
      ahora(),
      u.id,
      condicion,
      vto,
      origenId,
      fechaRegistro,
      internos,
    ],
  );
  // Contado / transferencia: registra el pago al momento para no dejar deuda.
  if (
    tipo !== "orden_compra" &&
    tipo !== "nota_credito" &&
    (condicion === "contado" || condicion === "transferencia") &&
    importe != null &&
    Math.abs(Number(importe)) > 0
  ) {
    const medio = condicion === "transferencia" ? "transferencia" : "efectivo";
    await run(
      `INSERT INTO pagos_proveedor (
        proveedor_id, fecha, importe, medio, numero, cheque_id, observaciones, usuario_id, creado_en, tipo, concepto
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        pid,
        parseFecha(String(data.fecha || "")),
        Math.abs(Number(importe)),
        medio,
        `AUTO-${numero}`,
        null,
        `Pago automático ${condicion} · ${tipo} ${numero}`,
        u.id,
        ahora(),
        "pago",
        `Pago ${condicion} factura ${numero}`,
      ],
    );
  }
  return { id: Number(r.lastInsertRowid) };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

type LineaCompra = {
  articulo_id: number | null;
  codigo: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  iva_alicuota: number;
  neto: number;
  iva: number;
  total: number;
};

async function codigoProveedorOcupado(codigo: string, idPropio: number) {
  if (!codigo) return "";
  const otro = await one(
    "SELECT nombre FROM proveedores WHERE activo=1 AND UPPER(TRIM(IFNULL(codigo,'')))=? AND id!=?",
    [codigo, idPropio],
  );
  return otro ? `El código ${codigo} ya lo usa ${otro.nombre}.` : "";
}

function labelLetraCompra(tipo: string, letra: string) {
  const base = ({ factura: "FC", nota_credito: "NC", nota_debito: "ND", remito: "Remito", ticket: "Ticket" } as Record<string, string>)[tipo] || tipo;
  return letra ? `${base} ${letra}` : base;
}

function letraCompra(v: unknown) {
  const l = String(v || "").trim().toUpperCase();
  return l === "A" || l === "B" || l === "C" ? l : "";
}

/** A: precio neto + IVA. B: precio final con IVA incluido. C: sin IVA. */
function detalleCompra(itemsRaw: unknown, letra: string) {
  const items = Array.isArray(itemsRaw) ? itemsRaw : [];
  const lineas: LineaCompra[] = [];
  for (const raw of items) {
    const it = (raw || {}) as Record<string, unknown>;
    const descripcion = String(it.descripcion || "").trim();
    const cantidad = parseImporte(it.cantidad) ?? 0;
    const precio = parseImporte(it.precio_unitario) ?? 0;
    if (!descripcion || !cantidad) continue;
    let alic = letra === "C" ? 0 : Number(it.iva_alicuota);
    if (!Number.isFinite(alic) || alic < 0 || alic > 30) alic = 21;
    const bruto = r2(cantidad * precio);
    let neto: number, iva: number;
    if (letra === "B") {
      neto = r2(bruto / (1 + alic / 100));
      iva = r2(bruto - neto);
    } else {
      neto = bruto;
      iva = r2((neto * alic) / 100);
    }
    lineas.push({
      articulo_id: Number(it.articulo_id) || null,
      codigo: String(it.codigo || "").trim(),
      descripcion,
      cantidad,
      precio_unitario: precio,
      iva_alicuota: alic,
      neto,
      iva,
      total: r2(neto + iva),
    });
  }
  const grupos = new Map<number, { alicuota: number; neto: number; iva: number; total: number }>();
  for (const l of lineas) {
    const g = grupos.get(l.iva_alicuota) || { alicuota: l.iva_alicuota, neto: 0, iva: 0, total: 0 };
    g.neto = r2(g.neto + l.neto);
    g.iva = r2(g.iva + l.iva);
    g.total = r2(g.total + l.total);
    grupos.set(l.iva_alicuota, g);
  }
  const detalle = [...grupos.values()].sort((a, b) => b.alicuota - a.alicuota);
  return {
    lineas,
    detalle,
    neto: r2(lineas.reduce((s, l) => s + l.neto, 0)),
    iva: r2(lineas.reduce((s, l) => s + l.iva, 0)),
    total: r2(lineas.reduce((s, l) => s + l.total, 0)),
  };
}

async function buscarTuboCompra(numero: string) {
  const n = String(numero || "").trim();
  if (!n) return null;
  return one(
    `SELECT t.id, t.numero, t.estado, t.proveedor_id, t.propiedad, t.codigo_proveedor,
            a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion,
            p.nombre AS proveedor_nombre, c.nombre AS cliente_nombre
     FROM tubos t JOIN articulos a ON a.id=t.articulo_id
     LEFT JOIN proveedores p ON p.id=t.proveedor_id
     LEFT JOIN clientes c ON c.id=t.cliente_id
     WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND (t.numero=? OR t.codigo_proveedor=?)
     ORDER BY CASE WHEN t.numero=? THEN 0 ELSE 1 END LIMIT 1`,
    [n, n, n],
  );
}

function problemaTuboCompra(t: Record<string, unknown> | null, modo: string) {
  if (!t) return "no está en el sistema";
  if (modo === "lleno" && t.estado !== "en_planta") return `no figura en planta (está ${String(t.estado).replace("_", " ")})`;
  if (modo === "vacio" && t.estado === "en_planta") return "ya figura en planta";
  return "";
}

async function movimientosProveedor(proveedorId: number | null) {
  const args: Array<number> = [];
  let where = "";
  if (proveedorId) {
    where = " WHERE proveedor_id=?";
    args.push(proveedorId);
  }
  const rows = await all(
    `SELECT * FROM (
       SELECT 'compra' AS mov, c.id AS ref_id, c.fecha, c.numero,
              c.tipo_comprobante AS detalle,
              CASE WHEN IFNULL(c.tipo_comprobante,'')='orden_compra' THEN 0 ELSE COALESCE(c.importe, 0) END AS importe,
              c.observaciones, c.proveedor_id, p.nombre AS proveedor_nombre,
              CASE WHEN IFNULL(c.archivo_b64,'')!='' THEN 1 ELSE 0 END AS tiene_archivo,
              NULL AS medio, NULL AS cheque_id
       FROM compras c LEFT JOIN proveedores p ON p.id=c.proveedor_id
       UNION ALL
       SELECT 'pago', g.id, g.fecha, g.numero, g.medio, g.importe, g.observaciones,
              g.proveedor_id, p.nombre, 0, g.medio, g.cheque_id
       FROM pagos_proveedor g LEFT JOIN proveedores p ON p.id=g.proveedor_id
     )${where}
     ORDER BY fecha ASC, CASE mov WHEN 'compra' THEN 0 ELSE 1 END, ref_id ASC`,
    args,
  );
  let saldo = 0;
  return rows.map((item) => {
    const imp = Math.round(Number(item.importe || 0) * 100) / 100;
    const pago = item.mov === "pago";
    saldo += pago ? -imp : imp;
    return {
      ...item,
      debe: pago ? 0 : imp,
      haber: pago ? imp : 0,
      saldo: proveedorId ? Math.round(saldo * 100) / 100 : null,
    };
  });
}

async function body(ctx: APIContext) {
  try {
    return (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function fetchTubos(extra = "", args: (string | number | null)[] = []) {
  return all(
    `SELECT t.*, a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion,
            a.es_tubo AS articulo_es_tubo, a.codigo_proveedor AS articulo_codigo_proveedor,
            a.grupo, a.capacidad, IFNULL(a.retener, 0) AS articulo_retener, a.precio AS articulo_precio,
            c.nombre AS cliente_nombre, c.cuit AS cliente_cuit, p.nombre AS proveedor_nombre,
            COALESCE(NULLIF(TRIM(IFNULL(t.codigo_proveedor,'')), ''), a.codigo_proveedor) AS codigo_proveedor_mostrar,
            (SELECT COALESCE(m.creado_en, m.fecha) FROM movimientos m
             WHERE m.tubo_id=t.id ORDER BY m.id DESC LIMIT 1) AS ultimo_movimiento,
            (SELECT m.tipo FROM movimientos m
             WHERE m.tubo_id=t.id ORDER BY m.id DESC LIMIT 1) AS ultimo_movimiento_tipo,
            (SELECT m.fecha FROM movimientos m
             WHERE m.tubo_id=t.id AND m.tipo='PLANSALI' ORDER BY m.id DESC LIMIT 1) AS fecha_envio_planta
     FROM tubos t
     JOIN articulos a ON a.id = t.articulo_id
     LEFT JOIN clientes c ON c.id = t.cliente_id
     LEFT JOIN proveedores p ON p.id = t.proveedor_id
     ${extra}`,
    args,
  );
}

async function registrarMovimiento(
  tubo: Record<string, unknown>,
  tipo: string,
  estadoDesde: string | null,
  estadoHasta: string | null,
  fecha: string,
  extra: {
    cliente_id?: number | null;
    lote?: string;
    fecha_vto?: string;
    observaciones?: string;
    usuario_id?: number | null;
  } = {},
) {
  await run(
    `INSERT INTO movimientos (
      tubo_id, fecha, tipo, estado_desde, estado_hasta, cliente_id,
      articulo_id, numero, lote, fecha_vto, observaciones, creado_en, usuario_id
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      Number(tubo.id),
      fecha,
      tipo,
      estadoDesde,
      estadoHasta,
      extra.cliente_id ?? null,
      Number(tubo.articulo_id),
      String(tubo.numero),
      extra.lote ?? (tubo.lote as string) ?? null,
      extra.fecha_vto ?? (tubo.fecha_vto as string) ?? null,
      extra.observaciones || "",
      ahora(),
      extra.usuario_id ?? null,
    ],
  );
}

async function buscarTubo(codigo: string, modo?: string, proveedorId?: unknown) {
  codigo = codigo.trim().toUpperCase();
  if (!codigo) return null;
  const sin0 = codigo.replace(/^0+/, "") || codigo;
  let rows = await all(
    `SELECT t.id, t.estado, t.proveedor_id FROM tubos t
     WHERE t.activo=1 AND (
       UPPER(TRIM(IFNULL(t.codigo_proveedor,'')))=? OR UPPER(TRIM(t.numero))=?
       OR LTRIM(UPPER(TRIM(IFNULL(t.codigo_proveedor,''))), '0')=?
       OR LTRIM(UPPER(TRIM(t.numero)), '0')=?
     )`,
    [codigo, codigo, sin0, sin0],
  );
  if (!rows.length) {
    const row = await one(
      `SELECT t.id, t.estado, t.proveedor_id FROM documento_items i
       JOIN documentos_planta d ON d.id=i.documento_id JOIN tubos t ON t.id=i.tubo_id
       WHERE t.activo=1 AND d.tipo='despacho' AND (
         UPPER(TRIM(IFNULL(i.codigo_leido,'')))=?
         OR LTRIM(UPPER(TRIM(IFNULL(i.codigo_leido,''))), '0')=?
       )
       ORDER BY i.id DESC LIMIT 1`,
      [codigo, sin0],
    );
    rows = row ? [row] : [];
  }
  if (!rows.length) return null;
  let row = rows[0];
  if (modo === "recepcion") {
    const enPlanta = rows.filter((r) => String(r.estado) === "en_planta");
    if (enPlanta.length) {
      if (proveedorId) {
        const mismo = enPlanta.filter(
          (r) => r.proveedor_id != null && Number(r.proveedor_id) === Number(proveedorId),
        );
        row = (mismo[0] || enPlanta[0]) as typeof row;
      } else {
        row = enPlanta[0] as typeof row;
      }
    }
  }
  const tubos = await fetchTubos("WHERE t.id=?", [Number(row.id)]);
  return tubos[0] || null;
}

function idsFrom(data: Record<string, unknown>) {
  const raw = (data.tubo_ids || data.ids || []) as unknown[];
  return raw.map((x) => Number(x)).filter((n) => Number.isFinite(n));
}

export async function handleApi(ctx: APIContext) {
  try {
    return await handleApiInner(ctx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[api]", ctx.request.method, ctx.url.pathname, msg);
    if (/Faltan TURSO_DATABASE_URL|Faltan TURSO_AUTH_TOKEN/i.test(msg)) {
      return err("Base de datos no configurada en el servidor. Revisá TURSO_DATABASE_URL y TURSO_AUTH_TOKEN.", 503);
    }
    const limpio = msg.replace(/https?:\/\/\S+/gi, "").replace(/libsql:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
    return err(limpio.slice(0, 280) || "Error interno del servidor.", 500);
  }
}

async function handleApiInner(ctx: APIContext) {
  const method = ctx.request.method.toUpperCase();
  const path = ctx.url.pathname.replace(/\/$/, "") || "/";
  const q = ctx.url.searchParams;
  const keyEarly = `${method} ${path}`;
  await ensureSchema();
  if (keyEarly !== "GET /api/sesion" && keyEarly !== "POST /api/login" && keyEarly !== "POST /api/logout") {
    await ensureCaja();
  }
  const u = await usuarioSesion(ctx);

  const publicos = new Set([
    "POST /api/login",
    "GET /api/sesion",
    "GET /api/empleo",
    "POST /api/empleo/postular",
    "GET /api/web/config",
    "POST /api/web/track",
  ]);
  const key = `${method} ${path}`;
  if (!publicos.has(key) && path.startsWith("/api/") && method !== "OPTIONS") {
    if (!u) return err("Debe iniciar sesión.", 401);
  }

  if (path === "/api/web/config" || path === "/api/web/track" || path === "/api/web/stats" || path.startsWith("/api/web/")) {
    await ensureWebAnalytics();
    const rWeb = await handleWebAnalytics(ctx, u, method, path);
    if (rWeb) return rWeb;
  }

  if (u && u.rol === "reparto" && path.startsWith("/api/") && path !== "/api/logout") {
    try {
      await run("UPDATE usuarios SET ultima_vez=? WHERE id=?", [ahora(), u.id]);
    } catch {
      /* la columna se crea en ensureSchema */
    }
  }

  if (method === "OPTIONS") return new Response(null, { status: 204 });

  if (u && (path.startsWith("/api/caja/") || path.startsWith("/api/afip/"))) {
    return handleCaja(ctx, u, method, path);
  }

  if (u && path.startsWith("/api/prospeccion")) {
    await ensureProspeccion();
    const r = await handleProspeccion(ctx, u, method, path);
    if (r) return r;
  }

  if (path === "/api/empleo" || path.startsWith("/api/empleo/")) {
    await ensureEmpleo();
    const r = await handleEmpleo(ctx, u, method, path);
    if (r) return r;
  }

  if (path === "/api/empleados" || path.startsWith("/api/empleados/")) {
    await ensureEmpleados();
    const r = await handleEmpleados(ctx, u, method, path);
    if (r) return r;
  }

  if (key === "POST /api/login") {
    const data = await body(ctx);
    const user = String(data.usuario || "").trim().toLowerCase();
    const clave = String(data.clave || "");
    const row = await one("SELECT * FROM usuarios WHERE lower(usuario)=? AND activo=1", [user]);
    if (!row || !verifyPassword(String(row.clave), clave)) return err("Usuario o contraseña incorrectos.", 401);
    const stored = String(row.clave || "");
    if (stored.startsWith("scrypt:") || stored.startsWith("pbkdf2:")) {
      try {
        await run("UPDATE usuarios SET clave=? WHERE id=?", [hashPassword(clave), Number(row.id)]);
      } catch {
        /* si falla el upgrade, igual deja entrar */
      }
    }
    setSession(ctx, Number(row.id));
    if (String(row.rol) === "reparto") {
      try {
        await run("UPDATE usuarios SET ultima_vez=? WHERE id=?", [ahora(), Number(row.id)]);
      } catch {
        /* columna nueva */
      }
    }
    const rol = String(row.rol || "");
    return json({
      ok: true,
      usuario: {
        id: row.id,
        usuario: row.usuario,
        nombre: row.nombre,
        rol,
        permisos: parsePermisos(row.permisos, rol),
      },
    });
  }

  if (key === "POST /api/logout") {
    clearSession(ctx);
    return json({ ok: true });
  }

  if (key === "GET /api/sesion") {
    const { versionApp } = await import("./version");
    return json({ ok: true, usuario: u, ...versionApp() });
  }

  if (!u) return err("Debe iniciar sesión.", 401);

  if (key === "GET /api/config") {
    const rows = await all("SELECT clave, valor FROM config");
    const config: Record<string, string> = {};
    for (const r of rows) config[String(r.clave)] = String(r.valor ?? "");
    delete config.afip_cert;
    delete config.afip_key;
    try {
      const { resumenAfip } = await import("./afip");
      Object.assign(config, await resumenAfip());
    } catch {
      /* AFIP opcional */
    }
    try {
      const { versionApp } = await import("./version");
      const v = versionApp();
      config.app_version = v.version;
      config.app_version_label = v.label;
    } catch {
      /* ok */
    }
    return json({ ok: true, config });
  }

  if (key === "PUT /api/config") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const clavesConfig = [
      "empresa", "cuit", "condicion_iva", "direccion", "localidad", "telefono", "email",
      "web", "iibb", "inicio_actividades",
      "titulo_informe", "codigo_informe",
      "afip_cuit", "afip_pto_vta", "afip_pto_nombre", "afip_pto_vta_medicinal", "afip_pto_nombre_medicinal", "afip_ambiente", "afip_condicion",
      "afip_cert", "afip_key", "iva_alicuota", "precios_con_iva", "afip_iva_id",
    ];
    for (const clave of clavesConfig) {
      if (!(clave in data)) continue;
      const valor = String(data[clave] ?? "").trim();
      if ((clave === "afip_cert" || clave === "afip_key") && !valor) continue;
      await run(
        "INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
        [clave, valor],
      );
    }
    const rows = await all("SELECT clave, valor FROM config");
    const config: Record<string, string> = {};
    for (const r of rows) config[String(r.clave)] = String(r.valor ?? "");
    delete config.afip_cert;
    delete config.afip_key;
    try {
      const { resumenAfip } = await import("./afip");
      Object.assign(config, await resumenAfip());
    } catch {
      /* ok */
    }
    return json({ ok: true, config });
  }

  if (key === "GET /api/novedades") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const lista = (novedades as NovedadVersion[]).filter((n) => compararVersion(n.version, APP_VERSION) <= 0);
    const ultima = lista[0]?.version || APP_VERSION;
    const row = await one("SELECT novedades_vistas FROM usuarios WHERE id=?", [u!.id]);
    const vista = String(row?.novedades_vistas || "");
    return json({ ok: true, novedades: lista, ultima, vista, pendiente: lista.length > 0 && vista !== ultima });
  }

  if (key === "POST /api/novedades/vistas") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const lista = (novedades as NovedadVersion[]).filter((n) => compararVersion(n.version, APP_VERSION) <= 0);
    const ultima = lista[0]?.version || APP_VERSION;
    await run("UPDATE usuarios SET novedades_vistas=? WHERE id=?", [ultima, u!.id]);
    return json({ ok: true, vista: ultima });
  }

  if (key === "GET /api/resumen") {
    const counts: Record<string, number> = { vacio: 0, en_planta: 0, cargado: 0, en_cliente: 0 };
    for (const r of await all(
      `SELECT t.estado, COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 GROUP BY t.estado`,
    )) {
      counts[String(r.estado)] = Number(r.n);
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const genericos = await count("SELECT COUNT(*) AS n FROM articulos WHERE activo=1 AND IFNULL(es_tubo,0)=0 AND IFNULL(uso,'venta')!='compra'");
    const tubos_empresa = await count(
      `SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND t.propiedad='empresa'`,
    );
    const tubos_cliente = await count(
      `SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND t.propiedad='cliente'`,
    );
    const por_cliente = await all(
      `SELECT c.id, c.nombre, COUNT(t.id) AS cantidad FROM clientes c
       JOIN tubos t ON t.cliente_id=c.id AND t.estado='en_cliente' AND t.activo=1
       GROUP BY c.id ORDER BY cantidad DESC, c.nombre`,
    );
    const recientes = await all(
      `SELECT m.*, a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion, c.nombre AS cliente_nombre
       FROM movimientos m LEFT JOIN articulos a ON a.id=m.articulo_id LEFT JOIN clientes c ON c.id=m.cliente_id
       ORDER BY m.id DESC LIMIT 12`,
    );
    const proximos_vto = await fetchTubos(
      `WHERE t.activo=1 AND t.estado IN ('cargado','en_cliente') AND t.fecha_vto IS NOT NULL AND t.fecha_vto != ''
       ORDER BY t.fecha_vto ASC LIMIT 8`,
    );
    const gn_en_cliente = await count(
      `SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND t.propiedad='empresa' AND t.estado='en_cliente'`,
    );
    return json({
      ok: true,
      totales: { ...counts, total, genericos, prop_empresa: tubos_empresa, prop_cliente: tubos_cliente, gn_en_cliente },
      por_cliente,
      recientes,
      proximos_vto,
    });
  }

  if (key === "GET /api/articulos") {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.get("todos") !== "1") where.push("a.activo=1");
    if (q.get("tipo") === "tubo") where.push("IFNULL(a.es_tubo,0)=1");
    if (q.get("tipo") === "generico") where.push("IFNULL(a.es_tubo,0)=0");
    const usoQ = q.get("uso") || "";
    if (usoQ === "compra") where.push("IFNULL(a.uso,'venta')='compra'");
    else if (usoQ !== "todos") where.push("IFNULL(a.uso,'venta')!='compra'");
    const qq = (q.get("q") || "").trim();
    const modoArt = (q.get("modo") || "").trim().toLowerCase();
    let orderArt = "a.es_tubo DESC, a.codigo";
    const orderArtArgs: string[] = [];
    if (qq && modoArt === "codigo") {
      where.push("(a.codigo = ? COLLATE NOCASE OR a.codigo LIKE ? COLLATE NOCASE)");
      args.push(qq, `${qq}%`);
      orderArt = "CASE WHEN a.codigo = ? COLLATE NOCASE THEN 0 WHEN a.codigo LIKE ? COLLATE NOCASE THEN 1 ELSE 2 END, a.codigo";
      orderArtArgs.push(qq, `${qq}%`);
    } else if (qq && modoArt === "nombre") {
      where.push("a.descripcion LIKE ? COLLATE NOCASE");
      args.push(`%${qq}%`);
      orderArt = "CASE WHEN a.descripcion LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, a.descripcion";
      orderArtArgs.push(`${qq}%`);
    } else if (qq) {
      where.push("(a.codigo LIKE ? OR a.descripcion LIKE ? OR IFNULL(a.grupo,'') LIKE ? OR IFNULL(a.codigo_proveedor,'') LIKE ?)");
      const like = `%${qq}%`;
      args.push(like, like, like, like);
    }
    const limite = Math.min(Math.max(Number(q.get("limit")) || 500, 1), 1000);
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const sql = `SELECT a.*, (SELECT COUNT(*) FROM tubos t WHERE t.articulo_id=a.id AND t.activo=1) AS tubos
      FROM articulos a ${whereSql}
      ORDER BY ${orderArt} LIMIT ${limite}`;
    const articulos = await all(sql, [...args, ...orderArtArgs]);
    const total = q.get("contar") === "1" ? await count(`SELECT COUNT(*) AS n FROM articulos a ${whereSql}`, args) : undefined;
    return json({ ok: true, articulos, total });
  }

  if (key === "POST /api/articulos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const codigo = String(data.codigo || "").trim();
    const descripcion = String(data.descripcion || "").trim().toUpperCase();
    if (!codigo || !descripcion) return err("El código y la descripción son obligatorios.");
    const uso = String(data.uso || "") === "compra" ? "compra" : "venta";
    const es_tubo = uso === "venta" && [1, true, "1", "true", "tubo"].includes(data.es_tubo as never) ? 1 : 0;
    const propiedad = String(data.propiedad_default || "empresa") === "cliente" ? "cliente" : "empresa";
    const precio = precioArticulo(data.precio);
    if (precio === undefined) return err("El precio no es válido.");
    const previo = await one("SELECT id, activo FROM articulos WHERE codigo=?", [codigo]);
    if (previo && Number(previo.activo)) return err("Ya existe un artículo con ese código.");
    if (previo) await run("UPDATE articulos SET codigo=? WHERE id=?", [`${codigo}~baja${previo.id}`, Number(previo.id)]);
    try {
      const r = await run(
        `INSERT INTO articulos (codigo, descripcion, activo, creado_en, es_tubo, grupo, capacidad, propiedad_default, codigo_proveedor, iva_alicuota, uso, precio)
         VALUES (?,?,1,?,?,?,?,?,?,?,?,?)`,
        [
          codigo,
          descripcion,
          ahora(),
          es_tubo,
          String(data.grupo || "").trim(),
          String(data.capacidad || "").trim(),
          propiedad,
          String(data.codigo_proveedor || codigo).trim(),
          alicuotaArticulo(data.iva_alicuota),
          uso,
          precio,
        ],
      );
      const art = await one("SELECT * FROM articulos WHERE id=?", [Number(r.lastInsertRowid)]);
      return json({ ok: true, articulo: art });
    } catch {
      return err("Ya existe un artículo con ese código.");
    }
  }

  const artPut = path.match(/^\/api\/articulos\/(\d+)$/);
  if (method === "PUT" && artPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const aid = Number(artPut[1]);
    const row = await one("SELECT * FROM articulos WHERE id=?", [aid]);
    if (!row) return err("Artículo no encontrado.", 404);
    const data = await body(ctx);
    const codigo = String(data.codigo ?? row.codigo).trim();
    const descripcion = String(data.descripcion ?? row.descripcion).trim().toUpperCase();
    const activo = data.activo === undefined ? row.activo : data.activo ? 1 : 0;
    const uso = String(data.uso ?? row.uso ?? "venta") === "compra" ? "compra" : "venta";
    let es_tubo =
      data.es_tubo === undefined ? row.es_tubo : [1, true, "1", "true", "tubo"].includes(data.es_tubo as never) ? 1 : 0;
    if (uso === "compra") es_tubo = 0;
    let propiedad = String(data.propiedad_default ?? row.propiedad_default ?? "empresa");
    if (propiedad !== "cliente") propiedad = "empresa";
    if (!Number(es_tubo) && Number(row.es_tubo)) {
      const n = await count("SELECT COUNT(*) AS n FROM tubos WHERE articulo_id=? AND activo=1", [aid]);
      if (n) return err(`Este artículo tiene ${n} tubo(s) con trazabilidad. Para que deje de ser tubo, primero pasalos a otro artículo o dalos de baja.`);
    }
    const precio = data.precio === undefined ? (row.precio == null ? null : Number(row.precio)) : precioArticulo(data.precio);
    if (precio === undefined) return err("El precio no es válido.");
    try {
      await run(
        `UPDATE articulos SET codigo=?, descripcion=?, activo=?, es_tubo=?, grupo=?, capacidad=?, propiedad_default=?, codigo_proveedor=?, iva_alicuota=?, uso=?, precio=? WHERE id=?`,
        [
          codigo,
          descripcion,
          Number(activo),
          Number(es_tubo),
          String(data.grupo ?? row.grupo ?? "").trim(),
          String(data.capacidad ?? row.capacidad ?? "").trim(),
          propiedad,
          String(data.codigo_proveedor ?? row.codigo_proveedor ?? codigo).trim(),
          data.iva_alicuota === undefined ? (row.iva_alicuota ?? null) : alicuotaArticulo(data.iva_alicuota),
          uso,
          precio,
          aid,
        ],
      );
    } catch {
      return err("Ya existe un artículo con ese código.");
    }
    return json({ ok: true, articulo: await one("SELECT * FROM articulos WHERE id=?", [aid]) });
  }

  if (method === "DELETE" && artPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const aid = Number(artPut[1]);
    const row = await one("SELECT * FROM articulos WHERE id=?", [aid]);
    if (!row) return err("Artículo no encontrado.", 404);
    const n = await count("SELECT COUNT(*) AS n FROM tubos WHERE articulo_id=? AND activo=1", [aid]);
    if (n) return err(`No se puede eliminar: tiene ${n} tubo(s) activos con trazabilidad. Dalos de baja o pasalos a otro artículo primero.`);
    await run("UPDATE articulos SET activo=0, codigo=? WHERE id=?", [`${String(row.codigo)}~baja${aid}`, aid]);
    return json({ ok: true });
  }

  if (key === "GET /api/clientes") {
    const where: string[] = [];
    const args: string[] = [];
    if (q.get("todos") !== "1") where.push("c.activo=1");
    const qq = (q.get("q") || "").trim();
    const campo = (q.get("campo") || q.get("modo") || "").trim().toLowerCase();
    const codigoExacto = (q.get("codigo_exacto") || "").trim();
    let orderCli = campo === "codigo" || codigoExacto ? "c.codigo" : "c.nombre";
    const orderArgs: string[] = [];
    if (codigoExacto) {
      const sinCeros = codigoClienteSinCeros(codigoExacto);
      if (sinCeros) {
        where.push(`(
          UPPER(TRIM(IFNULL(c.codigo,''))) = UPPER(?)
          OR (${SQL_CODIGO_CLIENTE_DIGITOS} AND ${SQL_CODIGO_CLIENTE_SIN_CEROS} = ?)
        )`);
        args.push(codigoExacto, sinCeros);
        orderCli = "CASE WHEN UPPER(TRIM(IFNULL(c.codigo,''))) = UPPER(?) THEN 0 ELSE 1 END, c.codigo";
        orderArgs.push(codigoExacto);
      } else {
        where.push("UPPER(TRIM(IFNULL(c.codigo,''))) = UPPER(?)");
        args.push(codigoExacto);
      }
    } else if (qq && campo === "codigo") {
      const sinCeros = codigoClienteSinCeros(qq);
      if (sinCeros) {
        where.push(`(
          IFNULL(c.codigo,'') = ? OR IFNULL(c.codigo,'') LIKE ?
          OR (${SQL_CODIGO_CLIENTE_DIGITOS} AND ${SQL_CODIGO_CLIENTE_SIN_CEROS} LIKE ?)
        )`);
        args.push(qq, `${qq}%`, `${sinCeros}%`);
        orderCli = `CASE
          WHEN IFNULL(c.codigo,'') = ? THEN 0
          WHEN IFNULL(c.codigo,'') LIKE ? THEN 1
          WHEN ${SQL_CODIGO_CLIENTE_DIGITOS} AND ${SQL_CODIGO_CLIENTE_SIN_CEROS} = ? THEN 2
          ELSE 3 END, c.codigo`;
        orderArgs.push(qq, `${qq}%`, sinCeros);
      } else {
        where.push("(IFNULL(c.codigo,'') = ? OR IFNULL(c.codigo,'') LIKE ?)");
        args.push(qq, `${qq}%`);
        orderCli = "CASE WHEN IFNULL(c.codigo,'') = ? THEN 0 WHEN IFNULL(c.codigo,'') LIKE ? THEN 1 ELSE 2 END, c.codigo";
        orderArgs.push(qq, `${qq}%`);
      }
    } else if (qq) {
      const like = `%${qq}%`;
      if (campo === "nombre") {
        where.push("(c.nombre LIKE ? OR IFNULL(c.razon_social,'') LIKE ?)");
        args.push(like, like);
      } else if (campo === "direccion") {
        where.push("(IFNULL(c.direccion,'') LIKE ? OR IFNULL(c.direccion_reparto,'') LIKE ? OR IFNULL(c.direccion_facturacion,'') LIKE ? OR IFNULL(c.localidad,'') LIKE ? OR IFNULL(c.provincia,'') LIKE ?)");
        args.push(like, like, like, like, like);
      } else if (campo === "cuit") {
        where.push("REPLACE(REPLACE(IFNULL(c.cuit,''),'-',''),' ','') LIKE ?");
        args.push(`%${qq.replace(/\D/g, "")}%`);
      } else {
        where.push(
          "(c.nombre LIKE ? OR IFNULL(c.razon_social,'') LIKE ? OR IFNULL(c.codigo,'') LIKE ? OR IFNULL(c.localidad,'') LIKE ? OR IFNULL(c.cuit,'') LIKE ? OR IFNULL(c.direccion,'') LIKE ? OR IFNULL(c.direccion_facturacion,'') LIKE ? OR IFNULL(c.direccion_reparto,'') LIKE ?)",
        );
        args.push(like, like, like, like, like, like, like, like);
      }
    }
    const cuitQ = (q.get("cuit") || "").trim();
    if (cuitQ) {
      where.push("REPLACE(REPLACE(IFNULL(c.cuit,''),'-',''),' ','') LIKE ?");
      args.push(`%${cuitQ.replace(/-/g, "").replace(/ /g, "")}%`);
    }
    const dirQ = (q.get("direccion") || "").trim();
    if (dirQ) {
      where.push("(IFNULL(c.direccion,'') LIKE ? OR IFNULL(c.direccion_facturacion,'') LIKE ? OR IFNULL(c.direccion_reparto,'') LIKE ?)");
      args.push(`%${dirQ}%`, `%${dirQ}%`, `%${dirQ}%`);
    }
    if (q.get("con_tubos") === "1") {
      where.push(
        `EXISTS (
          SELECT 1 FROM tubos t JOIN articulos a ON a.id=t.articulo_id
          WHERE t.cliente_id=c.id AND t.activo=1 AND IFNULL(a.es_tubo,1)=1
            AND (t.estado='en_cliente' OR t.propiedad='cliente')
        )`,
      );
    }
    if (q.get("en_cliente") === "1") {
      where.push(
        `EXISTS (
          SELECT 1 FROM tubos t JOIN articulos a ON a.id=t.articulo_id
          WHERE t.cliente_id=c.id AND t.activo=1 AND IFNULL(a.es_tubo,1)=1
            AND t.estado='en_cliente'
        )`,
      );
    }
    const sql = `SELECT c.*, (SELECT COUNT(*) FROM tubos t WHERE t.cliente_id=c.id AND t.estado='en_cliente' AND t.activo=1) AS tubos,
      (SELECT COUNT(*) FROM cliente_notas n WHERE n.cliente_id=c.id) AS notas_count
      FROM clientes c ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${orderCli} LIMIT 200`;
    let clientes = await all(sql, [...args, ...orderArgs]);
    if (codigoExacto) {
      const exactos = clientes.filter((c) => String(c.codigo || "").trim().toUpperCase() === codigoExacto.toUpperCase());
      if (exactos.length) clientes = exactos;
    }
    return json({ ok: true, clientes });
  }

  if (key === "GET /api/clientes/codigo-postal") {
    const hit = buscarCodigoPostal(q.get("cp"));
    if (!hit) return err("No encontramos ese código postal.", 404);
    return json({ ok: true, ...hit });
  }

  if (key === "POST /api/clientes/padron") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const cuit = String(data.cuit || "").replace(/\D/g, "");
    if (cuit.length !== 11) return err("El CUIT tiene que tener 11 números.");
    try {
      const { consultarPadronCuit } = await import("./afip");
      return json({ ok: true, ...(await consultarPadronCuit(cuit)) });
    } catch (e) {
      return err(e instanceof Error ? e.message : "No se pudo consultar AFIP.");
    }
  }

  if (key === "POST /api/clientes") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const nombre = String(data.nombre || "").trim().toUpperCase();
    if (!nombre) return err("El nombre del cliente es obligatorio.");
    const direccion = String(data.direccion_facturacion || data.direccion || "").trim();
    const dirReparto = String(data.direccion_reparto || "").trim();
    const notas = String(data.notas || "").trim();
    const cuit = String(data.cuit || "").trim();
    if (!direccion) return err("La dirección de facturación es obligatoria.");
    if (!cuit) return err("El CUIT es obligatorio.");
    let facturaTipo = String(data.factura_tipo || "").trim().toLowerCase();
    if (!["ri", "exento", "a", "b", "c", "x"].includes(facturaTipo)) facturaTipo = "";
    const rubro = String(data.rubro || "").trim().toLowerCase() === "medicinal" ? "medicinal" : "industrial";
    let condPago: number | null = null;
    if (data.condicion_pago_id != null && String(data.condicion_pago_id) !== "") {
      const n = Number(data.condicion_pago_id);
      if (Number.isFinite(n) && n > 0) condPago = n;
    }
    let codigo = String(data.codigo || "").trim();
    if (!codigo) {
      const rows = await all("SELECT codigo FROM clientes");
      const nums = rows
        .map((r) => String(r.codigo || "").trim())
        .filter((s) => /^\d+$/.test(s))
        .map((s) => Number(s));
      codigo = String(nums.length ? Math.max(...nums) + 1 : 1);
    }
    try {
      const r = await run(
        "INSERT INTO clientes (codigo, nombre, direccion, telefono, cuit, factura_tipo, localidad, provincia, condicion_pago_id, notas, direccion_facturacion, direccion_reparto, rubro, activo, creado_en, creado_por, razon_social, codigo_postal) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)",
        [
          codigo,
          nombre,
          direccion,
          String(data.telefono || "").trim(),
          cuit,
          facturaTipo || null,
          String(data.localidad || "").trim(),
          String(data.provincia || "").trim(),
          condPago,
          notas,
          direccion,
          dirReparto,
          rubro,
          ahora(),
          u.id,
          String(data.razon_social || "").trim().toUpperCase(),
          codigoPostal(data.codigo_postal),
        ],
      );
      const nuevoId = Number(r.lastInsertRowid);
      let pendientes: unknown[] = [];
      try {
        const raw = typeof data.notas_nuevas === "string" ? JSON.parse(data.notas_nuevas || "[]") : data.notas_nuevas;
        if (Array.isArray(raw)) pendientes = raw.slice(0, 50);
      } catch { /* sin notas */ }
      if (notas) pendientes = [notas, ...pendientes];
      for (const t of pendientes) await agregarNotaCliente(nuevoId, t, Number(u.id));
      return json({ ok: true, cliente: await one("SELECT * FROM clientes WHERE id=?", [nuevoId]) });
    } catch {
      return err("Ya existe un cliente con ese nombre o ese código.");
    }
  }

  const cliGet = path.match(/^\/api\/clientes\/(\d+)$/);
  if (method === "GET" && cliGet) {
    const cid = Number(cliGet[1]);
    await ensureProspeccion();
    const row = await one(
      `SELECT c.*, u.nombre AS creado_por_nombre, u.usuario AS creado_por_usuario,
         (SELECT COUNT(*) FROM cliente_notas n WHERE n.cliente_id=c.id) AS notas_count
       FROM clientes c LEFT JOIN usuarios u ON u.id=c.creado_por WHERE c.id=?`,
      [cid],
    );
    if (!row) return err("Cliente no encontrado.", 404);
    const tubos_en_cliente = await fetchTubos(
      "WHERE t.activo=1 AND t.cliente_id=? AND t.estado='en_cliente' AND IFNULL(a.es_tubo,1)=1 ORDER BY t.propiedad, t.numero",
      [cid],
    );
    const tubos_gn = tubos_en_cliente.filter((t) => t.propiedad !== "cliente");
    const tubos_propios = await fetchTubos(
      "WHERE t.activo=1 AND t.propiedad='cliente' AND t.cliente_id=? AND IFNULL(a.es_tubo,1)=1 ORDER BY t.estado, t.numero",
      [cid],
    );
    const propios_en_poder = tubos_propios.filter((t) => String(t.estado) === "en_cliente");
    const seguimiento = await all(
      "SELECT * FROM seguimiento WHERE cliente_id=? ORDER BY fecha DESC, id DESC LIMIT 100",
      [cid],
    );
    const movimientos = await all(
      `SELECT m.*, IFNULL(t.numero, m.numero) AS tubo_numero, a.codigo AS articulo_codigo
       FROM movimientos m
       LEFT JOIN tubos t ON t.id=m.tubo_id
       LEFT JOIN articulos a ON a.id=m.articulo_id
       WHERE m.cliente_id=? ORDER BY m.id DESC LIMIT 200`,
      [cid],
    );
    const comprobantes = await all(
      "SELECT * FROM comprobantes WHERE cliente_id=? ORDER BY fecha DESC, id DESC LIMIT 150",
      [cid],
    );
    let cobros: Record<string, unknown>[] = [];
    try {
      cobros = await all("SELECT * FROM cobros WHERE cliente_id=? ORDER BY id DESC LIMIT 100", [cid]);
    } catch {
      cobros = [];
    }
    const ventas = await all(
      "SELECT * FROM ventas_caja WHERE cliente_id=? ORDER BY id DESC LIMIT 150",
      [cid],
    );
    const deudas = await all(
      `SELECT * FROM comprobantes
       WHERE cliente_id=? AND saldo>0.009 AND (tipo LIKE 'factura%' OR tipo='remito_interno')
       ORDER BY fecha DESC, id DESC`,
      [cid],
    );
    const hace3 = (() => {
      const d = new Date();
      d.setMonth(d.getMonth() - 3);
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    })();
    const compra = await one(
      `SELECT COALESCE(SUM(total),0) AS s, COUNT(*) AS n FROM comprobantes
       WHERE cliente_id=? AND fecha>=? AND tipo LIKE 'factura%' AND IFNULL(estado,'')!='anulado'`,
      [cid, hace3],
    );
    const deudaTotal = deudas.reduce((s, d) => s + Number(d.saldo || 0), 0);
    const ultMov = movimientos[0] || null;
    return json({
      ok: true,
      cliente: row,
      resumen: {
        en_cliente_total: tubos_en_cliente.length,
        en_cliente_gn: tubos_gn.length,
        en_cliente_propios: tubos_en_cliente.length - tubos_gn.length,
        registrados_propios: tubos_propios.length,
        propios_en_poder: propios_en_poder.length,
        seguimiento_activo: Number(row.seguimiento_activo || 0),
        compra_3m: Math.round(Number(compra?.s || 0) * 100) / 100,
        n_compra_3m: Number(compra?.n || 0),
        deuda_total: Math.round(deudaTotal * 100) / 100,
        ultimo_movimiento: ultMov
          ? { fecha: ultMov.fecha, tipo: ultMov.tipo, detalle: ultMov.tubo_numero ? `Tubo ${ultMov.tubo_numero}` : ultMov.observaciones }
          : null,
      },
      tubos_gn,
      tubos_en_cliente,
      tubos_propios,
      movimientos,
      comprobantes,
      cobros,
      ventas,
      deudas,
      seguimiento,
    });
  }

  const cliPut = path.match(/^\/api\/clientes\/(\d+)$/);
  if (method === "PUT" && cliPut) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(cliPut[1]);
    const row = await one("SELECT * FROM clientes WHERE id=?", [cid]);
    if (!row) return err("Cliente no encontrado.", 404);
    const data = await body(ctx);
    const nombre = String(data.nombre ?? row.nombre).trim().toUpperCase();
    let facturaTipo = row.factura_tipo as string | null;
    if ("factura_tipo" in data) {
      const v = String(data.factura_tipo || "").trim().toLowerCase();
      facturaTipo = ["ri", "exento", "a", "b", "c", "x"].includes(v) ? v : null;
    }
    let rubro = String(row.rubro || "industrial").toLowerCase() === "medicinal" ? "medicinal" : "industrial";
    if ("rubro" in data) rubro = String(data.rubro || "").trim().toLowerCase() === "medicinal" ? "medicinal" : "industrial";
    let condPago = row.condicion_pago_id != null ? Number(row.condicion_pago_id) : null;
    if ("condicion_pago_id" in data) {
      const n = Number(data.condicion_pago_id);
      condPago = Number.isFinite(n) && n > 0 ? n : null;
    }
    const direccion = String(data.direccion_facturacion ?? data.direccion ?? row.direccion_facturacion ?? row.direccion ?? "").trim();
    await run(
      `UPDATE clientes SET codigo=?, nombre=?, direccion=?, telefono=?, cuit=?, localidad=?, provincia=?, activo=?, factura_tipo=?, condicion_pago_id=?, notas=?, direccion_facturacion=?, direccion_reparto=?, rubro=?, razon_social=?, codigo_postal=? WHERE id=?`,
      [
        String(data.codigo ?? row.codigo ?? "").trim(),
        nombre,
        direccion,
        String(data.telefono ?? row.telefono ?? "").trim(),
        String(data.cuit ?? row.cuit ?? "").trim(),
        String(data.localidad ?? row.localidad ?? "").trim(),
        String(data.provincia ?? row.provincia ?? "").trim(),
        data.activo === undefined ? Number(row.activo) : data.activo ? 1 : 0,
        facturaTipo,
        condPago,
        String(row.notas ?? ""),
        direccion,
        String(data.direccion_reparto ?? row.direccion_reparto ?? "").trim(),
        rubro,
        String(data.razon_social ?? row.razon_social ?? "").trim().toUpperCase(),
        codigoPostal(data.codigo_postal ?? row.codigo_postal),
        cid,
      ],
    );
    const notaVieja = String(data.notas ?? "").trim();
    if (notaVieja && notaVieja !== String(row.notas ?? "").trim()) await agregarNotaCliente(cid, notaVieja, Number(u.id));
    return json({ ok: true, cliente: await one("SELECT * FROM clientes WHERE id=?", [cid]) });
  }

  const cliNotas = path.match(/^\/api\/clientes\/(\d+)\/notas$/);
  if (cliNotas && (method === "GET" || method === "POST")) {
    const cid = Number(cliNotas[1]);
    const cli = await one("SELECT id, nombre FROM clientes WHERE id=?", [cid]);
    if (!cli) return err("Cliente no encontrado.", 404);
    if (method === "POST") {
      if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
      const data = await body(ctx);
      if (!(await agregarNotaCliente(cid, data.texto, Number(u.id)))) return err("Escribí la nota.");
    }
    return json({ ok: true, cliente: cli, notas: await notasCliente(cid) });
  }

  const cliNotaDel = path.match(/^\/api\/clientes\/(\d+)\/notas\/(\d+)$/);
  if (cliNotaDel && method === "DELETE") {
    const cid = Number(cliNotaDel[1]);
    const nid = Number(cliNotaDel[2]);
    const nota = await one("SELECT * FROM cliente_notas WHERE id=? AND cliente_id=?", [nid, cid]);
    if (!nota) return err("Nota no encontrada.", 404);
    if (!puede(u, "admin") && Number(nota.usuario_id) !== Number(u.id)) return err("Solo un administrador o quien escribió la nota puede borrarla.", 403);
    await run("DELETE FROM cliente_notas WHERE id=?", [nid]);
    await sincronizarNotaCliente(cid);
    return json({ ok: true, notas: await notasCliente(cid) });
  }

  if (method === "DELETE" && cliPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(cliPut[1]);
    const row = await one("SELECT * FROM clientes WHERE id=?", [cid]);
    if (!row) return err("Cliente no encontrado.", 404);
    const tubosRow = await one(
      "SELECT COUNT(*) AS n FROM tubos WHERE cliente_id=? AND estado='en_cliente' AND activo=1",
      [cid],
    );
    const enCliente = Number(tubosRow?.n || 0);
    // Baja lógica: el cliente deja de aparecer. Si tiene tubos, se permite igual
    // (p. ej. duplicados en reparto); los tubos siguen con ese cliente_id.
    await run("UPDATE clientes SET activo=0 WHERE id=?", [cid]);
    return json({
      ok: true,
      tubos_en_cliente: enCliente,
      aviso: enCliente
        ? `Cliente dado de baja. Quedan ${enCliente} tubo(s) marcados en ese cliente; revisalos si hace falta.`
        : undefined,
    });
  }

  const cliAsig = path.match(/^\/api\/clientes\/(\d+)\/asignar-tubos$/);
  if (method === "POST" && cliAsig) {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(cliAsig[1]);
    const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [cid]);
    if (!cli) return err("Cliente no encontrado.", 404);
    const data = await body(ctx);
    const como = String(data.como || "gn").trim().toLowerCase();
    if (como !== "gn" && como !== "propio") return err("Indicá si es GN o propio.");
    let ids = idsFrom(data);
    if (!ids.length && data.numero) {
      const num = String(data.numero || "").trim();
      const row = await one(
        "SELECT id FROM tubos WHERE activo=1 AND (numero=? OR codigo_proveedor=?) LIMIT 1",
        [num, num],
      );
      if (!row) return err(`No está el tubo ${num} en la base.`);
      ids = [Number(row.id)];
    }
    if (!ids.length) return err("Indicá al menos un tubo.");
    let n = 0;
    for (const tid of ids) {
      const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
      if (!tubo) return err(`Tubo ${tid} no encontrado.`);
      if (como === "propio") {
        await run(
          "UPDATE tubos SET propiedad='cliente', cliente_id=?, actualizado_en=? WHERE id=?",
          [cid, ahora(), tid],
        );
        await registrarMovimiento(tubo, "EDICION", String(tubo.estado), String(tubo.estado), hoy(), {
          cliente_id: cid,
          observaciones: `Asignado como envase propio de ${cli.nombre}`,
        });
      } else {
        const est = String(tubo.estado || "");
        if (est !== "cargado" && est !== "en_cliente") {
          return err(`El tubo ${tubo.numero} debe estar cargado (o ya en cliente) para asignarlo como GN.`);
        }
        await run(
          "UPDATE tubos SET propiedad='empresa', cliente_id=?, estado='en_cliente', actualizado_en=? WHERE id=?",
          [cid, ahora(), tid],
        );
        await registrarMovimiento(tubo, "TRANSALI", est, "en_cliente", hoy(), {
          cliente_id: cid,
          observaciones: `Asignado / despacho a ${cli.nombre}`,
        });
      }
      n += 1;
    }
    return json({ ok: true, cantidad: n });
  }

  if (key === "GET /api/catalogo/inicio") {
    if (!puede(u!, "admin")) return err("No tiene permiso para esta acción.", 403);
    const [tubos, articulos, articulos_compra, clientes, plantas, compras, compras_sin_cuit, condiciones] = await Promise.all([
      count("SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1"),
      count("SELECT COUNT(*) AS n FROM articulos WHERE activo=1 AND IFNULL(uso,'venta')!='compra'"),
      count("SELECT COUNT(*) AS n FROM articulos WHERE activo=1 AND uso='compra'"),
      count("SELECT COUNT(*) AS n FROM clientes WHERE IFNULL(activo,1)=1"),
      count("SELECT COUNT(*) AS n FROM proveedores WHERE activo=1 AND IFNULL(clase,'planta')='planta'"),
      count("SELECT COUNT(*) AS n FROM proveedores WHERE activo=1 AND clase='generico'"),
      count("SELECT COUNT(*) AS n FROM proveedores WHERE activo=1 AND clase='generico' AND LENGTH(IFNULL(cuit,''))!=11"),
      count("SELECT COUNT(*) AS n FROM condiciones_pago WHERE IFNULL(activo,1)=1 AND IFNULL(borrado,0)=0").catch(() => 0),
    ]);
    return json({ ok: true, tubos, articulos, articulos_compra, clientes, plantas, compras, compras_sin_cuit, condiciones });
  }

  if (key === "GET /api/catalogo/resumen") {
    if (!puede(u!, "admin")) return err("No tiene permiso para esta acción.", 403);
    const diasBaja = 30;
    const base =
      "FROM tubos t JOIN articulos a ON a.id=t.articulo_id WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1";
    const n = (extra: string, args: (string | number)[] = []) =>
      count(`SELECT COUNT(*) AS n ${base} AND ${extra}`, args);
    const hoyStr = hoy();
    const [alquilados, ph_vencida, lote_vencido, gn, en_planta, en_empresa, baja_rotacion] = await Promise.all([
      n("IFNULL(t.propiedad,'empresa')='empresa' AND t.estado='en_cliente'"),
      n("t.estado IN ('vacio','en_planta') AND IFNULL(t.fecha_vto,'')!='' AND t.fecha_vto<?", [hoyStr]),
      n("t.estado IN ('cargado','en_cliente') AND IFNULL(t.fecha_vto,'')!='' AND t.fecha_vto<?", [hoyStr]),
      n("IFNULL(t.propiedad,'empresa')!='cliente'"),
      n("t.estado='en_planta'"),
      n("t.estado IN ('vacio','cargado')"),
      n(
        `t.estado='en_cliente' AND IFNULL(
           (SELECT MAX(substr(m.fecha,1,10)) FROM movimientos m WHERE m.tubo_id=t.id),
           substr(IFNULL(t.actualizado_en, t.creado_en),1,10)
         ) < date('now', ?)`,
        [`-${diasBaja} days`],
      ),
    ]);
    return json({
      ok: true,
      alquilados,
      ph_vencida,
      lote_vencido,
      gn,
      en_planta,
      en_empresa,
      baja_rotacion,
      dias_baja: diasBaja,
    });
  }

  if (key === "GET /api/catalogo") {
    const tipo = q.get("tipo") || "";
    const qq = (q.get("q") || "").trim();
    const aviso = q.get("aviso") || "";
    const items: Record<string, unknown>[] = [];
    let estadoF = q.get("estado") || "";
    
    if (tipo !== "generico") {
      const where = ["t.activo=1", "IFNULL(a.es_tubo,1)=1"];
      const args: (string | number)[] = [];
      if (aviso === "alquilados") {
        where.push("IFNULL(t.propiedad,'empresa')='empresa'");
        where.push("t.estado='en_cliente'");
      } else if (aviso === "ph") {
        where.push("t.estado IN ('vacio','en_planta')");
        where.push("IFNULL(t.fecha_vto,'')!=''");
        where.push("t.fecha_vto<?");
        args.push(hoy());
      } else if (aviso === "lote") {
        where.push("t.estado IN ('cargado','en_cliente')");
        where.push("IFNULL(t.fecha_vto,'')!=''");
        where.push("t.fecha_vto<?");
        args.push(hoy());
      } else if (aviso === "gn") {
        where.push("IFNULL(t.propiedad,'empresa')!='cliente'");
      } else if (aviso === "planta") {
        where.push("t.estado='en_planta'");
      } else if (aviso === "empresa") {
        where.push("t.estado IN ('vacio','cargado')");
      } else if (aviso === "baja") {
        where.push("t.estado='en_cliente'");
        where.push(`IFNULL(
           (SELECT MAX(substr(m.fecha,1,10)) FROM movimientos m WHERE m.tubo_id=t.id),
           substr(IFNULL(t.actualizado_en, t.creado_en),1,10)
         ) < date('now', '-30 days')`);
      }
      if (estadoF && ESTADOS.includes(estadoF as (typeof ESTADOS)[number])) {
        where.push("t.estado=?");
        args.push(estadoF);
      }
      const prop = q.get("propiedad");
      if (prop === "empresa" || prop === "cliente") {
        where.push("t.propiedad=?");
        args.push(prop);
      }
      if (q.get("cliente_id")) {
        where.push("t.cliente_id=?");
        args.push(Number(q.get("cliente_id")));
      }
      if (qq) {
        where.push(
          "(t.numero LIKE ? OR t.lote LIKE ? OR a.codigo LIKE ? OR a.descripcion LIKE ? OR IFNULL(c.nombre,'') LIKE ? OR IFNULL(t.codigo_proveedor,'') LIKE ? OR IFNULL(a.codigo_proveedor,'') LIKE ? OR IFNULL(a.grupo,'') LIKE ?)",
        );
        const like = `%${qq}%`;
        args.push(like, like, like, like, like, like, like, like);
      }
      for (const t of await fetchTubos(
        `WHERE ${where.join(" AND ")} ORDER BY t.actualizado_en DESC, t.numero LIMIT 200`,
        args,
      )) {
        items.push({ ...t, kind: "tubo" });
      }
    }
    // Si filtran por estado de tubo o aviso, no mezclar genéricos (no tienen estado).
    if (tipo !== "tubo" && !estadoF && !aviso && u && puede(u, "admin", "despacho")) {
      const w = ["a.activo=1", "IFNULL(a.es_tubo,0)=0", "IFNULL(a.uso,'venta')!='compra'"];
      const args: string[] = [];
      if (qq) {
        w.push("(a.codigo LIKE ? OR a.descripcion LIKE ? OR IFNULL(a.grupo,'') LIKE ? OR IFNULL(a.codigo_proveedor,'') LIKE ?)");
        const like = `%${qq}%`;
        args.push(like, like, like, like);
      }
      for (const a of await all(
        `SELECT a.*,
           (SELECT COUNT(*) FROM tubos t WHERE t.articulo_id=a.id AND t.activo=1) AS tubos,
           (SELECT COALESCE(m.creado_en, m.fecha) FROM movimientos m
            WHERE m.articulo_id=a.id
            ORDER BY m.id DESC LIMIT 1) AS ultimo_movimiento,
           (SELECT m.tipo FROM movimientos m
            WHERE m.articulo_id=a.id
            ORDER BY m.id DESC LIMIT 1) AS ultimo_movimiento_tipo
         FROM articulos a WHERE ${w.join(" AND ")} ORDER BY a.codigo LIMIT 150`,
        args,
      )) {
        items.push({ ...a, kind: "generico" });
      }
    }
    return json({ ok: true, items });
  }

  if (key === "POST /api/catalogo/masivo") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const raw = (data.ids as unknown[]) || [];
    const items: { kind: string; id: number }[] = [];
    for (const item of raw) {
      if (item && typeof item === "object" && "id" in item) {
        const o = item as { kind?: string; id: unknown };
        items.push({ kind: String(o.kind || "tubo"), id: Number(o.id) });
      }
    }
    if (!items.length) return err("No hay productos seleccionados.");
    const accion = String(data.accion || "actualizar");
    const campos = (data.campos || {}) as Record<string, unknown>;
    const tipoProducto = () => {
      const tp = String(campos.tipo_producto || "").trim().toLowerCase();
      if (tp === "tubo") return "tubo";
      if (tp === "generico") return "generico";
      return null;
    };
    const aplicarGenerico = async (artId: number) => {
      await run("UPDATE articulos SET es_tubo=0 WHERE id=?", [artId]);
      if (campos.propiedad === "empresa" || campos.propiedad === "cliente") {
        await run("UPDATE articulos SET propiedad_default=? WHERE id=?", [String(campos.propiedad), artId]);
      }
      const tubos = await all("SELECT * FROM tubos WHERE articulo_id=? AND activo=1", [artId]);
      for (const row of tubos) {
        await run("UPDATE tubos SET activo=0, actualizado_en=? WHERE id=?", [ahora(), Number(row.id)]);
        await registrarMovimiento(row as Record<string, unknown>, "BAJA", String(row.estado), String(row.estado), hoy(), {
          observaciones: "Pasó a artículo genérico (edición masiva)",
        });
      }
    };
    const aplicarTubo = async (artId: number) => {
      await run("UPDATE articulos SET es_tubo=1 WHERE id=?", [artId]);
      if (campos.propiedad === "empresa" || campos.propiedad === "cliente") {
        await run("UPDATE articulos SET propiedad_default=? WHERE id=?", [String(campos.propiedad), artId]);
      }
    };
    let n = 0;
    const artsGenerico = new Set<number>();
    for (const it of items) {
      if (it.kind === "generico") {
        const art = await one("SELECT * FROM articulos WHERE id=?", [it.id]);
        if (!art) continue;
        if (accion === "eliminar") {
          await run("UPDATE articulos SET activo=0 WHERE id=?", [it.id]);
          n++;
          continue;
        }
        const tp = tipoProducto();
        if (tp === "generico") {
          await aplicarGenerico(it.id);
          artsGenerico.add(it.id);
        } else if (tp === "tubo") {
          await aplicarTubo(it.id);
        }
        await run(
          "UPDATE articulos SET codigo=?, descripcion=?, grupo=?, capacidad=?, codigo_proveedor=? WHERE id=?",
          [
            campos.codigo ? String(campos.codigo).trim() : String(art.codigo),
            campos.descripcion ? String(campos.descripcion).trim().toUpperCase() : String(art.descripcion),
            campos.grupo ? String(campos.grupo).trim().toUpperCase() : String(art.grupo || ""),
            campos.capacidad ? String(campos.capacidad).trim() : String(art.capacidad || ""),
            campos.codigo_proveedor ? String(campos.codigo_proveedor).trim() : String(art.codigo_proveedor || ""),
            it.id,
          ],
        );
        n++;
      } else {
        const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [it.id]);
        if (!tubo) continue;
        if (accion === "eliminar") {
          await run("UPDATE tubos SET activo=0, actualizado_en=? WHERE id=?", [ahora(), it.id]);
          await registrarMovimiento(tubo, "BAJA", String(tubo.estado), String(tubo.estado), hoy(), {
            observaciones: "Baja masiva",
          });
          n++;
          continue;
        }
        const artId = Number(tubo.articulo_id);
        const tp = tipoProducto();
        if (tp === "generico") {
          if (campos.codigo || campos.descripcion || campos.grupo || campos.capacidad || campos.codigo_proveedor) {
            const art = await one("SELECT * FROM articulos WHERE id=?", [artId]);
            if (art) {
              await run(
                "UPDATE articulos SET codigo=?, descripcion=?, grupo=?, capacidad=?, codigo_proveedor=? WHERE id=?",
                [
                  campos.codigo ? String(campos.codigo).trim() : String(art.codigo),
                  campos.descripcion ? String(campos.descripcion).trim().toUpperCase() : String(art.descripcion),
                  campos.grupo
                    ? String(campos.grupo).trim().toUpperCase()
                    : String(campos.descripcion || art.grupo || "").trim().toUpperCase(),
                  campos.capacidad ? String(campos.capacidad).trim() : String(art.capacidad || ""),
                  campos.codigo_proveedor ? String(campos.codigo_proveedor).trim() : String(art.codigo_proveedor || ""),
                  artId,
                ],
              );
            }
          }
          if (!artsGenerico.has(artId)) {
            await aplicarGenerico(artId);
            artsGenerico.add(artId);
          }
          n++;
          continue;
        }
        if (tp === "tubo") await aplicarTubo(artId);
        const lote = campos.lote ? String(campos.lote).trim().toUpperCase() : String(tubo.lote || "");
        const fecha_vto = campos.fecha_vto ? parseFecha(String(campos.fecha_vto)) : String(tubo.fecha_vto || "");
        await run(
          "UPDATE tubos SET numero=?, lote=?, fecha_vto=?, notas=?, propiedad=?, codigo_proveedor=?, actualizado_en=? WHERE id=?",
          [
            campos.numero ? String(campos.numero).trim() : String(tubo.numero),
            lote,
            fecha_vto,
            campos.notas ? String(campos.notas).trim() : String(tubo.notas || ""),
            campos.propiedad === "cliente" ? "cliente" : campos.propiedad === "empresa" ? "empresa" : String(tubo.propiedad),
            campos.codigo_proveedor ? String(campos.codigo_proveedor).trim() : String(tubo.codigo_proveedor || ""),
            ahora(),
            it.id,
          ],
        );
        if (campos.codigo || campos.descripcion || campos.grupo || campos.capacidad || campos.codigo_proveedor) {
          const art = await one("SELECT * FROM articulos WHERE id=?", [Number(tubo.articulo_id)]);
          if (art) {
            await run(
              "UPDATE articulos SET codigo=?, descripcion=?, grupo=?, capacidad=?, codigo_proveedor=? WHERE id=?",
              [
                campos.codigo ? String(campos.codigo).trim() : String(art.codigo),
                campos.descripcion ? String(campos.descripcion).trim().toUpperCase() : String(art.descripcion),
                campos.grupo ? String(campos.grupo).trim().toUpperCase() : String(art.grupo || ""),
                campos.capacidad ? String(campos.capacidad).trim() : String(art.capacidad || ""),
                campos.codigo_proveedor ? String(campos.codigo_proveedor).trim() : String(art.codigo_proveedor || ""),
                Number(art.id),
              ],
            );
          }
        }
        n++;
      }
    }
    return json({ ok: true, cantidad: n, genericos: artsGenerico.size });
  }

  if (key === "GET /api/tubos") {
    const where = ["t.activo=1", "IFNULL(a.es_tubo,1)=1"];
    const args: (string | number)[] = [];
    const estado = q.get("estado");
    if (estado) {
      const estados = estado.split(",").map((e) => e.trim()).filter((e) => ESTADOS.includes(e as (typeof ESTADOS)[number]));
      if (estados.length === 1) {
        where.push("t.estado=?");
        args.push(estados[0]);
      } else if (estados.length > 1) {
        where.push(`t.estado IN (${estados.map(() => "?").join(",")})`);
        args.push(...estados);
      }
    }
    if (q.get("cliente_id")) {
      where.push("t.cliente_id=?");
      args.push(Number(q.get("cliente_id")));
    }
    if (q.get("articulo_id")) {
      where.push("t.articulo_id=?");
      args.push(Number(q.get("articulo_id")));
    }
    const prop = q.get("propiedad");
    if (prop === "empresa" || prop === "cliente") {
      where.push("t.propiedad=?");
      args.push(prop);
    }
    if (q.has("cuit")) {
      const cuitQ = String(q.get("cuit") || "").replace(/\D/g, "");
      if (cuitQ.length < 2) return json({ ok: true, tubos: [] });
      where.push("REPLACE(REPLACE(IFNULL(c.cuit,''),'-',''),' ','') LIKE ?");
      args.push(`%${cuitQ}%`);
    }
    const qq = (q.get("q") || "").trim();
    if (qq && q.get("solo") === "numero") {
      where.push("(t.numero = ? COLLATE NOCASE OR t.numero LIKE ? COLLATE NOCASE)");
      args.push(qq, `${qq}%`);
    } else if (qq) {
      where.push(
        "(t.numero LIKE ? OR t.lote LIKE ? OR a.codigo LIKE ? OR a.descripcion LIKE ? OR IFNULL(c.nombre,'') LIKE ? OR IFNULL(t.codigo_proveedor,'') LIKE ? OR IFNULL(a.codigo_proveedor,'') LIKE ?)",
      );
      const like = `%${qq}%`;
      args.push(like, like, like, like, like, like, like);
    }
    const tubos = await fetchTubos(`WHERE ${where.join(" AND ")} ORDER BY t.actualizado_en DESC, t.numero LIMIT 200`, args);
    return json({ ok: true, tubos });
  }

  const tuboGet = path.match(/^\/api\/tubos\/(\d+)$/);
  if (method === "GET" && tuboGet) {
    const tid = Number(tuboGet[1]);
    const tubos = await fetchTubos("WHERE t.id=?", [tid]);
    if (!tubos.length) return err("Tubo no encontrado.", 404);
    const movimientos = await all(
      `SELECT m.*, c.nombre AS cliente_nombre, a.codigo AS articulo_codigo
       FROM movimientos m LEFT JOIN clientes c ON c.id=m.cliente_id LEFT JOIN articulos a ON a.id=m.articulo_id
       WHERE m.tubo_id=? ORDER BY m.id DESC`,
      [tid],
    );
    return json({ ok: true, tubo: tubos[0], movimientos });
  }

  if (key === "POST /api/tubos/vincular") {
    if (!puede(u, "admin", "despacho", "reparto")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const codigo_proveedor = String(data.codigo_proveedor || data.codigo || "").trim();
    if (!codigo_proveedor) return err("Falta el código escaneado.");
    let tuboRow = null;
    if (data.tubo_id) {
      tuboRow = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [Number(data.tubo_id)]);
    } else {
      const numero = String(data.numero || "").trim().toUpperCase();
      if (!numero) return err("Indicá el tubo a vincular.");
      tuboRow = await one(
        `SELECT * FROM tubos WHERE activo=1 AND propiedad='empresa'
         AND (UPPER(TRIM(numero))=? OR LTRIM(UPPER(TRIM(numero)),'0')=?)
         ORDER BY id DESC LIMIT 1`,
        [numero, numero.replace(/^0+/, "") || numero],
      );
    }
    if (!tuboRow) return err("No se encontró ese tubo de empresa (GN).", 404);
    if (String(tuboRow.propiedad || "") === "cliente") {
      return err("Solo se pueden vincular tubos de Gasonor (GN), no de cliente.", 403);
    }
    const contexto = String(data.contexto || "planta");
    const estado = String(tuboRow.estado || "");
    if (contexto === "cliente" && estado !== "cargado") {
      return err(`Ese tubo no está cargado en empresa (estado: ${estado}).`);
    }
    // Planta: se permite vincular en cualquier estado (el despacho ya advierte).
    await run(
      "UPDATE tubos SET codigo_proveedor=?, actualizado_en=? WHERE id=?",
      [codigo_proveedor, ahora(), Number(tuboRow.id)],
    );
    const list = await fetchTubos("WHERE t.id=?", [Number(tuboRow.id)]);
    return json({ ok: true, tubo: list[0], codigo: codigo_proveedor });
  }

  if (key === "POST /api/tubos") {
    if (!puede(u, "admin", "despacho", "reparto", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const numero = String(data.numero || "").trim();
    if (!numero) return err("El número de tubo es obligatorio.");
    let estado = String(data.estado || "vacio");
    if (estado !== "cargado" && estado !== "vacio") return err("El alta solo admite estado Cargado o Vacío.");
    const lote = String(data.lote || "").trim().toUpperCase();
    const fecha_vto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : "";
    if (estado === "cargado" && !lote) return err("Los tubos que llegan cargados deben tener lote.");
    let propiedad = String(data.propiedad || "empresa");
    if (propiedad !== "cliente") propiedad = "empresa";
    let cliente_id: number | null = null;
    if (propiedad === "cliente") {
      cliente_id = Number(data.cliente_id);
      if (!cliente_id) return err("Asigná el cliente propietario del tubo.");
    }
    let art = data.articulo_id ? await one("SELECT * FROM articulos WHERE id=? AND activo=1", [Number(data.articulo_id)]) : null;
    const codigo = String(data.codigo || "").trim();
    const grupo = String(data.grupo || data.tipo_gas || "").trim().toUpperCase();
    const capacidad = String(data.capacidad || "").trim();
    let descripcion = String(data.descripcion || grupo || "").trim().toUpperCase();
    const codprov = String(data.codigo_proveedor || codigo || numero).trim();
    if (!art) {
      if (!codigo) return err("El código del artículo es obligatorio.");
      if (!descripcion) descripcion = grupo || codigo;
      art = await one("SELECT * FROM articulos WHERE codigo=?", [codigo]);
      if (art) {
        await run(
          "UPDATE articulos SET es_tubo=1, grupo=?, capacidad=?, propiedad_default=?, codigo_proveedor=? WHERE id=?",
          [grupo || String(art.grupo || ""), capacidad || String(art.capacidad || ""), propiedad, codprov, Number(art.id)],
        );
        art = await one("SELECT * FROM articulos WHERE id=?", [Number(art.id)]);
      } else {
        const ins = await run(
          `INSERT INTO articulos (codigo, descripcion, activo, creado_en, es_tubo, grupo, capacidad, propiedad_default, codigo_proveedor)
           VALUES (?,?,1,?,1,?,?,?,?)`,
          [codigo, descripcion, ahora(), grupo, capacidad, propiedad, codprov],
        );
        art = await one("SELECT * FROM articulos WHERE id=?", [Number(ins.lastInsertRowid)]);
      }
    }
    if (!art!.es_tubo) await run("UPDATE articulos SET es_tubo=1 WHERE id=?", [Number(art!.id)]);
    try {
      const r = await run(
        `INSERT INTO tubos (numero, articulo_id, lote, fecha_vto, estado, cliente_id, notas, activo, creado_en, actualizado_en, propiedad, codigo_proveedor)
         VALUES (?,?,?,?,?,?,?,1,?,?,?,?)`,
        [
          numero,
          Number(art!.id),
          lote,
          fecha_vto,
          estado,
          cliente_id,
          String(data.notas || "").trim(),
          ahora(),
          ahora(),
          propiedad,
          codprov,
        ],
      );
      const tubo = await one("SELECT * FROM tubos WHERE id=?", [Number(r.lastInsertRowid)]);
      await registrarMovimiento(tubo!, "ALTA", null, estado, parseFecha(data.fecha as string), {
        lote,
        fecha_vto,
        cliente_id,
        observaciones: String(data.notas || "").trim(),
      });
      const list = await fetchTubos("WHERE t.id=?", [Number(r.lastInsertRowid)]);
      return json({ ok: true, tubo: list[0] });
    } catch {
      return err("Ya existe un tubo con ese número de trazabilidad.");
    }
  }

  if (method === "PUT" && tuboGet) {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const tid = Number(tuboGet[1]);
    const tubo = await one("SELECT * FROM tubos WHERE id=?", [tid]);
    if (!tubo) return err("Tubo no encontrado.", 404);
    const data = await body(ctx);
    const numero = String(data.numero ?? tubo.numero).trim();
    const lote = String(data.lote ?? tubo.lote ?? "").trim().toUpperCase();
    const fecha_vto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : String(tubo.fecha_vto || "");
    const notas = String(data.notas ?? tubo.notas ?? "").trim();
    const activo = data.activo === undefined ? Number(tubo.activo) : data.activo ? 1 : 0;
    const articulo_id = Number(data.articulo_id ?? tubo.articulo_id);
    let propiedad = String(data.propiedad ?? tubo.propiedad ?? "empresa");
    if (propiedad !== "cliente") propiedad = "empresa";
    const estadoAntes = String(tubo.estado || "");
    let estado = String(data.estado ?? estadoAntes).trim();
    if (!ESTADOS.includes(estado as (typeof ESTADOS)[number])) return err("Estado inválido.");
    let cliente_id = data.cliente_id !== undefined
      ? (data.cliente_id ? Number(data.cliente_id) : null)
      : (tubo.cliente_id != null ? Number(tubo.cliente_id) : null);
    let proveedor_id = data.proveedor_id !== undefined
      ? (data.proveedor_id ? Number(data.proveedor_id) : null)
      : (tubo.proveedor_id != null ? Number(tubo.proveedor_id) : null);
    // Propiedad cliente: cliente_id = dueño (siempre). GN: cliente_id solo si está físicamente en_cliente.
    if (propiedad === "cliente") {
      if (!cliente_id) return err("Asigná el cliente propietario del tubo.");
      const cli = await one("SELECT id FROM clientes WHERE id=? AND activo=1", [cliente_id]);
      if (!cli) return err("Cliente propietario inválido.");
    } else if (estado !== "en_cliente") {
      cliente_id = null;
    }
    if (estado === "en_planta") {
      if (!proveedor_id) return err("Elegí la planta / proveedor donde está el tubo.");
      const prov = await one("SELECT id, nombre FROM proveedores WHERE id=? AND activo=1", [proveedor_id]);
      if (!prov) return err("Planta / proveedor inválido.");
    } else {
      proveedor_id = null;
    }
    const codigo_proveedor = data.codigo_proveedor !== undefined
      ? String(data.codigo_proveedor || "").trim()
      : String(tubo.codigo_proveedor || "");
    const retener = data.retener !== undefined
      ? (data.retener === 1 || data.retener === true || data.retener === "1" ? 1 : 0)
      : Number(tubo.retener || 0);
    try {
      await run(
        `UPDATE tubos SET numero=?, articulo_id=?, lote=?, fecha_vto=?, notas=?, activo=?, propiedad=?,
          cliente_id=?, proveedor_id=?, codigo_proveedor=?, retener=?, estado=?, actualizado_en=? WHERE id=?`,
        [numero, articulo_id, lote, fecha_vto, notas, activo, propiedad, cliente_id, proveedor_id, codigo_proveedor, retener, estado, ahora(), tid],
      );
    } catch {
      return err("Ya existe un tubo con ese número de trazabilidad.");
    }
    if (!activo && tubo.activo) {
      await registrarMovimiento(tubo, "BAJA", estadoAntes, estadoAntes, hoy(), {
        observaciones: "Baja de circulación",
      });
    } else if (estado !== estadoAntes) {
      const tipoMov =
        estado === "en_planta" && estadoAntes !== "en_planta"
          ? "PLANSALI"
          : estadoAntes === "en_planta" && estado === "cargado"
            ? "PLANENTR"
            : "EDICION";
      const obs =
        tipoMov === "PLANSALI"
          ? `Asignado a planta (corrección manual)`
          : tipoMov === "PLANENTR"
            ? `Retorno de planta (corrección manual)`
            : `Corrección de estado: ${estadoAntes || "—"} → ${estado}`;
      await registrarMovimiento(
        { ...tubo, lote, fecha_vto, numero, articulo_id, estado, cliente_id, proveedor_id },
        tipoMov,
        estadoAntes,
        estado,
        hoy(),
        {
          cliente_id,
          observaciones: obs,
        },
      );
    }
    const list = await fetchTubos("WHERE t.id=?", [tid]);
    return json({ ok: true, tubo: list[0] });
  }

  const op = path.match(/^\/api\/operaciones\/(enviar-planta|recibir-planta|cargar-empresa|enviar-cliente|recibir-cliente)$/);
  if (method === "POST" && op) {
    const accion = op[1];
    if (accion === "enviar-cliente" || accion === "recibir-cliente") {
      if (!puede(u, "admin", "despacho", "reparto", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    } else if (!puede(u, "admin", "despacho")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    return operar(accion, await body(ctx), Number(u?.id) || null);
  }

  if (key === "GET /api/movimientos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const where = ["1=1"];
    const args: (string | number)[] = [];
    if (q.get("desde")) {
      where.push("m.fecha >= ?");
      args.push(parseFecha(q.get("desde")));
    }
    if (q.get("hasta")) {
      where.push("m.fecha <= ?");
      args.push(parseFecha(q.get("hasta")));
    }
    if (q.get("tipo")) {
      where.push("m.tipo=?");
      args.push(q.get("tipo")!);
    }
    if (q.get("cliente_id")) {
      where.push("m.cliente_id=?");
      args.push(Number(q.get("cliente_id")));
    }
    const qq = (q.get("q") || "").trim();
    if (qq) {
      where.push(
        "(m.numero LIKE ? OR m.lote LIKE ? OR IFNULL(c.nombre,'') LIKE ? OR a.codigo LIKE ? OR IFNULL(u.nombre,'') LIKE ?)",
      );
      const like = `%${qq}%`;
      args.push(like, like, like, like, like);
    }
    const movimientos = await all(
      `SELECT m.*, a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion,
              c.nombre AS cliente_nombre, u.nombre AS usuario_nombre
       FROM movimientos m
       LEFT JOIN articulos a ON a.id=m.articulo_id
       LEFT JOIN clientes c ON c.id=m.cliente_id
       LEFT JOIN usuarios u ON u.id=m.usuario_id
       WHERE ${where.join(" AND ")} ORDER BY m.fecha DESC, m.id DESC LIMIT 800`,
      args,
    );
    return json({ ok: true, movimientos });
  }

  if (key === "GET /api/informe/expedicion") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const desde = parseFecha(q.get("desde") || `${hoy().slice(0, 8)}01`);
    const hasta = parseFecha(q.get("hasta") || hoy());
    const tipo = q.get("tipo") || "TODOS";
    const labels: Record<string, string> = {
      PLANSALI: "Salida",
      PLANENTR: "Entrada",
      TRANSALI: "SalidaCL",
      TRANSENT: "EntradaCL",
      CARGA: "Carga",
    };
    const where = ["m.fecha >= ?", "m.fecha <= ?", "m.tipo IN ('PLANSALI','PLANENTR','TRANSALI','TRANSENT','CARGA')"];
    const args: string[] = [desde, hasta];
    if (tipo in labels) {
      where.push("m.tipo=?");
      args.push(tipo);
    }
    const filas = await all(
      `SELECT m.fecha, m.tipo, m.numero, m.lote, m.fecha_vto, m.observaciones, m.creado_en,
              a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion,
              COALESCE(NULLIF(TRIM(IFNULL(t.codigo_proveedor,'')), ''), a.codigo_proveedor) AS codigo_proveedor,
              c.nombre AS cliente_nombre, u.nombre AS usuario_nombre,
              substr(IFNULL(m.creado_en, m.fecha), 12, 5) AS hora
       FROM movimientos m
       LEFT JOIN articulos a ON a.id=m.articulo_id
       LEFT JOIN tubos t ON t.id=m.tubo_id
       LEFT JOIN clientes c ON c.id=m.cliente_id
       LEFT JOIN usuarios u ON u.id=m.usuario_id
       WHERE ${where.join(" AND ")} ORDER BY m.fecha, m.id`,
      args,
    );
    for (const r of filas) {
      (r as Record<string, unknown>).movimiento = labels[String(r.tipo)] || r.tipo;
      (r as Record<string, unknown>).nombre =
        r.tipo === "TRANSALI" || r.tipo === "TRANSENT" ? r.cliente_nombre || "" : r.observaciones || "";
    }
    const cfgRows = await all("SELECT clave, valor FROM config");
    const config: Record<string, string> = {};
    for (const r of cfgRows) config[String(r.clave)] = String(r.valor ?? "");
    return json({ ok: true, desde, hasta, tipo, config, generado: ahora(), filas });
  }

  if (key === "GET /api/usuarios") {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.usuarios")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    const rows = await all(
      "SELECT id, usuario, nombre, rol, activo, permisos, creado_en FROM usuarios ORDER BY usuario",
    );
    const usuarios = rows.map((row) => ({
      ...row,
      permisos: parsePermisos(row.permisos, String(row.rol || "")),
    }));
    return json({
      ok: true,
      usuarios,
      roles: [...ROLES],
      roles_info: ROLES_INFO,
      modulos_permisos: MODULOS_PERMISOS,
    });
  }

  if (key === "POST /api/usuarios") {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.usuarios")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    const data = await body(ctx);
    const usuario = String(data.usuario || "").trim().toLowerCase();
    const nombre = String(data.nombre || "").trim();
    const clave = String(data.clave || "");
    if (!usuario || !nombre || clave.length < 4) {
      return err("Usuario, nombre y clave (mín. 4) son obligatorios.");
    }
    const permisosMap = parsePermisos(
      data.permisos && typeof data.permisos === "object" ? data.permisos : {},
      "",
    );
    const permisosJson = serializarPermisos(permisosMap);
    const rol = rolDesdePermisos(permisosMap);
    try {
      const r = await run(
        "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
        [usuario, hashPassword(clave), nombre, rol, permisosJson, ahora()],
      );
      const row = await one("SELECT id, usuario, nombre, rol, activo, permisos FROM usuarios WHERE id=?", [
        Number(r.lastInsertRowid),
      ]);
      return json({
        ok: true,
        usuario: row
          ? { ...row, permisos: parsePermisos(row.permisos, String(row.rol || "")) }
          : null,
      });
    } catch {
      return err("Ese nombre de usuario ya existe.");
    }
  }

  const usrPut = path.match(/^\/api\/usuarios\/(\d+)$/);
  if (method === "PUT" && usrPut) {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.usuarios")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    const uid = Number(usrPut[1]);
    const row = await one("SELECT * FROM usuarios WHERE id=?", [uid]);
    if (!row) return err("Usuario no encontrado.", 404);
    const data = await body(ctx);
    const nombre = String(data.nombre ?? row.nombre).trim();
    const activo = data.activo === undefined ? Number(row.activo) : data.activo ? 1 : 0;
    const permisosMap =
      data.permisos && typeof data.permisos === "object"
        ? parsePermisos(data.permisos, "")
        : parsePermisos(row.permisos, String(row.rol || ""));
    const permisosJson = serializarPermisos(permisosMap);
    const rol = rolDesdePermisos(permisosMap);
    await run("UPDATE usuarios SET nombre=?, rol=?, activo=?, permisos=? WHERE id=?", [
      nombre,
      rol,
      activo,
      permisosJson,
      uid,
    ]);
    if (data.clave) {
      const clave = String(data.clave);
      if (clave.length < 4) return err("La contraseña debe tener al menos 4 caracteres.");
      await run("UPDATE usuarios SET clave=? WHERE id=?", [hashPassword(clave), uid]);
    }
    return json({ ok: true });
  }

  if (method === "DELETE" && usrPut) {
    if (!puede(u, "admin") && !puedePermiso(u, "administracion.usuarios")) {
      return err("No tiene permiso para esta acción.", 403);
    }
    const uid = Number(usrPut[1]);
    if (uid === u.id) return err("No puede eliminarse a sí mismo.");
    const row = await one("SELECT * FROM usuarios WHERE id=?", [uid]);
    if (!row) return err("Usuario no encontrado.", 404);
    const esAdmin =
      String(row.rol) === "admin" ||
      tienePermiso(parsePermisos(row.permisos, String(row.rol || "")), "administracion.usuarios");
    if (esAdmin) {
      const admins = await all("SELECT id, rol, permisos FROM usuarios WHERE activo=1");
      const nAdmin = admins.filter((a) => {
        if (Number(a.id) === uid) return false;
        if (String(a.rol) === "admin") return true;
        return tienePermiso(parsePermisos(a.permisos, String(a.rol || "")), "administracion.usuarios");
      }).length;
      if (nAdmin < 1) return err("No se puede eliminar el último administrador.");
    }
    await run("DELETE FROM usuarios WHERE id=?", [uid]);
    return json({ ok: true });
  }

  if (key === "GET /api/proveedores") {
    const clase = String(q.get("clase") || "");
    let filtro = "p.activo=1";
    if (clase === "planta" || clase === "generico") filtro += " AND IFNULL(p.clase,'planta')=?";
    const rows = await all(
      `SELECT p.*,
        (SELECT COUNT(*) FROM tubos t WHERE t.proveedor_id=p.id AND t.activo=1 AND t.estado='en_planta') AS tubos_en_planta,
        (SELECT COUNT(*) FROM documentos_planta d WHERE d.proveedor_id=p.id AND d.tipo='despacho') AS despachos,
        (SELECT COUNT(*) FROM documentos_planta d WHERE d.proveedor_id=p.id AND d.tipo='recepcion' AND IFNULL(d.estado,'cerrado')!='borrador') AS recepciones
       FROM proveedores p WHERE ${filtro} ORDER BY p.nombre`,
      clase === "planta" || clase === "generico" ? [clase] : [],
    );
    return json({ ok: true, proveedores: rows });
  }

  if (key === "POST /api/proveedores") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const nombre = texto(data.nombre).toUpperCase();
    if (!nombre) return err("El nombre del proveedor es obligatorio.");
    const cuit = cuitProveedor(data.cuit);
    if (cuit === null) return err("El CUIT tiene que tener 11 números.");
    const clase = claseProveedor(data.clase);
    if (!clase) return err("Indicá si es una planta de carga o un proveedor de compra.");
    const codigo = texto(data.codigo).toUpperCase();
    const errCod = await codigoProveedorOcupado(codigo, 0);
    if (errCod) return err(errCod);
    try {
      const r = await run(
        `INSERT INTO proveedores (
          codigo, nombre, direccion, telefono, cuit, fantasia, condicion_iva, email,
          localidad, provincia, codigo_postal, ingresos_brutos, inicio_actividades,
          clase, activo, creado_en
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
        [
          codigo || null,
          nombre,
          texto(data.direccion),
          texto(data.telefono),
          cuit,
          texto(data.fantasia),
          texto(data.condicion_iva),
          texto(data.email),
          texto(data.localidad),
          texto(data.provincia),
          texto(data.codigo_postal),
          texto(data.ingresos_brutos),
          texto(data.inicio_actividades),
          clase,
          ahora(),
        ],
      );
      return json({
        ok: true,
        proveedor: await one("SELECT * FROM proveedores WHERE id=?", [Number(r.lastInsertRowid)]),
      });
    } catch {
      return err("Ya existe ese proveedor.");
    }
  }

  const prv = path.match(/^\/api\/proveedores\/(\d+)$/);
  if (method === "GET" && prv) {
    const pid = Number(prv[1]);
    const row = await one("SELECT * FROM proveedores WHERE id=?", [pid]);
    if (!row) return err("Proveedor no encontrado.", 404);
    const tubos = await fetchTubos(
      "WHERE t.activo=1 AND t.estado='en_planta' AND t.proveedor_id=? AND IFNULL(a.es_tubo,1)=1 ORDER BY t.numero",
      [pid],
    );
    const itemsDesp = await one(
      `SELECT COUNT(*) AS n FROM documento_items i
       JOIN documentos_planta d ON d.id=i.documento_id
       WHERE d.proveedor_id=? AND d.tipo='despacho'`,
      [pid],
    );
    const itemsRec = await one(
      `SELECT COUNT(*) AS n FROM documento_items i
       JOIN documentos_planta d ON d.id=i.documento_id
       WHERE d.proveedor_id=? AND d.tipo='recepcion' AND IFNULL(d.estado,'cerrado')!='borrador'`,
      [pid],
    );
    const docsDesp = await one(
      "SELECT COUNT(*) AS n FROM documentos_planta WHERE proveedor_id=? AND tipo='despacho'",
      [pid],
    );
    const docsRec = await one(
      `SELECT COUNT(*) AS n FROM documentos_planta
       WHERE proveedor_id=? AND tipo='recepcion' AND IFNULL(estado,'cerrado')!='borrador'`,
      [pid],
    );
    const movEnviados = await one(
      "SELECT COUNT(*) AS n FROM movimientos WHERE tipo='PLANSALI' AND IFNULL(observaciones,'') LIKE ?",
      [`%${String(row.nombre || "")}%`],
    );
    const movRecibidos = await one(
      "SELECT COUNT(*) AS n FROM movimientos WHERE tipo='PLANENTR' AND IFNULL(observaciones,'') LIKE ?",
      [`%${String(row.nombre || "")}%`],
    );
    const documentos = await all(
      `SELECT d.*, u.nombre AS usuario_nombre,
              (SELECT COUNT(*) FROM documento_items i WHERE i.documento_id=d.id) AS cantidad
       FROM documentos_planta d
       LEFT JOIN usuarios u ON u.id=d.usuario_id
       WHERE d.proveedor_id=?
       ORDER BY d.id DESC LIMIT 40`,
      [pid],
    );
    const movimientos = await all(
      `SELECT m.*, t.numero AS tubo_numero, a.codigo AS articulo_codigo
       FROM movimientos m
       LEFT JOIN tubos t ON t.id=m.tubo_id
       LEFT JOIN articulos a ON a.id=m.articulo_id
       WHERE m.tipo IN ('PLANSALI','PLANENTR') AND IFNULL(m.observaciones,'') LIKE ?
       ORDER BY m.id DESC LIMIT 50`,
      [`%${String(row.nombre || "")}%`],
    );
    return json({
      ok: true,
      proveedor: row,
      tubos,
      resumen: {
        en_posesion: tubos.length,
        tubos_enviados: Math.max(Number(itemsDesp?.n || 0), Number(movEnviados?.n || 0)),
        tubos_recibidos: Math.max(Number(itemsRec?.n || 0), Number(movRecibidos?.n || 0)),
        documentos_despacho: Number(docsDesp?.n || 0),
        documentos_recepcion: Number(docsRec?.n || 0),
      },
      documentos,
      movimientos,
    });
  }

  if (method === "PUT" && prv) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const pid = Number(prv[1]);
    const row = await one("SELECT * FROM proveedores WHERE id=?", [pid]);
    if (!row) return err("Proveedor no encontrado.", 404);
    const data = await body(ctx);
    const cuit = cuitProveedor(data.cuit ?? row.cuit);
    if (cuit === null) return err("El CUIT tiene que tener 11 números.");
    const claseIn = data.clase === undefined ? String(row.clase || "planta") : claseProveedor(data.clase);
    if (!claseIn) return err("Indicá si es una planta de carga o un proveedor de compra.");
    const prev = (k: string) => texto(data[k] ?? row[k]);
    const codigo = prev("codigo").toUpperCase();
    const errCod = await codigoProveedorOcupado(codigo, pid);
    if (errCod) return err(errCod);
    await run(
      `UPDATE proveedores SET codigo=?, nombre=?, direccion=?, telefono=?, cuit=?, fantasia=?, condicion_iva=?,
        email=?, localidad=?, provincia=?, codigo_postal=?, ingresos_brutos=?, inicio_actividades=?, clase=?, activo=?
       WHERE id=?`,
      [
        codigo || null,
        texto(data.nombre ?? row.nombre).toUpperCase(),
        prev("direccion"),
        prev("telefono"),
        cuit,
        prev("fantasia"),
        prev("condicion_iva"),
        prev("email"),
        prev("localidad"),
        prev("provincia"),
        prev("codigo_postal"),
        prev("ingresos_brutos"),
        prev("inicio_actividades"),
        claseIn,
        data.activo === undefined ? Number(row.activo) : data.activo ? 1 : 0,
        pid,
      ],
    );
    return json({ ok: true, proveedor: await one("SELECT * FROM proveedores WHERE id=?", [pid]) });
  }

  if (key === "POST /api/planta/identificar") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const codigo = String(data.codigo || "").trim();
    const modo = String(data.modo || "despacho");
    const tubo = await buscarTubo(codigo, modo, data.proveedor_id);
    if (!tubo) {
      if (modo === "despacho") {
        return json({
          ok: true,
          resultado: "nuevo",
          codigo,
          tubo: {
            id: null,
            nuevo: true,
            numero: codigo,
            codigo_proveedor: codigo,
            articulo_descripcion: "Envase de cliente (no registrado)",
            estado: "vacio",
            propiedad: "cliente",
          },
        });
      }
      return json({ ok: true, resultado: "no_encontrado", codigo });
    }
    if (modo === "despacho") {
      const estado = String(tubo.estado || "");
      const avisos: string[] = [];
      const lab: Record<string, string> = {
        vacio: "vacío",
        en_planta: "en planta",
        cargado: "cargado",
        en_cliente: "en cliente",
      };
      const num = String(tubo.numero || tubo.codigo_proveedor || codigo);
      if (estado !== "vacio") {
        avisos.push(`El tubo ${num} no está en depósito vacíos (estado: ${lab[estado] || estado}).`);
      }
      if (tubo.cliente_id) {
        const quien = String(tubo.cliente_nombre || `cliente #${tubo.cliente_id}`);
        if (String(tubo.propiedad || "") === "cliente") avisos.push(`Es propiedad de ${quien}.`);
        else avisos.push(`Figura asignado / en poder de ${quien}.`);
      }
      if (avisos.length) {
        return json({
          ok: true,
          resultado: "ok",
          tubo,
          codigo,
          avisos,
          mensaje: avisos.join(" ") + " ¿Proseguir igual?",
          requiere_confirmacion: true,
        });
      }
      return json({ ok: true, resultado: "ok", tubo, codigo });
    }
    if (tubo.estado !== "en_planta") return json({ ok: true, resultado: "no_en_planta", tubo, codigo });
    if (data.proveedor_id && tubo.proveedor_id && Number(tubo.proveedor_id) !== Number(data.proveedor_id)) {
      return json({ ok: true, resultado: "otro_proveedor", tubo, codigo });
    }
    return json({ ok: true, resultado: "ok", tubo, codigo });
  }

  if (key === "POST /api/cliente/identificar") {
    if (!puede(u, "admin", "despacho", "reparto", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const codigo = String(data.codigo || "").trim();
    const modo = String(data.modo || "despacho");
    const clienteId = data.cliente_id ? Number(data.cliente_id) : NaN;
    if (!codigo) return err("Falta el código.");
    if (Number.isFinite(clienteId)) {
      const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [clienteId]);
      if (!cli) return err("Cliente inválido.");
    } else if (modo !== "recepcion") {
      return err("Elegí el cliente.");
    }
    const tubo = await buscarTubo(codigo);
    if (!tubo) return json({ ok: true, resultado: "no_encontrado", codigo });
    if (modo === "despacho") {
      const estado = String(tubo.estado || "");
      const avisos: string[] = [];
      const lab: Record<string, string> = {
        vacio: "vacío",
        en_planta: "en planta",
        cargado: "cargado",
        en_cliente: "en cliente",
      };
      const num = String(tubo.numero || tubo.codigo_proveedor || codigo);
      if (estado !== "cargado") {
        avisos.push(`El tubo ${num} no está cargado en depósito (estado: ${lab[estado] || estado}).`);
      }
      if (Number.isFinite(clienteId) && tubo.cliente_id != null && Number(tubo.cliente_id) !== clienteId) {
        const otro = String(tubo.cliente_nombre || "otro cliente");
        avisos.push(`Está asignado / en poder de ${otro}.`);
      } else if (estado === "en_cliente" && Number.isFinite(clienteId) && Number(tubo.cliente_id) === clienteId) {
        avisos.push(`El tubo ${num} ya figura en este cliente.`);
      }
      if (avisos.length) {
        return json({
          ok: true,
          resultado: "ok",
          tubo,
          codigo,
          avisos,
          mensaje: avisos.join(" ") + " ¿Proseguir igual?",
          requiere_confirmacion: true,
        });
      }
      return json({ ok: true, resultado: "ok", tubo, codigo });
    }
    if (tubo.estado !== "en_cliente") return json({ ok: true, resultado: "no_en_cliente", tubo, codigo });
    if (Number.isFinite(clienteId) && tubo.cliente_id != null && Number(tubo.cliente_id) !== clienteId) {
      return json({ ok: true, resultado: "otro_cliente", tubo, codigo });
    }
    return json({ ok: true, resultado: "ok", tubo, codigo });
  }

  if (key === "GET /api/cliente/deuda") {
    if (!puede(u, "admin", "despacho", "reparto", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const clienteId = Number(q.get("cliente_id"));
    if (!Number.isFinite(clienteId)) return err("Elegí el cliente.");
    const tubos = await fetchTubos(
      "WHERE t.activo=1 AND t.estado='en_cliente' AND t.cliente_id=? AND IFNULL(a.es_tubo,1)=1 ORDER BY t.numero LIMIT 500",
      [clienteId],
    );
    return json({ ok: true, tubos, cantidad: tubos.length });
  }

  if (key === "GET /api/planta/deuda") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    let extra = "WHERE t.activo=1 AND t.estado='en_planta'";
    const args: number[] = [];
    if (q.get("proveedor_id")) {
      extra += " AND t.proveedor_id=?";
      args.push(Number(q.get("proveedor_id")));
    }
    extra += " ORDER BY t.numero";
    return json({ ok: true, tubos: await fetchTubos(extra, args) });
  }

  if (key === "GET /api/planta/resumen") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const totalRow = await one(
      `SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND t.estado='en_planta'`,
    );
    const sinRow = await one(
      `SELECT COUNT(*) AS n FROM tubos t JOIN articulos a ON a.id=t.articulo_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND t.estado='en_planta' AND t.proveedor_id IS NULL`,
    );
    const plantas = await all(
      `SELECT p.id, p.nombre, p.telefono, COUNT(t.id) AS cantidad
       FROM proveedores p
       LEFT JOIN tubos t ON t.proveedor_id=p.id AND t.activo=1 AND t.estado='en_planta'
       WHERE p.activo=1 AND IFNULL(p.clase,'planta')='planta'
       GROUP BY p.id
       ORDER BY cantidad DESC, p.nombre`,
    );
    return json({
      ok: true,
      total: Number(totalRow?.n || 0),
      sin_planta: Number(sinRow?.n || 0),
      plantas,
    });
  }

  if (key === "POST /api/planta/despacho" || key === "POST /api/planta/recepcion") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    return guardarDocumento(u, key.endsWith("despacho") ? "despacho" : "recepcion", await body(ctx));
  }

  if (key === "GET /api/planta/documentos") {
    if (!puede(u, "admin", "despacho")) return err("No tiene permiso para esta acción.", 403);
    const where: string[] = ["1=1"];
    const args: (string | number)[] = [];
    const tipoDoc = String(q.get("tipo") || "").trim();
    const estadoDoc = String(q.get("estado") || "").trim();
    if (tipoDoc === "despacho" || tipoDoc === "recepcion") {
      where.push("d.tipo=?");
      args.push(tipoDoc);
    }
    if (estadoDoc === "borrador" || estadoDoc === "cerrado") {
      where.push("IFNULL(d.estado,'cerrado')=?");
      args.push(estadoDoc);
    }
    const documentos = await all(
      `SELECT d.*, p.nombre AS proveedor_nombre, u.nombre AS usuario_nombre,
              (SELECT COUNT(*) FROM documento_items i WHERE i.documento_id=d.id) AS cantidad
       FROM documentos_planta d JOIN proveedores p ON p.id=d.proveedor_id
       LEFT JOIN usuarios u ON u.id=d.usuario_id
       WHERE ${where.join(" AND ")}
       ORDER BY d.id DESC LIMIT 80`,
      args,
    );
    return json({ ok: true, documentos });
  }

  const docUno = path.match(/^\/api\/planta\/documentos\/(\d+)$/);
  if (method === "DELETE" && docUno) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const docId = Number(docUno[1]);
    const doc = await one("SELECT * FROM documentos_planta WHERE id=?", [docId]);
    if (!doc) return err("Documento no encontrado.", 404);
    if (String(doc.estado || "cerrado") !== "borrador") return err("Solo se puede eliminar un comprobante que todavía no se cerró.");
    await run("DELETE FROM documento_items WHERE documento_id=?", [docId]);
    await run("DELETE FROM documentos_planta WHERE id=?", [docId]);
    return json({ ok: true, id: docId });
  }

  const docItem = path.match(/^\/api\/planta\/documentos\/(\d+)\/items(?:\/(\d+))?$/);
  if (docItem && (method === "POST" || method === "PUT" || method === "DELETE")) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const docId = Number(docItem[1]);
    const doc = await one("SELECT * FROM documentos_planta WHERE id=?", [docId]);
    if (!doc) return err("Documento no encontrado.", 404);
    if (String(doc.estado || "cerrado") !== "borrador") return err("Este comprobante ya está cerrado.");
    if (method === "DELETE") {
      const tid = Number(docItem[2]);
      if (!tid) return err("Falta el tubo a quitar.");
      await run("DELETE FROM documento_items WHERE documento_id=? AND tubo_id=?", [docId, tid]);
      return json({ ok: true });
    }
    const data = await body(ctx);
    if (method === "PUT") {
      const tid = Number(docItem[2]);
      if (!tid) return err("Falta el tubo a modificar.");
      const linea = await one("SELECT id FROM documento_items WHERE documento_id=? AND tubo_id=?", [docId, tid]);
      if (!linea) return err("Ese tubo no está en el comprobante.", 404);
      const numero = texto(data.numero);
      const codp = texto(data.codigo_proveedor);
      if (!numero) return err("El número de tubo es obligatorio.");
      const existe = await one("SELECT id FROM tubos WHERE activo=1 AND numero=? AND id!=?", [numero, tid]);
      if (existe) return err(`Ya existe otro tubo con el número ${numero}.`);
      await run("UPDATE tubos SET numero=?, codigo_proveedor=?, actualizado_en=? WHERE id=?", [numero, codp, ahora(), tid]);
      await run("UPDATE documento_items SET codigo_leido=? WHERE documento_id=? AND tubo_id=?", [codp || numero, docId, tid]);
      return json({ ok: true });
    }
    const tuboId = Number(data.tubo_id || 0);
    const codigo = texto(data.codigo);
    let tubo = tuboId ? await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tuboId]) : null;
    if (!tubo && codigo) {
      tubo = await one(
        "SELECT * FROM tubos WHERE activo=1 AND (numero=? OR IFNULL(codigo_proveedor,'')=?) ORDER BY id DESC",
        [codigo, codigo],
      );
    }
    if (!tubo) return err("No hay un tubo con ese número o código de proveedor.");
    const ya = await one("SELECT id FROM documento_items WHERE documento_id=? AND tubo_id=?", [docId, Number(tubo.id)]);
    if (ya) return err("Ese tubo ya está en el comprobante.");
    await run("INSERT INTO documento_items (documento_id, tubo_id, codigo_leido) VALUES (?,?,?)", [
      docId,
      Number(tubo.id),
      texto(tubo.codigo_proveedor) || texto(tubo.numero),
    ]);
    return json({ ok: true, tubo_id: Number(tubo.id) });
  }

  if (method === "GET" && docUno) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const docId = Number(docUno[1]);
    const doc = await one(
      `SELECT d.*, p.nombre AS proveedor_nombre, u.nombre AS usuario_nombre
       FROM documentos_planta d JOIN proveedores p ON p.id=d.proveedor_id
       LEFT JOIN usuarios u ON u.id=d.usuario_id WHERE d.id=?`,
      [docId],
    );
    if (!doc) return err("Documento no encontrado.", 404);
    const items = await fetchTubos(
      "WHERE t.id IN (SELECT tubo_id FROM documento_items WHERE documento_id=?) ORDER BY t.numero",
      [docId],
    );
    const lineas = await all("SELECT tubo_id, lote, codigo_leido FROM documento_items WHERE documento_id=?", [docId]);
    const porId = new Map(lineas.map((r) => [String(r.tubo_id), r]));
    for (const t of items) {
      const ln = porId.get(String(t.id));
      t.lote_doc = ln ? String(ln.lote || "") : "";
      t.codigo_leido = ln ? String(ln.codigo_leido || "") : "";
    }
    return json({ ok: true, documento: doc, items });
  }

  const docCerrar = path.match(/^\/api\/planta\/documentos\/(\d+)\/cerrar$/);
  if (method === "POST" && docCerrar) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const docId = Number(docCerrar[1]);
    const data = await body(ctx);
    const doc = await one("SELECT * FROM documentos_planta WHERE id=?", [docId]);
    if (!doc) return err("Documento no encontrado.", 404);
    if (String(doc.estado || "cerrado") !== "borrador") return err("Este documento ya está cerrado.");
    const remito = String(data.remito || doc.remito || "").trim();
    if (!remito) {
      return err(
        String(doc.tipo) === "despacho"
          ? "Ingresá el número de comprobante que deja el proveedor."
          : "Ingresá el número de factura del proveedor.",
      );
    }
    const compraIn = data.compra && typeof data.compra === "object" ? (data.compra as Record<string, unknown>) : null;
    if (String(doc.tipo) !== "despacho") {
      if (!compraIn || !String(compraIn.numero || "").trim()) return err("Ingresá el número de factura del proveedor.");
      const impFact = Number(parseImporte(compraIn.importe) || 0);
      if (impFact <= 0) return err("Ingresá el importe de la factura.");
    }
    const items = await all("SELECT * FROM documento_items WHERE documento_id=?", [docId]);
    if (!items.length) return err("El documento no tiene tubos.");
    const fecha = String(doc.fecha || hoy());
    const proveedorId = Number(doc.proveedor_id);
    const prov = await one("SELECT nombre FROM proveedores WHERE id=?", [proveedorId]);
    const planta = String(prov?.nombre || "Planta");
    let cantidad = 0;
    if (String(doc.tipo) === "despacho") {
      for (const it of items) {
        const tid = Number(it.tubo_id);
        const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
        if (!tubo) return err(`Tubo ${tid} no encontrado.`);
        if (String(tubo.propiedad || "empresa") === "cliente") {
          await run("UPDATE tubos SET estado='en_planta', proveedor_id=?, actualizado_en=? WHERE id=?", [proveedorId, ahora(), tid]);
        } else {
          await run("UPDATE tubos SET estado='en_planta', proveedor_id=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [proveedorId, ahora(), tid]);
        }
        await registrarMovimiento(tubo, "PLANSALI", String(tubo.estado), "en_planta", fecha, {
          observaciones: `Remito ${remito} · ${planta}`,
        });
        cantidad += 1;
      }
      const falloDesp = await guardarCompra(u, {
        tipo_comprobante: "comprobante",
        numero: remito,
        fecha,
        importe: "",
        observaciones: `Comprobante de despacho a ${planta}`,
      }, docId, proveedorId);
      if (typeof falloDesp === "string") return err(falloDesp);
    } else {
      const lotesRaw = (data.lotes && typeof data.lotes === "object" ? data.lotes : {}) as Record<string, unknown>;
      const numerosRaw = (data.numeros && typeof data.numeros === "object" ? data.numeros : {}) as Record<string, unknown>;
      const loteComun = String(data.lote || "").trim().toUpperCase();
      const fechaVto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : "";
      for (const it of items) {
        const tid = Number(it.tubo_id);
        const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
        if (!tubo) return err(`Tubo ${tid} no encontrado.`);
        if (String(tubo.estado) !== "en_planta") return err(`El tubo ${tubo.numero} ya no está en planta.`);
        const loteItem = String(lotesRaw[String(tid)] ?? loteComun ?? it.lote ?? "").trim().toUpperCase();
        if (!loteItem) return err(`Falta el lote de carga del tubo ${tubo.numero || tubo.codigo_proveedor}.`);
        const nuevoNumero = String(numerosRaw[String(tid)] ?? "").trim();
        if (!nuevoNumero) return err(`El número de trazabilidad es obligatorio (tubo ${tubo.codigo_proveedor || tubo.numero || tid}).`);
        if (nuevoNumero !== String(tubo.numero)) {
          const existe = await one("SELECT id FROM tubos WHERE activo=1 AND numero=? AND id!=?", [nuevoNumero, tid]);
          if (existe) return err(`Ya existe otro tubo con el número ${nuevoNumero}.`);
        }
        await run(
          "UPDATE tubos SET numero=?, estado='cargado', proveedor_id=NULL, lote=?, fecha_vto=CASE WHEN ?!='' THEN ? ELSE fecha_vto END, actualizado_en=? WHERE id=?",
          [nuevoNumero, loteItem, fechaVto, fechaVto, ahora(), tid],
        );
        await registrarMovimiento({ ...tubo, numero: nuevoNumero, lote: loteItem }, "PLANENTR", "en_planta", "cargado", fecha, {
          lote: loteItem,
          fecha_vto: fechaVto || String(tubo.fecha_vto || ""),
          observaciones: `Remito ${remito} · ${planta}`,
        });
        await run("UPDATE documento_items SET lote=? WHERE documento_id=? AND tubo_id=?", [loteItem, docId, tid]);
        cantidad += 1;
      }
    }
    await run("UPDATE documentos_planta SET remito=?, estado='cerrado', cerrado_por=?, cerrado_en=? WHERE id=?", [
      remito, u.id, ahora(), docId,
    ]);
    if (String(doc.tipo) !== "despacho" && compraIn) {
      const fallo = await guardarCompra(u, compraIn, docId, proveedorId);
      if (typeof fallo === "string") return err(fallo);
      if (data.pago_contado) {
        const medio = String(data.medio_pago || "efectivo") === "transferencia" ? "transferencia" : "efectivo";
        const importe = Number(parseImporte(compraIn.importe) || 0);
        const nxt = await one("SELECT COALESCE(MAX(id),0)+1 AS n FROM pagos_proveedor");
        const numero = `R-${String(Number(nxt?.n || 1)).padStart(6, "0")}`;
        await run(
          `INSERT INTO pagos_proveedor (
            proveedor_id, fecha, importe, medio, numero, cheque_id, observaciones, usuario_id, creado_en
          ) VALUES (?,?,?,?,?,?,?,?,?)`,
          [proveedorId, parseFecha(String(compraIn.fecha || "")), importe, medio, numero, null, `Pago al recibir factura ${remito}`, u.id, ahora()],
        );
      }
    }
    return json({ ok: true, id: docId, cantidad, estado: "cerrado" });
  }

  const docEditar = path.match(/^\/api\/planta\/documentos\/(\d+)\/editar$/);
  if (method === "POST" && docEditar) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const docId = Number(docEditar[1]);
    const data = await body(ctx);
    const doc = await one("SELECT * FROM documentos_planta WHERE id=?", [docId]);
    if (!doc) return err("Documento no encontrado.", 404);
    if (String(doc.tipo) !== "recepcion") return err("Solo se editan recepciones de planta.");
    if (String(doc.estado || "") !== "cerrado") return err("Esta recepción todavía está pendiente.");
    const remito = String(data.remito || doc.remito || "").trim();
    if (!remito) return err("El número de remito es obligatorio.");
    const lotesRaw = (data.lotes && typeof data.lotes === "object" ? data.lotes : {}) as Record<string, unknown>;
    const numerosRaw = (data.numeros && typeof data.numeros === "object" ? data.numeros : {}) as Record<string, unknown>;
    const loteComun = String(data.lote || "").trim().toUpperCase();
    const fechaVto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : "";
    const items = await all("SELECT * FROM documento_items WHERE documento_id=?", [docId]);
    let cantidad = 0;
    for (const it of items) {
      const tid = Number(it.tubo_id);
      const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
      if (!tubo) return err(`Tubo ${tid} no encontrado.`);
      const loteItem = String(lotesRaw[String(tid)] ?? loteComun ?? it.lote ?? tubo.lote ?? "").trim().toUpperCase();
      if (!loteItem) return err(`Falta el lote de carga del tubo ${tubo.numero || tubo.codigo_proveedor}.`);
      const nuevoNumero = String(numerosRaw[String(tid)] ?? tubo.numero ?? "").trim();
      if (!nuevoNumero) return err(`Falta el número de trazabilidad del tubo ${tid}.`);
      if (nuevoNumero !== String(tubo.numero)) {
        const existe = await one("SELECT id FROM tubos WHERE activo=1 AND numero=? AND id!=?", [nuevoNumero, tid]);
        if (existe) return err(`Ya existe otro tubo con el número ${nuevoNumero}.`);
      }
      await run(
        "UPDATE tubos SET numero=?, lote=?, fecha_vto=CASE WHEN ?!='' THEN ? ELSE fecha_vto END, actualizado_en=? WHERE id=?",
        [nuevoNumero, loteItem, fechaVto, fechaVto, ahora(), tid],
      );
      await run("UPDATE documento_items SET lote=? WHERE documento_id=? AND tubo_id=?", [loteItem, docId, tid]);
      cantidad += 1;
    }
    await run("UPDATE documentos_planta SET remito=? WHERE id=?", [remito, docId]);
    return json({ ok: true, id: docId, cantidad });
  }

  if (key === "GET /api/compras/resumen") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const mes = hoy().slice(0, 7);
    const tot = await one("SELECT COUNT(*) AS n, COALESCE(SUM(importe),0) AS s FROM compras");
    const mesRow = await one(
      "SELECT COUNT(*) AS n, COALESCE(SUM(importe),0) AS s FROM compras WHERE substr(fecha,1,7)=?",
      [mes],
    );
    const por = await all(
      `SELECT p.nombre AS proveedor_nombre, COUNT(*) AS n, COALESCE(SUM(c.importe),0) AS importe
       FROM compras c LEFT JOIN proveedores p ON p.id=c.proveedor_id
       GROUP BY c.proveedor_id ORDER BY importe DESC LIMIT 12`,
    );
    return json({
      ok: true,
      total: Number(tot?.s || 0),
      n: Number(tot?.n || 0),
      total_mes: Number(mesRow?.s || 0),
      n_mes: Number(mesRow?.n || 0),
      por_proveedor: por,
    });
  }

  if (key === "GET /api/compras") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    await ensureComprasCols();
    const compras = await all(
      `SELECT c.id, c.proveedor_id, c.documento_planta_id, c.tipo_comprobante, c.numero, c.fecha, c.fecha_registro, c.importe,
              c.observaciones, c.archivo_nombre, c.creado_en, c.condicion_pago, c.fecha_vencimiento, c.compra_origen_id,
              c.letra, c.neto, c.iva, c.impuestos_internos,
              (SELECT COUNT(*) FROM compra_items i WHERE i.compra_id=c.id) AS n_items,
              (SELECT COUNT(*) FROM compra_tubos ct WHERE ct.compra_id=c.id) AS n_tubos,
              p.nombre AS proveedor_nombre, p.codigo AS proveedor_codigo,
              CASE WHEN IFNULL(c.archivo_b64,'')!='' THEN 1 ELSE 0 END AS tiene_archivo,
              o.numero AS origen_numero, o.tipo_comprobante AS origen_tipo
       FROM compras c
       LEFT JOIN proveedores p ON p.id=c.proveedor_id
       LEFT JOIN compras o ON o.id=c.compra_origen_id
       ORDER BY c.fecha DESC, c.id DESC LIMIT 300`,
    );
    return json({ ok: true, compras });
  }

  if (key === "POST /api/compras") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const pid = Number(data.proveedor_id);
    if (!pid) return err("Elegí el proveedor.");
    const prov = await one("SELECT id, nombre, clase FROM proveedores WHERE id=?", [pid]);
    if (!prov) return err("Proveedor inválido.");
    const letra = letraCompra(data.letra);
    const det = Array.isArray(data.items) && data.items.length ? detalleCompra(data.items, letra || "A") : null;
    if (det) {
      if (!det.lineas.length) return err("Cargá al menos una línea con descripción y cantidad.");
      const internos = Math.abs(parseImporte(data.impuestos_internos) ?? 0);
      const total = Math.round((det.total + internos) * 100) / 100;
      data.importe = String(data.tipo_comprobante) === "nota_credito" ? -total : total;
    }
    const llenosNum = (Array.isArray(data.tubos_llenos) ? data.tubos_llenos : []).map((x) => String(x).trim()).filter(Boolean);
    const vaciosNum = (Array.isArray(data.tubos_vacios) ? data.tubos_vacios : []).map((x) => String(x).trim()).filter(Boolean);
    const llenos: Record<string, unknown>[] = [];
    const vacios: Record<string, unknown>[] = [];
    if (llenosNum.length || vaciosNum.length) {
      if (String(prov.clase || "planta") !== "planta") return err("Los tubos llenos/vacíos solo se cargan en proveedores planta.");
      const malos: string[] = [];
      const revisar = async (nums: string[], modo: string, dest: Record<string, unknown>[]) => {
        for (const n of new Set(nums)) {
          const t = await buscarTuboCompra(n);
          const p = problemaTuboCompra(t, modo);
          if (p) malos.push(`${modo === "lleno" ? "Lleno" : "Vacío"} ${n}: ${p}`);
          else dest.push(t!);
        }
      };
      await revisar(llenosNum, "lleno", llenos);
      await revisar(vaciosNum, "vacio", vacios);
      const repetidos = llenos.filter((t) => vacios.some((v) => v.id === t.id));
      for (const t of repetidos) malos.push(`El tubo ${t.numero} está como lleno y como vacío.`);
      if (malos.length) return err("Revisá los tubos: " + malos.join(" · "));
      if (llenos.length && !String(data.lote || "").trim()) return err("Poné el lote de carga de los tubos llenos.");
    }
    const res = await guardarCompra(u, data, data.documento_planta_id ? Number(data.documento_planta_id) : null, pid);
    if (typeof res === "string") return err(res);
    const compraId = res?.id || null;
    if (compraId && (det || letra)) {
      await run("UPDATE compras SET letra=?, neto=?, iva=?, iva_detalle=? WHERE id=?", [
        letra || null,
        det ? det.neto : null,
        det ? det.iva : null,
        det ? JSON.stringify(det.detalle) : null,
        compraId,
      ]);
    }
    if (compraId && det) {
      for (const l of det.lineas) {
        await run(
          `INSERT INTO compra_items (compra_id, articulo_id, codigo, descripcion, cantidad, precio_unitario, iva_alicuota, neto, iva, total)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          [compraId, l.articulo_id, l.codigo, l.descripcion, l.cantidad, l.precio_unitario, l.iva_alicuota, l.neto, l.iva, l.total],
        );
      }
    }
    const avisos: string[] = [];
    if (compraId && (llenos.length || vacios.length)) {
      const ref = `${labelLetraCompra(String(data.tipo_comprobante || "factura"), letra)} ${String(data.numero || "").trim()}`;
      if (llenos.length) {
        const rr = await operar("recibir-planta", {
          fecha: data.fecha,
          observaciones: `Lleno de ${prov.nombre} · ${ref}`,
          items: llenos.map((t) => ({ id: Number(t.id), numero: String(t.numero), lote: String(data.lote || ""), fecha_vto: String(data.fecha_vto || "") })),
        }, Number(u?.id) || null);
        if (!rr.ok) avisos.push("Llenos: " + ((await rr.json().catch(() => ({}))) as { error?: string }).error);
      }
      if (vacios.length) {
        const rr = await operar("enviar-planta", {
          fecha: data.fecha,
          proveedor_id: pid,
          remito: ref,
          ids: vacios.map((t) => Number(t.id)),
        }, Number(u?.id) || null);
        if (!rr.ok) avisos.push("Vacíos: " + ((await rr.json().catch(() => ({}))) as { error?: string }).error);
      }
      for (const t of llenos) {
        await run("INSERT INTO compra_tubos (compra_id, tubo_id, tipo, numero) VALUES (?,?,?,?)", [compraId, Number(t.id), "lleno", String(t.numero)]);
      }
      for (const t of vacios) {
        await run("INSERT INTO compra_tubos (compra_id, tubo_id, tipo, numero) VALUES (?,?,?,?)", [compraId, Number(t.id), "vacio", String(t.numero)]);
      }
    }
    return json({ ok: true, compra_id: compraId, llenos: llenos.length, vacios: vacios.length, avisos });
  }

  if (key === "GET /api/compras/tubo") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const modo = q.get("modo") === "vacio" ? "vacio" : "lleno";
    const t = await buscarTuboCompra(q.get("numero") || "");
    return json({ ok: true, tubo: t, problema: problemaTuboCompra(t, modo) });
  }

  const compraDet = path.match(/^\/api\/compras\/(\d+)$/);
  if (method === "GET" && compraDet) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    await ensureComprasCols();
    const cid = Number(compraDet[1]);
    const compra = await one(
      `SELECT c.id, c.proveedor_id, c.tipo_comprobante, c.letra, c.numero, c.fecha, c.fecha_registro, c.importe, c.neto, c.iva, c.iva_detalle,
              c.impuestos_internos, c.observaciones, c.condicion_pago, c.fecha_vencimiento, p.nombre AS proveedor_nombre, p.codigo AS proveedor_codigo, p.cuit AS proveedor_cuit
       FROM compras c LEFT JOIN proveedores p ON p.id=c.proveedor_id WHERE c.id=?`,
      [cid],
    );
    if (!compra) return err("Compra no encontrada.", 404);
    const items = await all("SELECT * FROM compra_items WHERE compra_id=? ORDER BY id", [cid]);
    const tubos = await all("SELECT tipo, numero FROM compra_tubos WHERE compra_id=? ORDER BY tipo, numero", [cid]);
    return json({ ok: true, compra, items, tubos });
  }

  const compraArch = path.match(/^\/api\/compras\/(\d+)\/archivo$/);
  if (method === "GET" && compraArch) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const row = await one("SELECT archivo_b64, archivo_mime, archivo_nombre FROM compras WHERE id=?", [Number(compraArch[1])]);
    if (!row || !row.archivo_b64) return err("No hay archivo.", 404);
    const bytes = Buffer.from(String(row.archivo_b64), "base64");
    return new Response(bytes, {
      headers: {
        "Content-Type": String(row.archivo_mime || "application/octet-stream"),
        "Content-Disposition": `inline; filename="${String(row.archivo_nombre || "comprobante")}"`,
      },
    });
  }

  if (key === "GET /api/compras/cuentas") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const provs = await all("SELECT id, nombre, cuit FROM proveedores WHERE activo=1 AND IFNULL(clase,'')!='gasto' ORDER BY nombre");
    const cuentas = [];
    let deudaTotal = 0;
    for (const p of provs) {
      const pid = Number(p.id);
      const comp = await one("SELECT COALESCE(SUM(CASE WHEN IFNULL(tipo_comprobante,'')='orden_compra' THEN 0 ELSE importe END),0) AS s FROM compras WHERE proveedor_id=?", [pid]);
      const pag = await one("SELECT COALESCE(SUM(importe),0) AS s FROM pagos_proveedor WHERE proveedor_id=?", [pid]);
      const comprasN = Number(comp?.s || 0);
      const pagosN = Number(pag?.s || 0);
      const deuda = Math.round((comprasN - pagosN) * 100) / 100;
      deudaTotal += deuda;
      cuentas.push({ proveedor_id: pid, nombre: p.nombre, cuit: p.cuit, compras: comprasN, pagos: pagosN, deuda });
    }
    cuentas.sort((a, b) => b.deuda - a.deuda || String(a.nombre).localeCompare(String(b.nombre)));
    return json({ ok: true, cuentas, deuda_total: Math.round(deudaTotal * 100) / 100 });
  }

  const cuentaUna = path.match(/^\/api\/compras\/cuentas\/(\d+)$/);
  if (method === "GET" && cuentaUna) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const pid = Number(cuentaUna[1]);
    const prov = await one("SELECT * FROM proveedores WHERE id=?", [pid]);
    if (!prov) return err("Proveedor no encontrado.", 404);
    const comp = await one("SELECT COALESCE(SUM(CASE WHEN IFNULL(tipo_comprobante,'')='orden_compra' THEN 0 ELSE importe END),0) AS s FROM compras WHERE proveedor_id=?", [pid]);
    const pag = await one("SELECT COALESCE(SUM(importe),0) AS s FROM pagos_proveedor WHERE proveedor_id=?", [pid]);
    const comprasN = Number(comp?.s || 0);
    const pagosN = Number(pag?.s || 0);
    const movimientos = await movimientosProveedor(pid);
    return json({
      ok: true,
      proveedor: prov,
      compras: comprasN,
      pagos: pagosN,
      deuda: Math.round((comprasN - pagosN) * 100) / 100,
      movimientos,
    });
  }

  if (key === "GET /api/compras/historial") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const pid = Number(q.get("proveedor_id") || 0) || null;
    const rows = await movimientosProveedor(pid);
    rows.reverse();
    return json({ ok: true, movimientos: rows.slice(0, 400) });
  }

  if (key === "POST /api/compras/pagos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const generica = [1, true, "1", "true", "si", "sí"].includes(data.generica as never)
      || String(data.tipo || "") === "orden_pago_generica";
    let pid = Number(data.proveedor_id) || 0;
    let prov: Record<string, unknown> | null = null;
    if (!generica) {
      if (!pid) return err("Elegí el proveedor o marcá orden de pago genérica.");
      prov = await one("SELECT * FROM proveedores WHERE id=? AND activo=1", [pid]);
      if (!prov) return err("Proveedor no encontrado.");
    } else {
      let gen = await one("SELECT * FROM proveedores WHERE nombre=? LIMIT 1", ["OP GENÉRICA"]);
      if (!gen) {
        const insG = await run(
          "INSERT INTO proveedores (nombre, direccion, telefono, activo, creado_en, clase) VALUES (?,?,?,1,?,?)",
          ["OP GENÉRICA", "", "", ahora(), "gasto"],
        );
        gen = await one("SELECT * FROM proveedores WHERE id=?", [Number(insG.lastInsertRowid)]);
      }
      pid = Number(gen?.id || 0);
      prov = gen;
    }
    let medio = String(data.medio || "efectivo").trim().toLowerCase();
    if (!["efectivo", "transferencia", "cheque", "echeq"].includes(medio)) return err("Medio de pago inválido.");
    const fecha = parseFecha(String(data.fecha || ""));
    const concepto = String(data.concepto || data.observaciones || "").trim();
    const obs = String(data.observaciones || "").trim();
    if (generica && !concepto) return err("En una orden genérica escribí el concepto.");
    let chequeId: number | null = null;
    let importe = 0;
    if (medio === "cheque" || medio === "echeq") {
      chequeId = Number(data.cheque_id);
      if (!chequeId) return err("Elegí el cheque de la cartera.");
      const cheque = await one("SELECT * FROM cheques WHERE id=?", [chequeId]);
      if (!cheque || String(cheque.estado) !== "en_cartera") return err("Ese cheque no está en cartera.");
      medio = String(cheque.tipo) === "echeq" ? "echeq" : "cheque";
      importe = Math.round(Number(cheque.monto || 0) * 100) / 100;
      if (importe <= 0) return err("El cheque no tiene importe.");
    } else {
      importe = Number(parseImporte(data.importe) || 0);
      if (importe <= 0) return err("Ingresá el importe del pago.");
    }
    const nxt = await one("SELECT COALESCE(MAX(id),0)+1 AS n FROM pagos_proveedor");
    const pref = generica || String(data.tipo || "").includes("orden") ? "OP" : "R";
    const numero = `${pref}-${String(Number(nxt?.n || 1)).padStart(6, "0")}`;
    const tipoPago = generica ? "orden_pago_generica" : "orden_pago";
    const ins = await run(
      `INSERT INTO pagos_proveedor (
        proveedor_id, fecha, importe, medio, numero, cheque_id, observaciones, usuario_id, creado_en, tipo, concepto
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [pid || null, fecha, importe, medio, numero, chequeId, obs, u.id, ahora(), tipoPago, concepto],
    );
    const pagoId = Number(ins.lastInsertRowid);
    if (chequeId) {
      await run(
        `INSERT INTO cheque_endosos (cheque_id, fecha, endosatario, observaciones, usuario_id, creado_en)
         VALUES (?,?,?,?,?,?)`,
        [chequeId, fecha, String(prov?.nombre || concepto || "Orden de pago"), `Pago ${numero}`, u.id, ahora()],
      );
      await run("UPDATE cheques SET estado='endosado', actualizado_en=? WHERE id=?", [ahora(), chequeId]);
    }
    return json({ ok: true, id: pagoId, numero });
  }

  if (key === "GET /api/compras/pagos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const pagos = await all(
      `SELECT g.*, p.nombre AS proveedor_nombre
       FROM pagos_proveedor g LEFT JOIN proveedores p ON p.id=g.proveedor_id
       ORDER BY g.id DESC LIMIT 250`,
    );
    return json({ ok: true, pagos });
  }

  const pagoUno = path.match(/^\/api\/compras\/pagos\/(\d+)$/);
  if (method === "GET" && pagoUno) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const pago = await one(
      `SELECT g.*, p.nombre AS proveedor_nombre, p.cuit AS proveedor_cuit,
              p.direccion AS proveedor_direccion, p.telefono AS proveedor_telefono,
              u.nombre AS usuario_nombre
       FROM pagos_proveedor g
       LEFT JOIN proveedores p ON p.id=g.proveedor_id
       LEFT JOIN usuarios u ON u.id=g.usuario_id
       WHERE g.id=?`,
      [Number(pagoUno[1])],
    );
    if (!pago) return err("Recibo no encontrado.", 404);
    const cheque = pago.cheque_id ? await one("SELECT * FROM cheques WHERE id=?", [Number(pago.cheque_id)]) : null;
    const comp = await one("SELECT COALESCE(SUM(CASE WHEN IFNULL(tipo_comprobante,'')='orden_compra' THEN 0 ELSE importe END),0) AS s FROM compras WHERE proveedor_id=?", [Number(pago.proveedor_id)]);
    const pag = await one("SELECT COALESCE(SUM(importe),0) AS s FROM pagos_proveedor WHERE proveedor_id=?", [Number(pago.proveedor_id)]);
    const deuda = Math.round((Number(comp?.s || 0) - Number(pag?.s || 0)) * 100) / 100;
    const rows = await all("SELECT clave, valor FROM config");
    const empresa: Record<string, string> = {};
    for (const r of rows) empresa[String(r.clave)] = String(r.valor ?? "");
    return json({ ok: true, pago, cheque, deuda, empresa });
  }

  if (key === "POST /api/reparto/tracking") {
    if (u.rol !== "reparto") return err("Solo el rol reparto registra la ubicación.", 403);
    const data = await body(ctx);
    if (data.uso && (data.lat == null || data.lat === "")) {
      await run("UPDATE usuarios SET ultima_vez=? WHERE id=?", [ahora(), u.id]);
      return json({ ok: true, uso: true });
    }
    const lat = Number(data.lat);
    const lng = Number(data.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return err("Ubicación inválida.");
    }
    const precision = Number.isFinite(Number(data.precision)) ? Number(data.precision) : 0;
    const ahoraTxt = ahora();
    const ultimo = await one(
      "SELECT registrado_en FROM reparto_tracking WHERE usuario_id=? ORDER BY id DESC LIMIT 1",
      [u.id],
    );
    if (ultimo && String(ultimo.registrado_en).slice(0, 16) === ahoraTxt.slice(0, 16)) {
      return json({ ok: true, omitido: true });
    }
    await run(
      "INSERT INTO reparto_tracking (usuario_id, lat, lng, precision_m, registrado_en) VALUES (?,?,?,?,?)",
      [u.id, Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6, Math.round(precision * 10) / 10, ahoraTxt],
    );
    await run("UPDATE usuarios SET ultima_vez=?, ultima_lat=?, ultima_lng=? WHERE id=?", [
      ahoraTxt,
      Math.round(lat * 1e6) / 1e6,
      Math.round(lng * 1e6) / 1e6,
      u.id,
    ]);
    return json({ ok: true });
  }

  if (key === "GET /api/reparto/tracking") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const fecha = parseFecha(q.get("fecha") || hoy());
    const choferes = [];
    const usuarios = await all(
      "SELECT id, nombre, ultima_vez, ultima_lat, ultima_lng FROM usuarios WHERE rol='reparto' AND activo=1 ORDER BY nombre",
    );
    for (const chofer of usuarios) {
      const ultimo = await one(
        "SELECT lat, lng, precision_m, registrado_en FROM reparto_tracking WHERE usuario_id=? ORDER BY id DESC LIMIT 1",
        [Number(chofer.id)],
      );
      const puntos = await all(
        `SELECT lat, lng, precision_m, registrado_en FROM reparto_tracking
         WHERE usuario_id=? AND substr(registrado_en,1,10)=? ORDER BY id`,
        [Number(chofer.id), fecha],
      );
      const lista = puntos.slice(-500);
      choferes.push({
        id: chofer.id,
        nombre: chofer.nombre,
        ultimo: ultimo || null,
        uso: chofer.ultima_vez
          ? { registrado_en: chofer.ultima_vez, lat: chofer.ultima_lat, lng: chofer.ultima_lng }
          : null,
        puntos: lista,
        n: puntos.length,
      });
    }
    return json({ ok: true, fecha, choferes });
  }

  if (key === "GET /api/reparto/campos") {
    const raw = await one("SELECT valor FROM config WHERE clave='reparto_campos'");
    const campos = raw?.valor ? JSON.parse(String(raw.valor)) : Object.fromEntries(CAMPOS_REPARTO.map((c) => [c, true]));
    return json({ ok: true, campos });
  }

  if (key === "PUT /api/reparto/campos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const campos = Object.fromEntries(CAMPOS_REPARTO.map((c) => [c, Boolean(data[c] ?? true)]));
    await run(
      "INSERT INTO config (clave, valor) VALUES ('reparto_campos', ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
      [JSON.stringify(campos)],
    );
    return json({ ok: true, campos });
  }

  if (key === "GET /api/repartos") {
    let sql = `SELECT r.*, u.nombre AS chofer,
      (SELECT COUNT(*) FROM reparto_paradas rp WHERE rp.reparto_id=r.id) AS paradas_total,
      (SELECT COUNT(*) FROM reparto_paradas rp WHERE rp.reparto_id=r.id AND IFNULL(rp.completada,0)=1) AS paradas_hechas
      FROM repartos r LEFT JOIN usuarios u ON u.id=r.usuario_id`;
    const args: Array<number | string> = [];
    const where: string[] = [];
    if (u.rol === "reparto") {
      where.push("r.usuario_id=?");
      where.push("substr(r.fecha,1,10)=?");
      args.push(u.id, hoy());
    } else {
      const desde = String(q.get("desde") || "").slice(0, 10);
      const hasta = String(q.get("hasta") || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(desde)) {
        where.push("r.fecha>=?");
        args.push(desde);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
        where.push("r.fecha<=?");
        args.push(hasta);
      }
    }
    if (where.length) sql += " WHERE " + where.join(" AND ");
    sql += " ORDER BY r.fecha DESC, r.id DESC LIMIT 400";
    return json({ ok: true, repartos: await all(sql, args) });
  }

  const rParadaPut = path.match(/^\/api\/repartos\/(\d+)\/paradas\/(\d+)$/);
  if (method === "PUT" && rParadaPut) {
    if (!puede(u, "admin", "reparto")) return err("No tiene permiso para esta acción.", 403);
    const rid = Number(rParadaPut[1]);
    const pid = Number(rParadaPut[2]);
    const row = await one("SELECT * FROM reparto_paradas WHERE id=? AND reparto_id=?", [pid, rid]);
    if (!row) return err("Parada no encontrada.", 404);
    const rep = await one("SELECT * FROM repartos WHERE id=?", [rid]);
    if (!rep) return err("Reparto no encontrado.", 404);
    if (u.rol === "reparto") {
      if (Number(rep.usuario_id) !== Number(u.id) || String(rep.fecha || "").slice(0, 10) !== hoy()) {
        return err("Solo podés ver las tareas que te asignaron para hoy.", 403);
      }
    }
    const data = await body(ctx);
    if ("comentario" in data) {
      let comentario = String(data.comentario || "").trim();
      if (comentario.length > 800) comentario = comentario.slice(0, 800);
      await run("UPDATE reparto_paradas SET comentario=? WHERE id=?", [comentario || null, pid]);
    }
    if ("completada" in data || !("comentario" in data)) {
      const hecha = "completada" in data ? Boolean(data.completada) : !Number(row.completada);
      if (hecha) {
        await run(
          "UPDATE reparto_paradas SET completada=1, completada_en=?, completada_por=? WHERE id=?",
          [ahora(), u.id, pid],
        );
      } else {
        await run(
          "UPDATE reparto_paradas SET completada=0, completada_en=NULL, completada_por=NULL WHERE id=?",
          [pid],
        );
      }
    }
    const tot = await one(
      "SELECT COUNT(*) AS n, SUM(CASE WHEN completada=1 THEN 1 ELSE 0 END) AS hechas FROM reparto_paradas WHERE reparto_id=?",
      [rid],
    );
    const n = Number(tot?.n || 0);
    const hechas = Number(tot?.hechas || 0);
    const estado = n && hechas >= n ? "completado" : hechas > 0 ? "en_curso" : "abierto";
    await run("UPDATE repartos SET estado=? WHERE id=?", [estado, rid]);
    const raw = await one("SELECT valor FROM config WHERE clave='reparto_campos'");
    const campos = raw?.valor ? JSON.parse(String(raw.valor)) : {};
    const paradas = await paradasDe(rid, campos, String(u.rol));
    const parada = paradas.find((x) => Number(x.id) === pid) || null;
    return json({ ok: true, parada, estado, hechas, total: n });
  }

  const rGet = path.match(/^\/api\/repartos\/(\d+)$/);
  if (method === "GET" && rGet) {
    const rid = Number(rGet[1]);
    const r = await one(
      "SELECT r.*, u.nombre AS chofer FROM repartos r LEFT JOIN usuarios u ON u.id=r.usuario_id WHERE r.id=?",
      [rid],
    );
    if (!r) return err("Reparto no encontrado.", 404);
    if (u.rol === "reparto") {
      if (Number(r.usuario_id) !== Number(u.id) || String(r.fecha || "").slice(0, 10) !== hoy()) {
        return err("Solo podés ver las tareas que te asignaron para hoy.", 403);
      }
    }
    const raw = await one("SELECT valor FROM config WHERE clave='reparto_campos'");
    const campos = raw?.valor ? JSON.parse(String(raw.valor)) : {};
    return json({ ok: true, reparto: r, paradas: await paradasDe(rid, campos, u.rol) });
  }

  if (key === "POST /api/repartos") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = await body(ctx);
    const fecha = parseFecha(data.fecha as string);
    const usuario_id = data.usuario_id ? Number(data.usuario_id) : null;
    const r = await run(
      "INSERT INTO repartos (fecha, usuario_id, creado_por, estado, observaciones, creado_en) VALUES (?,?,?,'abierto',?,?)",
      [fecha, usuario_id, u.id, String(data.observaciones || "").trim(), ahora()],
    );
    const rid = Number(r.lastInsertRowid);
    const paradas = (data.paradas || []) as Record<string, unknown>[];
    let i = 1;
    for (const parada of paradas) {
      const cid = Number(parada.cliente_id) || 0;
      const lugar = String(parada.lugar || parada.nombre || "").trim();
      const direccion = String(parada.direccion || "").trim();
      const localidad = String(parada.localidad || "").trim();
      const telefono = String(parada.telefono || "").trim();
      if (!cid && !lugar) continue;
      const pc = await run(
        "INSERT INTO reparto_paradas (reparto_id, cliente_id, orden, lugar, direccion, localidad, telefono) VALUES (?,?,?,?,?,?,?)",
        [rid, cid, Number(parada.orden || i), lugar || null, direccion || null, localidad || null, telefono || null],
      );
      const pid = Number(pc.lastInsertRowid);
      for (const tar of (parada.tareas || []) as Record<string, unknown>[]) {
        const tipo = TAREAS.includes(String(tar.tipo)) ? String(tar.tipo) : "tarea";
        await run("INSERT INTO reparto_tareas (parada_id, tipo, detalle) VALUES (?,?,?)", [
          pid,
          tipo,
          String(tar.detalle || "").trim(),
        ]);
      }
      i += 1;
    }
    return json({ ok: true, id: rid });
  }

  const rPut = path.match(/^\/api\/repartos\/(\d+)$/);
  if (rPut && method === "PUT") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const rid = Number(rPut[1]);
    const rep = await one("SELECT * FROM repartos WHERE id=?", [rid]);
    if (!rep) return err("Reparto no encontrado.", 404);
    const data = await body(ctx);
    const fecha = parseFecha(data.fecha as string);
    const usuario_id = data.usuario_id ? Number(data.usuario_id) : null;
    await run(
      "UPDATE repartos SET fecha=?, usuario_id=?, observaciones=? WHERE id=?",
      [fecha, usuario_id, String(data.observaciones || "").trim() || null, rid],
    );
    const viejas = await all("SELECT id FROM reparto_paradas WHERE reparto_id=?", [rid]);
    for (const p of viejas) {
      await run("DELETE FROM reparto_tareas WHERE parada_id=?", [Number(p.id)]);
    }
    await run("DELETE FROM reparto_paradas WHERE reparto_id=?", [rid]);
    const paradas = (data.paradas || []) as Record<string, unknown>[];
    let i = 1;
    for (const parada of paradas) {
      const cid = Number(parada.cliente_id) || 0;
      const lugar = String(parada.lugar || parada.nombre || "").trim();
      const direccion = String(parada.direccion || "").trim();
      const localidad = String(parada.localidad || "").trim();
      const telefono = String(parada.telefono || "").trim();
      if (!cid && !lugar) continue;
      const pc = await run(
        "INSERT INTO reparto_paradas (reparto_id, cliente_id, orden, lugar, direccion, localidad, telefono) VALUES (?,?,?,?,?,?,?)",
        [rid, cid, Number(parada.orden || i), lugar || null, direccion || null, localidad || null, telefono || null],
      );
      const pid = Number(pc.lastInsertRowid);
      for (const tar of (parada.tareas || []) as Record<string, unknown>[]) {
        const tipo = TAREAS.includes(String(tar.tipo)) ? String(tar.tipo) : "tarea";
        await run("INSERT INTO reparto_tareas (parada_id, tipo, detalle) VALUES (?,?,?)", [
          pid,
          tipo,
          String(tar.detalle || "").trim(),
        ]);
      }
      i += 1;
    }
    return json({ ok: true, id: rid });
  }

  return err("Ruta no encontrada.", 404);
}

async function operar(accion: string, data: Record<string, unknown>, usuarioId: number | null = null) {
  const [origen, destino, tipo] = TRANS[accion];
  const fecha = parseFecha(data.fecha as string);
  const observaciones = String(data.observaciones || "").trim();
  const uid = { usuario_id: usuarioId };

  if (accion === "recibir-planta") {
    let items = (data.items || []) as { id: number; lote?: string; fecha_vto?: string; numero?: string }[];
    if (!items.length) {
      const lote_comun = String(data.lote || "").trim().toUpperCase();
      const vto_comun = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : "";
      items = idsFrom(data).map((id) => ({ id, lote: lote_comun, fecha_vto: vto_comun }));
    }
    if (!items.length) return err("Seleccione al menos un tubo.");
    for (const item of items) {
      const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [Number(item.id)]);
      if (!tubo) return err(`Tubo ${item.id} no encontrado.`);
      if (tubo.estado !== origen) return err(`El tubo ${tubo.numero} no está en planta.`);
      const lote = String(item.lote || data.lote || "").trim().toUpperCase();
      const fecha_vto = item.fecha_vto || data.fecha_vto ? parseFecha(String(item.fecha_vto || data.fecha_vto)) : "";
      if (!lote) return err(`El tubo ${tubo.numero} necesita lote al volver de planta.`);
      let nuevo_numero = String(item.numero || "").trim();
      if (!nuevo_numero) {
        return err(`El número de trazabilidad es obligatorio (tubo ${tubo.codigo_proveedor || tubo.numero || item.id}).`);
      }
      if (nuevo_numero !== String(tubo.numero || "")) {
        const existe = await one("SELECT id FROM tubos WHERE activo=1 AND numero=? AND id!=?", [
          nuevo_numero,
          Number(item.id),
        ]);
        if (existe) return err(`Ya existe otro tubo con el número ${nuevo_numero}.`);
      }
      await run("UPDATE tubos SET numero=?, estado=?, lote=?, fecha_vto=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [
        nuevo_numero,
        destino,
        lote,
        fecha_vto,
        ahora(),
        Number(item.id),
      ]);
      await registrarMovimiento({ ...tubo, numero: nuevo_numero, lote }, tipo, origen, destino, fecha, {
        lote,
        fecha_vto,
        observaciones: String(data.observaciones || "").trim() || "Retorno de planta (ciclo)",
        ...uid,
      });
    }
    return json({ ok: true, cantidad: items.length });
  }

  const ids = idsFrom(data);
  if (!ids.length) return err("Seleccione al menos un tubo.");
  let cliente_id: number | null = null;
  if (accion === "enviar-cliente") {
    cliente_id = Number(data.cliente_id);
    if (!cliente_id) return err("Debe elegir el cliente destino.");
    const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [cliente_id]);
    if (!cli) return err("Cliente inválido.");
  }
  let proveedor_id: number | null = null;
  let proveedor_nombre = "";
  if (accion === "enviar-planta") {
    const raw = data.proveedor_id;
    if (raw != null && raw !== "" && raw !== 0 && raw !== "0") {
      proveedor_id = Number(raw);
      if (!Number.isFinite(proveedor_id)) return err("Proveedor / planta inválido.");
      const prov = await one("SELECT id, nombre FROM proveedores WHERE id=? AND activo=1", [proveedor_id]);
      if (!prov) return err("Proveedor / planta inválido.");
      proveedor_nombre = String(prov.nombre || "");
    } else {
      return err("Debe elegir la planta destino.");
    }
  }
  const remito = String(data.remito || "").trim();
  for (const tid of ids) {
    const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
    if (!tubo) return err(`Tubo ${tid} no encontrado.`);
    if (accion === "enviar-planta") {
      // Cualquier estado (UI ya advertó si no estaba vacío).
    } else if (accion === "enviar-cliente") {
      // Cualquier estado (UI ya advertó si no estaba cargado / otro cliente).
    } else if (tubo.estado !== origen) {
      return err(`El tubo ${tubo.numero} no está en el estado esperado.`);
    }
    if (accion === "enviar-cliente") {
      let obsCli = observaciones;
      if (remito) obsCli = (`Remito ${remito}` + (observaciones ? ` · ${observaciones}` : "")).trim();
      await run("UPDATE tubos SET estado=?, cliente_id=?, actualizado_en=? WHERE id=?", [
        destino,
        cliente_id,
        ahora(),
        tid,
      ]);
      await registrarMovimiento(tubo, tipo, String(tubo.estado), destino, fecha, {
        cliente_id,
        lote: String(tubo.lote || ""),
        fecha_vto: String(tubo.fecha_vto || ""),
        observaciones: obsCli,
        ...uid,
      });
    } else if (accion === "enviar-planta") {
      const partes: string[] = [];
      if (remito) partes.push(`Remito ${remito}`);
      if (proveedor_nombre) partes.push(proveedor_nombre);
      if (observaciones) partes.push(observaciones);
      if (String(tubo.estado) !== "vacio") partes.push(`Salía de ${tubo.estado}`);
      if (String(tubo.propiedad || "empresa") === "cliente") {
        await run("UPDATE tubos SET estado=?, proveedor_id=?, actualizado_en=? WHERE id=?", [
          destino,
          proveedor_id,
          ahora(),
          tid,
        ]);
      } else {
        await run("UPDATE tubos SET estado=?, proveedor_id=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [
          destino,
          proveedor_id,
          ahora(),
          tid,
        ]);
      }
      await registrarMovimiento(tubo, tipo, String(tubo.estado), destino, fecha, {
        observaciones: partes.join(" · ") || "Envío a planta",
        ...uid,
      });
    } else if (accion === "cargar-empresa") {
      const lote = String(data.lote || tubo.lote || "").trim().toUpperCase();
      const fecha_vto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : String(tubo.fecha_vto || "");
      await run("UPDATE tubos SET estado=?, lote=?, fecha_vto=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [
        destino,
        lote,
        fecha_vto,
        ahora(),
        tid,
      ]);
      await registrarMovimiento(tubo, tipo, origen, destino, fecha, { lote, fecha_vto, observaciones, ...uid });
    } else {
      await run("UPDATE tubos SET estado=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [destino, ahora(), tid]);
      await registrarMovimiento(tubo, tipo, origen, destino, fecha, {
        cliente_id: accion === "recibir-cliente" ? Number(tubo.cliente_id) : null,
        observaciones,
        ...uid,
      });
    }
  }
  return json({ ok: true, cantidad: ids.length });
}

async function asegurarNoreg() {
  const row = await one("SELECT * FROM articulos WHERE codigo='NOREG'");
  if (row) {
    // Debe ser tubo (entra en rotación / inicio / filtro estado). Si quedó como genérico, lo corregimos.
    if (!Number(row.es_tubo || 0)) {
      await run(
        `UPDATE articulos SET es_tubo=1,
           grupo=COALESCE(NULLIF(grupo,''),'CLIENTES'),
           propiedad_default=COALESCE(NULLIF(propiedad_default,''),'cliente'),
           codigo_proveedor=COALESCE(NULLIF(codigo_proveedor,''),'NOREG')
         WHERE id=?`,
        [Number(row.id)],
      );
      return one("SELECT * FROM articulos WHERE id=?", [Number(row.id)]);
    }
    return row;
  }
  const r = await run(
    `INSERT INTO articulos (codigo, descripcion, activo, creado_en, es_tubo, grupo, propiedad_default, codigo_proveedor)
     VALUES ('NOREG', 'ENVASE CLIENTE NO REGISTRADO', 1, ?, 1, 'CLIENTES', 'cliente', 'NOREG')`,
    [ahora()],
  );
  return one("SELECT * FROM articulos WHERE id=?", [Number(r.lastInsertRowid)]);
}

async function guardarDocumento(u: Usuario, tipo: string, data: Record<string, unknown>) {
  const proveedor_id = Number(data.proveedor_id);
  if (!proveedor_id) return err("Debe elegir el proveedor.");
  const ids = idsFrom(data).filter((n) => n > 0);
  const nuevos = ((data.codigos_nuevos as unknown[]) || [])
    .map((c) => String(c || "").trim())
    .filter(Boolean);
  if (tipo === "despacho") {
    if (!ids.length && !nuevos.length) return err("La lista de tubos está vacía.");
  } else if (!ids.length) {
    return err("La lista de tubos está vacía.");
  }
  const prov = await one("SELECT * FROM proveedores WHERE id=? AND activo=1", [proveedor_id]);
  if (!prov) return err("Proveedor inválido.");
  const remito = String(data.remito || "").trim();
  const obs = String(data.observaciones || "").trim();
  let fecha = parseFecha(data.fecha as string);
  let hora = String(data.hora || ahora().slice(11, 16));
  const lote = String(data.lote || "").trim().toUpperCase();
  const fecha_vto = data.fecha_vto ? parseFecha(String(data.fecha_vto)) : "";
  if (!puedeConceptos(u)) {
    fecha = parseFecha(ahora().slice(0, 10));
    hora = ahora().slice(11, 16);
  }
  const lotesRaw = (data.lotes && typeof data.lotes === "object" ? data.lotes : {}) as Record<string, unknown>;
  const borrador = Boolean(data.borrador) || String(u.rol || "") === "despacho";
  if (tipo === "despacho" && nuevos.length) {
    const art = await asegurarNoreg();
    const tnow = ahora();
    for (const codigo of nuevos) {
      const existe = await buscarTubo(codigo);
      if (existe) {
        ids.push(Number(existe.id));
        continue;
      }
      const ins = await run(
        `INSERT INTO tubos (numero, articulo_id, lote, fecha_vto, estado, cliente_id, notas, activo, creado_en, actualizado_en, propiedad, codigo_proveedor)
         VALUES (?, ?, '', '', 'vacio', NULL, 'Alta al despachar a planta (no estaba registrado)', 1, ?, ?, 'cliente', ?)`,
        [codigo, Number(art!.id), tnow, tnow, codigo],
      );
      const tuboAlta = await one("SELECT * FROM tubos WHERE id=?", [Number(ins.lastInsertRowid)]);
      await registrarMovimiento(tuboAlta!, "ALTA", null, "vacio", fecha, {
        observaciones: "Envase de cliente no registrado, alta en despacho a planta",
      });
      ids.push(Number(ins.lastInsertRowid));
    }
  }
  const estadoDoc = borrador ? "borrador" : "cerrado";
  if (tipo === "recepcion" && !borrador && !remito) {
    return err("El número de remito es obligatorio al cerrar la recepción.");
  }
  const doc = await run(
    `INSERT INTO documentos_planta (tipo, proveedor_id, usuario_id, remito, fecha, hora, observaciones, creado_en, estado)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [tipo, proveedor_id, u.id, remito, fecha, hora, obs, ahora(), estadoDoc],
  );
  const doc_id = Number(doc.lastInsertRowid);
  const vistos = new Set<number>();
  let cantidad = 0;
  for (const tid of ids) {
    if (vistos.has(tid)) continue;
    vistos.add(tid);
    const tubo = await one("SELECT * FROM tubos WHERE id=? AND activo=1", [tid]);
    if (!tubo) return err(`Tubo ${tid} no encontrado.`);
    if (tipo === "despacho") {
      if (borrador) {
        await run("INSERT INTO documento_items (documento_id, tubo_id, codigo_leido) VALUES (?,?,?)", [
          doc_id,
          tid,
          String(tubo.codigo_proveedor || tubo.numero),
        ]);
        cantidad += 1;
        continue;
      }
      // Cualquier estado: la UI ya pidió confirmación si no estaba vacío.
      if (String(tubo.propiedad || "empresa") === "cliente") {
        await run("UPDATE tubos SET estado='en_planta', proveedor_id=?, actualizado_en=? WHERE id=?", [
          proveedor_id,
          ahora(),
          tid,
        ]);
      } else {
        await run("UPDATE tubos SET estado='en_planta', proveedor_id=?, cliente_id=NULL, actualizado_en=? WHERE id=?", [
          proveedor_id,
          ahora(),
          tid,
        ]);
      }
      await registrarMovimiento(tubo, "PLANSALI", String(tubo.estado), "en_planta", fecha, {
        observaciones:
          (remito ? `Remito ${remito}` : "Despacho a planta") +
          (String(tubo.estado) !== "vacio" ? ` · Salía de ${tubo.estado}` : ""),
      });
    } else {
      if (tubo.estado !== "en_planta") return err(`El tubo ${tubo.numero} no está en planta: primero hay que despacharlo.`);
      if (tubo.proveedor_id && Number(tubo.proveedor_id) !== Number(proveedor_id)) {
        return err(`El tubo ${tubo.numero} está en otra planta.`);
      }
      if (borrador) {
        await run("INSERT INTO documento_items (documento_id, tubo_id, codigo_leido) VALUES (?,?,?)", [
          doc_id,
          tid,
          String(tubo.codigo_proveedor || tubo.numero),
        ]);
        cantidad += 1;
        continue;
      }
      const loteTubo = String(lotesRaw[String(tid)] ?? lotesRaw[tid] ?? lote ?? "").trim().toUpperCase();
      if (!loteTubo) return err(`Falta el número de lote del tubo ${tubo.numero}.`);
      await run(
        "UPDATE tubos SET estado='cargado', proveedor_id=NULL, lote=?, fecha_vto=CASE WHEN ?!='' THEN ? ELSE fecha_vto END, actualizado_en=? WHERE id=?",
        [loteTubo, fecha_vto, fecha_vto, ahora(), tid],
      );
      await registrarMovimiento(tubo, "PLANENTR", "en_planta", "cargado", fecha, {
        lote: loteTubo,
        fecha_vto: fecha_vto || String(tubo.fecha_vto || ""),
        observaciones: remito ? `Remito ${remito}` : "Recepción de planta",
      });
      await run("INSERT INTO documento_items (documento_id, tubo_id, codigo_leido, lote) VALUES (?,?,?,?)", [
        doc_id,
        tid,
        String(tubo.codigo_proveedor || tubo.numero),
        loteTubo,
      ]);
      cantidad += 1;
      continue;
    }
    await run("INSERT INTO documento_items (documento_id, tubo_id, codigo_leido) VALUES (?,?,?)", [
      doc_id,
      tid,
      String(tubo.codigo_proveedor || tubo.numero),
    ]);
    cantidad += 1;
  }
  return json({ ok: true, id: doc_id, cantidad, borrador, estado: estadoDoc });
}

async function paradasDe(rid: number, campos: Record<string, boolean>, rol: string) {
  const paradas = [];
  for (const p of await all(
    `SELECT rp.id, rp.reparto_id, rp.cliente_id, rp.orden, rp.completada, rp.completada_en,
            rp.completada_por, rp.comentario, rp.lugar, rp.direccion AS lugar_direccion,
            rp.localidad AS lugar_localidad, rp.telefono AS lugar_telefono,
            c.nombre AS cli_nombre, c.direccion AS cli_direccion, c.direccion_reparto AS cli_dir_reparto,
            c.telefono AS cli_telefono, c.localidad AS cli_localidad, c.codigo
     FROM reparto_paradas rp
     LEFT JOIN clientes c ON c.id=rp.cliente_id AND rp.cliente_id>0
     WHERE rp.reparto_id=? ORDER BY rp.orden, rp.id`,
    [rid],
  )) {
    const conCliente = Number(p.cliente_id) > 0;
    const dirCliente = String(p.lugar_direccion || p.cli_dir_reparto || p.cli_direccion || "").trim();
    const item: Record<string, unknown> = {
      ...p,
      nombre: conCliente ? (p.cli_nombre || p.lugar || "Cliente") : (p.lugar || "Parada"),
      direccion: conCliente ? dirCliente : (p.lugar_direccion || ""),
      telefono: conCliente ? (p.cli_telefono || p.lugar_telefono || "") : (p.lugar_telefono || ""),
      localidad: conCliente ? "" : (p.lugar_localidad || ""),
    };
    if (rol === "reparto") {
      if (!campos.direccion) item.direccion = "";
      if (!campos.telefono) item.telefono = "";
      if (!campos.localidad) item.localidad = "";
    }
    item.tareas = await all("SELECT * FROM reparto_tareas WHERE parada_id=? ORDER BY id", [Number(p.id)]);
    if (conCliente && (rol !== "reparto" || campos.tubos)) {
      item.tubos = await all(
        `SELECT t.numero, t.codigo_proveedor, a.descripcion FROM tubos t JOIN articulos a ON a.id=t.articulo_id
         WHERE t.cliente_id=? AND t.estado='en_cliente' AND t.activo=1`,
        [Number(p.cliente_id)],
      );
    } else item.tubos = [];
    paradas.push(item);
  }
  return paradas;
}
