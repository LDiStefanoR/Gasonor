import type { APIContext } from "astro";
import { all, one, run } from "./db";
import { puede, puedePermiso, type Usuario } from "./auth";
import { ahora, hoy } from "./tiempo";
import { armarLibroIva, armarLibroIvaDigitalArca, informeIvaVentas, nombreLibroIva } from "./libroIva";

function puedeOs(u: Usuario | null | undefined) {
  return puede(u, "admin", "cobrador", "despacho", "reparto") || puedePermiso(u, "cajas.ordenes_servicio");
}

const GASES: [string, string, number][] = [
  ["oxigeno", "Oxígeno", 1],
  ["oxigeno_medicinal", "Oxígeno medicinal", 2],
  ["co2", "CO2", 3],
  ["nitrogeno", "Nitrógeno", 4],
  ["argon", "Argón", 5],
  ["athal", "Athal", 6],
  ["helio", "Helio", 7],
  ["acetileno", "Acetileno", 8],
];

function slugGas(nombre: string): string {
  return String(nombre || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);
}

function parseFecha(valor?: string | null) {
  const s = String(valor || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return hoy();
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

/** true = cuenta corriente / genera deuda; false = contado. */
function parseGeneraDeuda(v: unknown): boolean {
  if (v === true || v === 1 || v === "1") return true;
  if (v === false || v === 0 || v === "0" || v == null || v === "") return false;
  const n = Number(v);
  if (Number.isFinite(n)) return n !== 0;
  const s = String(v).trim().toLowerCase();
  return s === "true" || s === "si" || s === "sí" || s === "cuenta";
}

const CAJA_SCHEMA_VER = "13";
let cajaReady = false;

/** Precio de carga mínima (cantidades < 1 m³/kg). */
const PRECIOS_MINIMOS_GAS: Record<string, number> = {
  nitrogeno: 8000,
  oxigeno: 8000,
  oxigeno_medicinal: 10000,
  co2: 3500,
  athal: 30000,
  argon: 30000,
  helio: 100000,
};

const MEDIOS_PAGO_SEED: [string, string, number, number, number][] = [
  ["efectivo", "Efectivo", 1, 1, 1],
  ["transferencia", "Transferencia", 2, 1, 1],
  ["tarjeta", "Tarjeta", 3, 1, 0],
  ["cheque", "Cheque", 4, 1, 1],
  ["echeq", "ECHEQ", 5, 1, 0],
];

const SERVICIOS_PRECIO_SEED: [string, string, number, number][] = [
  ["serv:robinete", "Cambio de robinete", 65000, 90],
  ["serv:ph_chico", "PH tubo ≤ 3 m³", 30000, 91],
  ["serv:ph_grande", "PH tubo > 3 m³", 40000, 92],
  ["serv:cambio_gas_chico", "Cambio de gas ≤ 3 m³", 90000, 93],
  ["serv:cambio_gas_grande", "Cambio de gas > 3 m³", 105000, 94],
];

export async function ensureCaja() {
  if (cajaReady) return;
  try {
    await run("ALTER TABLE ventas_caja ADD COLUMN anulada INTEGER NOT NULL DEFAULT 0");
  } catch { /* ya existe */ }
  try {
    await run("ALTER TABLE precios_caja ADD COLUMN precio_minimo REAL NOT NULL DEFAULT 0");
  } catch { /* ya existe */ }
  for (const col of ["mostrador_direccion", "mostrador_localidad", "mostrador_provincia", "mostrador_telefono", "mostrador_iva", "mostrador_rubro"]) {
    try { await run(`ALTER TABLE comprobantes ADD COLUMN ${col} TEXT`); } catch { /* ya existe */ }
  }
  for (const [gas, minimo] of Object.entries(PRECIOS_MINIMOS_GAS)) {
    try {
      await run(
        "UPDATE precios_caja SET precio_minimo=? WHERE clave=? AND IFNULL(precio_minimo,0)=0",
        [minimo, `gas:${gas}`],
      );
    } catch { /* tabla aún no existe */ }
  }
  try {
    await run(`CREATE TABLE IF NOT EXISTS medios_pago (
      clave TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      orden INTEGER NOT NULL DEFAULT 0,
      en_cobro INTEGER NOT NULL DEFAULT 1,
      en_salida INTEGER NOT NULL DEFAULT 1,
      activo INTEGER NOT NULL DEFAULT 1
    )`);
  } catch { /* ok */ }
  for (const [clave, nombre, orden, enCobro, enSalida] of MEDIOS_PAGO_SEED) {
    try {
      await run(
        "INSERT OR IGNORE INTO medios_pago (clave, nombre, orden, en_cobro, en_salida, activo) VALUES (?,?,?,?,?,1)",
        [clave, nombre, orden, enCobro, enSalida],
      );
    } catch { /* ok */ }
  }
  for (const [clave, nombre, precio, orden] of SERVICIOS_PRECIO_SEED) {
    try {
      await run(
        "INSERT OR IGNORE INTO precios_caja (clave, nombre, tipo, precio, unidad, orden) VALUES (?,?,?,?,?,?)",
        [clave, nombre, "servicio", precio, "u", orden],
      );
    } catch { /* ok */ }
  }
  try {
    await run("INSERT OR IGNORE INTO comprobante_series (tipo, siguiente) VALUES ('presupuesto', 1)");
  } catch { /* ok */ }
  for (const [k, v] of [
    ["web", "gasonorsrl.com"],
    ["email", "gasonor1@gmail.com"],
    ["telefono", "3415989500"],
  ] as const) {
    try {
      await run(
        "INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
        [k, v],
      );
    } catch { /* tabla config aún no existe */ }
  }
  const codigosRegSeed: Record<string, string> = {
    oxigeno: "REGO2",
    oxigeno_medicinal: "REGOMED",
    co2: "REGCO2",
    nitrogeno: "REGN2",
    argon: "REGAR",
    athal: "REGATH",
    helio: "REGHE",
    acetileno: "REGACE",
  };
  for (const [gas, codigo] of Object.entries(codigosRegSeed)) {
    try {
      await run(
        "UPDATE precios_caja SET codigo=? WHERE clave=? AND IFNULL(TRIM(codigo),'')=''",
        [codigo, `reg:${gas}`],
      );
    } catch { /* ok */ }
  }
  try {
    const row = await one("SELECT valor FROM config WHERE clave=?", ["caja_schema_ver"]);
    if (String(row?.valor || "") === CAJA_SCHEMA_VER) {
      cajaReady = true;
      return;
    }
  } catch {
    /* schema todavía no corrió */
  }
  await run(`CREATE TABLE IF NOT EXISTS precios_caja (
    clave TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    tipo TEXT NOT NULL,
    precio REAL NOT NULL DEFAULT 0,
    unidad TEXT NOT NULL,
    orden INTEGER NOT NULL DEFAULT 0
  )`);
  await run(`CREATE TABLE IF NOT EXISTS ventas_caja (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    tipo TEXT NOT NULL,
    gas TEXT,
    descripcion TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1,
    precio_unitario REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    medio_pago TEXT NOT NULL DEFAULT 'efectivo',
    facturar INTEGER NOT NULL DEFAULT 0,
    estado_factura TEXT NOT NULL DEFAULT 'no',
    cliente_id INTEGER,
    cliente_nombre TEXT,
    cliente_cuit TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
  )`);
  try {
    await run("CREATE INDEX IF NOT EXISTS idx_ventas_fecha ON ventas_caja(fecha)");
  } catch { /* ok */ }
  try {
    await run("CREATE INDEX IF NOT EXISTS idx_ventas_estado ON ventas_caja(estado_factura)");
  } catch { /* ok */ }
  try {
    await run("ALTER TABLE ventas_caja ADD COLUMN medio_pago TEXT NOT NULL DEFAULT 'efectivo'");
  } catch { /* ok */ }
  try {
    await run("ALTER TABLE ventas_caja ADD COLUMN cheque_id INTEGER");
  } catch { /* ok */ }
  for (const [clave, nombre, orden] of GASES) {
    const unidadGas = clave === "co2" ? "kg" : "m3";
    await run(
      "INSERT OR IGNORE INTO precios_caja (clave, nombre, tipo, precio, unidad, orden) VALUES (?,?,?,0,?,?)",
      [`gas:${clave}`, nombre, "gas", unidadGas, orden],
    );
    await run(
      "INSERT OR IGNORE INTO precios_caja (clave, nombre, tipo, precio, unidad, orden) VALUES (?,?,?,0,?,?)",
      [`reg:${clave}`, `Regulador ${nombre}`, "regulador", "u", orden],
    );
  }
  await run("UPDATE precios_caja SET unidad='kg' WHERE clave='gas:co2' AND unidad IN ('m','m³')");
  await run("UPDATE precios_caja SET unidad='m3' WHERE tipo='gas' AND clave!='gas:co2' AND unidad IN ('m','m³')");
  for (const [clave, nombre, precio, orden] of SERVICIOS_PRECIO_SEED) {
    await run(
      "INSERT OR IGNORE INTO precios_caja (clave, nombre, tipo, precio, unidad, orden) VALUES (?,?,?,?,?,?)",
      [clave, nombre, "servicio", precio, "u", orden],
    );
    await run("UPDATE precios_caja SET precio=? WHERE clave=? AND IFNULL(precio,0)=0", [precio, clave]);
  }
  await run(`CREATE TABLE IF NOT EXISTS medios_pago (
    clave TEXT PRIMARY KEY,
    nombre TEXT NOT NULL,
    orden INTEGER NOT NULL DEFAULT 0,
    en_cobro INTEGER NOT NULL DEFAULT 1,
    en_salida INTEGER NOT NULL DEFAULT 1,
    activo INTEGER NOT NULL DEFAULT 1
  )`);
  for (const [clave, nombre, orden, enCobro, enSalida] of MEDIOS_PAGO_SEED) {
    await run(
      "INSERT OR IGNORE INTO medios_pago (clave, nombre, orden, en_cobro, en_salida, activo) VALUES (?,?,?,?,?,1)",
      [clave, nombre, orden, enCobro, enSalida],
    );
  }
  await run(`CREATE TABLE IF NOT EXISTS ordenes_servicio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    cliente_id INTEGER,
    cliente_nombre TEXT NOT NULL,
    cliente_telefono TEXT,
    cliente_direccion TEXT,
    cliente_cuit TEXT,
    descripcion_item TEXT NOT NULL,
    trabajo TEXT NOT NULL,
    capacidad TEXT,
    detalle TEXT,
    items_json TEXT,
    total REAL NOT NULL DEFAULT 0,
    facturar INTEGER NOT NULL DEFAULT 0,
    estado TEXT NOT NULL DEFAULT 'pendiente',
    venta_id INTEGER,
    usuario_id INTEGER,
    observaciones TEXT,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
  )`);
  try { await run("CREATE INDEX IF NOT EXISTS idx_os_fecha ON ordenes_servicio(fecha)"); } catch { /* ok */ }
  try { await run("CREATE INDEX IF NOT EXISTS idx_os_estado ON ordenes_servicio(estado)"); } catch { /* ok */ }
  try { await run("ALTER TABLE precios_caja ADD COLUMN codigo TEXT"); } catch { /* ok */ }
  try { await run("ALTER TABLE precios_caja ADD COLUMN precio_minimo REAL NOT NULL DEFAULT 0"); } catch { /* ok */ }
  for (const [gas, minimo] of Object.entries(PRECIOS_MINIMOS_GAS)) {
    await run(
      "UPDATE precios_caja SET precio_minimo=? WHERE clave=? AND IFNULL(precio_minimo,0)=0",
      [minimo, `gas:${gas}`],
    );
  }
  try { await run("ALTER TABLE ventas_caja ADD COLUMN anulada INTEGER NOT NULL DEFAULT 0"); } catch { /* ok */ }
  const codigosGas: Record<string, string> = {
    oxigeno: "OXIG",
    oxigeno_medicinal: "OXIMED",
    co2: "CO2",
    nitrogeno: "NITRO",
    argon: "ARGON",
    athal: "ATHAL",
    helio: "HELIO",
    acetileno: "ACET",
  };
  const codigosReg: Record<string, string> = {
    oxigeno: "REGO2",
    oxigeno_medicinal: "REGOMED",
    co2: "REGCO2",
    nitrogeno: "REGN2",
    argon: "REGAR",
    athal: "REGATH",
    helio: "REGHE",
    acetileno: "REGACE",
  };
  for (const [gas, codigo] of Object.entries(codigosGas)) {
    await run(
      "UPDATE precios_caja SET codigo=? WHERE clave=? AND IFNULL(TRIM(codigo),'')=''",
      [codigo, `gas:${gas}`],
    );
  }
  for (const [gas, codigo] of Object.entries(codigosReg)) {
    await run(
      "UPDATE precios_caja SET codigo=? WHERE clave=? AND IFNULL(TRIM(codigo),'')=''",
      [codigo, `reg:${gas}`],
    );
  }
  await run(`CREATE TABLE IF NOT EXISTS comprobantes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL,
    numero INTEGER NOT NULL,
    numero_txt TEXT NOT NULL,
    fecha TEXT NOT NULL,
    cliente_id INTEGER,
    cliente_nombre TEXT,
    cliente_cuit TEXT,
    estado TEXT NOT NULL DEFAULT 'abierto',
    total REAL NOT NULL DEFAULT 0,
    saldo REAL NOT NULL DEFAULT 0,
    observaciones TEXT,
    venta_caja_id INTEGER,
    cae TEXT,
    cae_vto TEXT,
    punto_venta_afip TEXT,
    tipo_afip TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL,
    fecha_vencimiento TEXT,
    condicion_pago_id INTEGER,
    recargo REAL NOT NULL DEFAULT 0,
    descuento REAL NOT NULL DEFAULT 0,
    subtotal REAL,
    neto REAL,
    iva REAL,
    iva_alicuota REAL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS comprobante_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comprobante_id INTEGER NOT NULL,
    descripcion TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1,
    precio_unitario REAL NOT NULL DEFAULT 0,
    subtotal REAL NOT NULL DEFAULT 0,
    tubo_id INTEGER,
    articulo_id INTEGER,
    precio_caja_clave TEXT,
    FOREIGN KEY (comprobante_id) REFERENCES comprobantes(id) ON DELETE CASCADE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS comprobante_series (
    tipo TEXT PRIMARY KEY,
    siguiente INTEGER NOT NULL DEFAULT 1
  )`);
  await run(`CREATE TABLE IF NOT EXISTS condiciones_pago (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    genera_deuda INTEGER NOT NULL DEFAULT 1,
    plazo_dias INTEGER NOT NULL DEFAULT 0,
    recargo_pct REAL NOT NULL DEFAULT 0,
    descuento_pct REAL NOT NULL DEFAULT 0,
    activo INTEGER NOT NULL DEFAULT 1,
    creado_en TEXT
  )`);
  try { await run("ALTER TABLE condiciones_pago ADD COLUMN borrado INTEGER NOT NULL DEFAULT 0"); } catch { /* ok */ }
  try { await run("ALTER TABLE comprobantes ADD COLUMN iva_detalle TEXT"); } catch { /* ok */ }
  for (const col of ["mostrador_direccion", "mostrador_localidad", "mostrador_provincia", "mostrador_telefono", "mostrador_iva", "mostrador_rubro"]) {
    try { await run(`ALTER TABLE comprobantes ADD COLUMN ${col} TEXT`); } catch { /* ok */ }
  }
  try { await run("ALTER TABLE comprobante_items ADD COLUMN iva_alicuota REAL"); } catch { /* ok */ }
  try { await run("ALTER TABLE articulos ADD COLUMN iva_alicuota REAL"); } catch { /* ok */ }
  const nCond = await one("SELECT COUNT(*) AS n FROM condiciones_pago");
  if (!Number(nCond?.n || 0)) {
    const t = ahora();
    for (const row of [
      ["Contado", 0, 0, 0, 0],
      ["Cuenta corriente 30 días", 1, 30, 0, 0],
      ["Cuenta corriente con recargo 5%", 1, 30, 5, 0],
    ] as const) {
      await run(
        `INSERT INTO condiciones_pago (nombre, genera_deuda, plazo_dias, recargo_pct, descuento_pct, activo, creado_en)
         SELECT ?,?,?,?,?,1,? WHERE NOT EXISTS (SELECT 1 FROM condiciones_pago WHERE nombre=?)`,
        [...row, t, row[0]],
      );
    }
  }
  for (const tipo of [
    "factura_a", "factura_b", "factura_c", "factura_x", "recibo", "remito_interno", "presupuesto",
    "nota_credito_a", "nota_credito_b", "nota_credito_c",
    "nota_debito_a", "nota_debito_b", "nota_debito_c",
  ]) {
    await run("INSERT OR IGNORE INTO comprobante_series (tipo, siguiente) VALUES (?, 1)", [tipo]);
  }
  try { await run("ALTER TABLE comprobantes ADD COLUMN asoc_id INTEGER"); } catch { /* ok */ }
  await run("INSERT OR IGNORE INTO config (clave, valor) VALUES ('iva_alicuota', '21')");
  await run("INSERT OR IGNORE INTO config (clave, valor) VALUES ('precios_con_iva', '1')");
  for (const col of ["afip_cae", "afip_numero"] as const) {
    try {
      await run(`ALTER TABLE ventas_caja ADD COLUMN ${col} TEXT`);
    } catch {
      /* ya existe */
    }
  }
  await run(`CREATE TABLE IF NOT EXISTS ventas_caja_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    venta_id INTEGER NOT NULL,
    tipo TEXT NOT NULL,
    gas TEXT,
    descripcion TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1,
    precio_unitario REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    precio_clave TEXT
  )`);
  await run(`CREATE TABLE IF NOT EXISTS cobros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numero INTEGER NOT NULL,
    numero_txt TEXT NOT NULL,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    cliente_id INTEGER,
    cliente_nombre TEXT,
    cliente_cuit TEXT,
    total REAL NOT NULL DEFAULT 0,
    medio_pago TEXT NOT NULL DEFAULT 'efectivo',
    observaciones TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS cobro_aplicaciones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cobro_id INTEGER NOT NULL,
    comprobante_id INTEGER NOT NULL,
    monto REAL NOT NULL DEFAULT 0
  )`);
  await run("INSERT OR IGNORE INTO comprobante_series (tipo, siguiente) VALUES ('recibo_interno', 1)");
  for (const [k, v] of [
    ["iibb", "021-080347-7"],
    ["inicio_actividades", "1980-04-20"],
    ["web", "gasonorsrl.com"],
    ["email", "gasonor1@gmail.com"],
    ["telefono", "3415989500"],
  ] as const) {
    await run("INSERT OR IGNORE INTO config (clave, valor) VALUES (?, ?)", [k, v]);
  }
  // Actualiza datos de contacto del membrete (aunque ya existieran valores viejos).
  for (const [k, v] of [
    ["web", "gasonorsrl.com"],
    ["email", "gasonor1@gmail.com"],
    ["telefono", "3415989500"],
  ] as const) {
    await run(
      "INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
      [k, v],
    );
  }
  await run(
    "INSERT INTO config (clave, valor) VALUES ('caja_schema_ver', ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
    [CAJA_SCHEMA_VER],
  );
  cajaReady = true;
}

const LABELS_CBTE: Record<string, string> = {
  factura_a: "Factura A", factura_b: "Factura B", factura_c: "Factura C", factura_x: "Factura X",
  nota_credito_a: "Nota de crédito A", nota_credito_b: "Nota de crédito B", nota_credito_c: "Nota de crédito C",
  nota_debito_a: "Nota de débito A", nota_debito_b: "Nota de débito B", nota_debito_c: "Nota de débito C",
  recibo: "Recibo", remito_interno: "Remito interno", presupuesto: "Presupuesto",
};

async function cfgEmpresa() {
  const cfgRows = await all("SELECT clave, valor FROM config");
  const empresa: Record<string, string> = {};
  for (const r of cfgRows) empresa[String(r.clave)] = String(r.valor ?? "");
  delete empresa.afip_cert;
  delete empresa.afip_key;
  return empresa;
}

function conLabel(row: Record<string, unknown> | null) {
  if (!row) return row;
  return { ...row, tipo_label: LABELS_CBTE[String(row.tipo || "")] || String(row.tipo || "") };
}

function claveFacturaTipo(facturaTipo: string) {
  const t = String(facturaTipo || "").trim().toLowerCase();
  if (t === "ri" || t === "a" || t === "responsable_inscripto" || t === "responsable inscripto") return "ri";
  if (t === "exento") return "exento";
  if (t === "c" || t === "monotributo") return "c";
  if (t === "b") return "b";
  if (t === "x") return "x";
  return t;
}

/** Nombre fiscal para comprobantes: razón social si está cargada, si no el nombre. */
function nombreFiscal(cli: Record<string, unknown>) {
  return String(cli.razon_social || "").trim() || String(cli.nombre || "");
}

type ClienteMostrador = {
  razon_social: string;
  cuit: string;
  factura_tipo: string;
  direccion: string;
  localidad: string;
  provincia: string;
  telefono: string;
  rubro: string;
};

function leerClienteMostrador(raw: unknown): ClienteMostrador | string | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const txt = (k: string) => String(d[k] ?? "").trim();
  const razon_social = txt("razon_social").toUpperCase();
  if (!razon_social) return "FC Mostrador: falta la razón social.";
  const factura_tipo = txt("factura_tipo").toLowerCase();
  if (!["ri", "c", "exento", "b"].includes(factura_tipo)) return "FC Mostrador: elegí la condición de IVA.";
  const cuit = txt("cuit").replace(/\D/g, "");
  if (factura_tipo !== "b" && cuit.length !== 11) return "FC Mostrador: el CUIT tiene que tener 11 números.";
  if (cuit && cuit.length !== 11 && cuit.length !== 7 && cuit.length !== 8) {
    return "FC Mostrador: ingresá un CUIT de 11 números o un DNI.";
  }
  const direccion = txt("direccion");
  if (!direccion) return "FC Mostrador: falta el domicilio.";
  return {
    razon_social,
    cuit,
    factura_tipo,
    direccion,
    localidad: txt("localidad"),
    provincia: txt("provincia"),
    telefono: txt("telefono"),
    rubro: rubroCliente(d.rubro),
  };
}

function rubroCliente(valor: unknown) {
  return String(valor || "").trim().toLowerCase() === "medicinal" ? "medicinal" : "industrial";
}

async function puntoVentaDeRubro(rubro: string) {
  const rows = await all("SELECT clave, valor FROM config");
  const map: Record<string, string> = {};
  for (const r of rows) map[String(r.clave)] = String(r.valor ?? "");
  if (rubro === "medicinal") {
    const n = parseInt(String(map.afip_pto_vta_medicinal || "").trim(), 10);
    if (!Number.isFinite(n) || n < 1) {
      return { error: "Falta el punto de venta medicinal en Datos de la empresa. Se da de alta en ARCA como factura electrónica por web service." };
    }
    return { pto: n };
  }
  const n = parseInt(String(map.afip_pto_vta || "1").trim(), 10);
  return { pto: Number.isFinite(n) && n > 0 ? n : 1 };
}

function tipoCbteDeFicha(facturaTipo: string, fiscalBlanco: boolean, doc: string) {
  const d = String(doc || "").trim().toLowerCase();
  // Override explícito desde Caja (popup A/B/C)
  if (d === "factura_a" || d === "factura_b" || d === "factura_c" || d === "factura_x") return d;
  if (d === "factura_x" || d === "x") return "factura_x";
  if (fiscalBlanco || d === "factura" || d === "fc" || d === "fc_cae" || d.startsWith("factura_")) {
    const m: Record<string, string> = {
      ri: "factura_a",
      a: "factura_a",
      exento: "factura_b",
      b: "factura_b",
      c: "factura_b",
      fc: "factura_c",
      x: "factura_x",
    };
    return m[claveFacturaTipo(facturaTipo)] || "factura_b";
  }
  if (d === "remito" || d === "remito_interno" || d === "remito_x") return "remito_interno";
  return "remito_interno";
}

async function siguienteNumeroInterno(tipo: string) {
  const ser = await one("SELECT siguiente FROM comprobante_series WHERE tipo=?", [tipo]);
  const numero = Number(ser?.siguiente || 1);
  await run("UPDATE comprobante_series SET siguiente=? WHERE tipo=?", [numero + 1, tipo]);
  return { numero, numeroTxt: `0001-${String(numero).padStart(8, "0")}` };
}

async function clienteConsumidorFinal() {
  const exist = await one(
    `SELECT * FROM clientes
     WHERE activo=1 AND (
       UPPER(IFNULL(codigo,'')) IN ('CF','C.F.','CONS.FINAL')
       OR UPPER(IFNULL(nombre,'')) IN ('CONSUMIDOR FINAL','CONSUMIDOR FIN','CF')
     )
     ORDER BY id LIMIT 1`,
  );
  if (exist) return exist;
  try {
    const r = await run(
      "INSERT INTO clientes (codigo, nombre, factura_tipo, activo, creado_en) VALUES (?,?,?,?,?)",
      ["CF", "CONSUMIDOR FINAL", "x", 1, ahora()],
    );
    return await one("SELECT * FROM clientes WHERE id=?", [Number(r.lastInsertRowid)]);
  } catch {
    return await one("SELECT * FROM clientes WHERE UPPER(IFNULL(nombre,'')) LIKE 'CONSUMIDOR%' LIMIT 1");
  }
}

function listaCodigos(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || "").trim()).filter(Boolean);
  }
  return String(raw || "")
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

async function hallarTuboPorCodigo(codigo: string) {
  const exact = String(codigo || "").trim().toUpperCase();
  if (!exact) return null;
  const sin0 = exact.replace(/^0+/, "") || exact;
  return one(
    `SELECT t.* FROM tubos t
     WHERE t.activo=1 AND (
       UPPER(TRIM(t.numero))=? OR LTRIM(UPPER(TRIM(t.numero)),'0')=?
       OR UPPER(TRIM(IFNULL(t.codigo_proveedor,'')))=?
       OR LTRIM(UPPER(TRIM(IFNULL(t.codigo_proveedor,''))),'0')=?
     )
     ORDER BY CASE WHEN UPPER(TRIM(t.numero))=? THEN 0 ELSE 1 END, t.id DESC LIMIT 1`,
    [exact, sin0, exact, sin0, exact],
  );
}

async function registrarMovimientoCaja(
  tubo: Record<string, unknown>,
  tipo: string,
  estadoDesde: string | null,
  estadoHasta: string | null,
  fecha: string,
  extra: {
    cliente_id?: number | null;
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
      String(tubo.numero || ""),
      tubo.lote ?? null,
      tubo.fecha_vto ?? null,
      extra.observaciones || "",
      ahora(),
      extra.usuario_id ?? null,
    ],
  );
}

async function aplicarTubosFactura(opts: {
  clienteId: number;
  usuarioId: number;
  fecha: string;
  numeroTxt: string;
  vacios: string[];
  llenos: string[];
}) {
  const despachados: string[] = [];
  const recibidos: string[] = [];
  const avisos: string[] = [];
  const etiqueta = `Factura ${opts.numeroTxt}`.trim();

  for (const num of opts.llenos) {
    const tubo = await hallarTuboPorCodigo(num);
    if (!tubo) {
      avisos.push(`Lleno ${num}: no está en la base (queda como referencia).`);
      continue;
    }
    const est = String(tubo.estado || "");
    if (est === "en_cliente" && Number(tubo.cliente_id) === opts.clienteId) {
      avisos.push(`Lleno ${tubo.numero}: ya figuraba en este cliente.`);
      despachados.push(String(tubo.numero));
      continue;
    }
    await run(
      "UPDATE tubos SET estado=?, cliente_id=?, actualizado_en=? WHERE id=?",
      ["en_cliente", opts.clienteId, ahora(), Number(tubo.id)],
    );
    await registrarMovimientoCaja(tubo, "TRANSALI", est, "en_cliente", opts.fecha, {
      cliente_id: opts.clienteId,
      observaciones: etiqueta,
      usuario_id: opts.usuarioId,
    });
    despachados.push(String(tubo.numero));
  }

  for (const num of opts.vacios) {
    if (despachados.some((n) => n.toUpperCase() === String(num).toUpperCase())) {
      avisos.push(`Vacío ${num}: es el mismo que un lleno de esta factura.`);
      continue;
    }
    const tubo = await hallarTuboPorCodigo(num);
    if (!tubo) {
      avisos.push(`Vacío ${num}: no está en la base (queda como referencia).`);
      continue;
    }
    const est = String(tubo.estado || "");
    if (est === "vacio" && (tubo.cliente_id == null || Number(tubo.cliente_id) === opts.clienteId)) {
      avisos.push(`Vacío ${tubo.numero}: ya estaba vacío.`);
      recibidos.push(String(tubo.numero));
      continue;
    }
    const cliPrev = tubo.cliente_id != null ? Number(tubo.cliente_id) : opts.clienteId;
    await run(
      "UPDATE tubos SET estado=?, cliente_id=NULL, actualizado_en=? WHERE id=?",
      ["vacio", ahora(), Number(tubo.id)],
    );
    await registrarMovimientoCaja(tubo, "TRANSENT", est, "vacio", opts.fecha, {
      cliente_id: cliPrev,
      observaciones: etiqueta,
      usuario_id: opts.usuarioId,
    });
    recibidos.push(String(tubo.numero));
  }

  return { despachados, recibidos, avisos };
}

async function insertarComprobanteVenta(opts: {
  tipo: string;
  vid: number | null;
  fecha: string;
  clienteId: number | null;
  clienteNombre: string;
  clienteCuit: string;
  total: number;
  saldo: number;
  estado: string;
  obs: string;
  usuarioId: number;
  condicionPagoId?: number | null;
  fechaVencimiento?: string | null;
  items: Array<{ descripcion: string; cantidad: number; precio: number; total: number; precio_clave?: string }>;
  afip?: {
    cae: string;
    cae_vto: string;
    numero: number;
    numero_txt: string;
    punto_venta: string;
    tipo_afip: string;
    neto?: number;
    iva?: number;
    alicuota?: number;
  } | null;
}) {
  const t = ahora();
  let numero = opts.afip?.numero || 0;
  let numeroTxt = opts.afip?.numero_txt || "";
  if (!numeroTxt) {
    try {
      await run("INSERT OR IGNORE INTO comprobante_series (tipo, siguiente) VALUES (?, 1)", [opts.tipo]);
    } catch { /* ok */ }
    const n = await siguienteNumeroInterno(opts.tipo);
    numero = n.numero;
    numeroTxt = n.numeroTxt;
  }
  const neto = opts.afip?.neto ?? opts.total;
  const iva = opts.afip?.iva ?? 0;
  const alic = opts.afip?.alicuota ?? (opts.tipo === "factura_a" || opts.tipo === "factura_b" ? 21 : 0);
  const condId = opts.condicionPagoId != null ? Number(opts.condicionPagoId) || null : null;
  const fechaVto = opts.fechaVencimiento || opts.fecha;
  const ventaId = opts.vid != null && Number(opts.vid) > 0 ? Number(opts.vid) : null;
  const ins = await run(
    `INSERT INTO comprobantes (
      tipo, numero, numero_txt, fecha, cliente_id, cliente_nombre, cliente_cuit,
      estado, total, saldo, observaciones, venta_caja_id,
      cae, cae_vto, punto_venta_afip, tipo_afip,
      usuario_id, creado_en, actualizado_en,
      fecha_vencimiento, condicion_pago_id, recargo, descuento, subtotal,
      neto, iva, iva_alicuota
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      opts.tipo, numero, numeroTxt, opts.fecha, opts.clienteId, opts.clienteNombre, opts.clienteCuit || null,
      opts.estado, opts.total, opts.saldo, opts.obs, ventaId,
      opts.afip?.cae || null, opts.afip?.cae_vto || null, opts.afip?.punto_venta || null, opts.afip?.tipo_afip || null,
      opts.usuarioId, t, t,
      fechaVto, condId, 0, 0, opts.total,
      neto, iva, alic,
    ],
  );
  const cid = Number((ins as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0);
  if (!cid) return null;
  for (const it of opts.items) {
    await run(
      `INSERT INTO comprobante_items (
        comprobante_id, descripcion, cantidad, precio_unitario, subtotal,
        tubo_id, articulo_id, precio_caja_clave
      ) VALUES (?,?,?,?,?,?,?,?)`,
      [cid, it.descripcion, it.cantidad, it.precio, it.total, null, null, it.precio_clave || ""],
    );
  }
  return await one("SELECT * FROM comprobantes WHERE id=?", [cid]);
}

function parseMonto(valor: unknown): number {
  let s = String(valor ?? "").trim().replace(/\s/g, "").replace(/\$/g, "");
  if (!s) throw new Error("vacío");
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = Math.round(Number(s) * 100) / 100;
  if (!Number.isFinite(n) || n < 0) throw new Error("inválido");
  return n;
}

function slugMedio(nombre: string): string {
  return String(nombre || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);
}

function normalizarMedio(valor: unknown, tipo: string): string {
  let m = String(valor || "efectivo").trim().toLowerCase();
  if (["transfer", "transf"].includes(m)) m = "transferencia";
  else if (["debito", "crédito", "credito", "card"].includes(m)) m = "tarjeta";
  else if (["check"].includes(m)) m = "cheque";
  else if (["e-check", "e_check", "echeck"].includes(m)) m = "echeq";
  m = slugMedio(m) || "efectivo";
  if (tipo === "salida" && m === "tarjeta") return "efectivo";
  return m;
}

async function preciosLista() {
  const rows = await all("SELECT * FROM precios_caja ORDER BY orden, tipo, clave");
  return rows.map((item) => ({
    ...item,
    gas: String(item.clave).split(":")[1] || "",
  }));
}

async function mediosLista(todos = false) {
  try {
    const rows = todos
      ? await all("SELECT * FROM medios_pago ORDER BY orden, clave")
      : await all("SELECT * FROM medios_pago WHERE activo=1 ORDER BY orden, clave");
    return rows;
  } catch {
    return MEDIOS_PAGO_SEED.map(([clave, nombre, orden, en_cobro, en_salida]) => ({
      clave, nombre, orden, en_cobro, en_salida, activo: 1,
    }));
  }
}

/** Completa ficha del cliente solo si faltan condición o tipo de factura (no pisa lo ya grabado). */
async function completarFichaClienteSiVacia(
  clienteId: number | null | undefined,
  opts: { condicion_pago_id?: number | null; factura_tipo?: string | null },
) {
  if (!clienteId) return;
  const cli = await one(
    "SELECT id, condicion_pago_id, factura_tipo FROM clientes WHERE id=?",
    [clienteId],
  );
  if (!cli) return;
  const sinCond = cli.condicion_pago_id == null || String(cli.condicion_pago_id).trim() === "";
  const sinTipo = !String(cli.factura_tipo || "").trim();
  const condNueva = opts.condicion_pago_id != null && Number(opts.condicion_pago_id) > 0
    ? Number(opts.condicion_pago_id)
    : null;
  const tipoNuevo = String(opts.factura_tipo || "").trim().toLowerCase();
  if (sinCond && condNueva) {
    try {
      await run("UPDATE clientes SET condicion_pago_id=? WHERE id=?", [condNueva, clienteId]);
    } catch { /* ok */ }
  }
  if (sinTipo && tipoNuevo) {
    try {
      await run("UPDATE clientes SET factura_tipo=? WHERE id=?", [tipoNuevo, clienteId]);
    } catch { /* ok */ }
  }
}

function esNotaCreditoTipo(tipo: string) {
  return String(tipo || "").startsWith("nota_credito");
}

async function resumenCaja(desde: string, hasta: string) {
  const grupos = await all(
    `SELECT tipo, estado_factura, IFNULL(medio_pago,'efectivo') AS medio,
            IFNULL(anulada,0) AS anulada,
            COALESCE(SUM(total),0) AS s, COUNT(*) AS n
     FROM ventas_caja
     WHERE fecha>=? AND fecha<=?
     GROUP BY tipo, estado_factura, IFNULL(medio_pago,'efectivo'), IFNULL(anulada,0)`,
    [desde, hasta],
  );
  let ventas = 0;
  let salidas = 0;
  let para = 0;
  let facturado = 0;
  let nPara = 0;
  const porMedio = { efectivo: 0, transferencia: 0, tarjeta: 0, cheque: 0, echeq: 0 };
  let aCuenta = 0;
  for (const r of grupos) {
    const s = Number(r.s || 0);
    if (String(r.tipo) === "salida") {
      if (!Number(r.anulada)) salidas += s;
      continue;
    }
    if (Number(r.anulada)) continue;
    const signed = esNotaCreditoTipo(String(r.tipo)) ? -Math.abs(s) : s;
    ventas += signed;
    const medio = String(r.medio || "efectivo");
    if (medio === "cuenta_corriente") aCuenta += signed;
    else if (medio in porMedio) porMedio[medio as keyof typeof porMedio] += signed;
  }
  const facRow = await one(
    `SELECT COALESCE(SUM(v.total),0) AS s
     FROM ventas_caja v
     WHERE v.fecha>=? AND v.fecha<=? AND v.tipo!='salida' AND IFNULL(v.anulada,0)=0
       AND EXISTS (
         SELECT 1 FROM comprobantes x
         WHERE x.venta_caja_id=v.id AND IFNULL(x.cae,'')!='' AND x.tipo NOT LIKE 'nota_credito%'
       )`,
    [desde, hasta],
  );
  facturado = Number(facRow?.s || 0);
  const pend = await one(
    "SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS s FROM ventas_caja WHERE estado_factura='pendiente'",
  );
  return {
    ventas: Math.round(ventas * 100) / 100,
    salidas: Math.round(salidas * 100) / 100,
    en_caja: Math.round((ventas - aCuenta - salidas) * 100) / 100,
    a_cuenta: Math.round(aCuenta * 100) / 100,
    efectivo: Math.round(porMedio.efectivo * 100) / 100,
    transferencia: Math.round(porMedio.transferencia * 100) / 100,
    tarjeta: Math.round(porMedio.tarjeta * 100) / 100,
    para_facturar: Math.round(para * 100) / 100,
    n_para_facturar: nPara,
    facturado: Math.round(facturado * 100) / 100,
    cheque: Math.round(porMedio.cheque * 100) / 100,
    echeq: Math.round(porMedio.echeq * 100) / 100,
    pendientes_total: Number(pend?.n || 0),
    pendientes_importe: Math.round(Number(pend?.s || 0) * 100) / 100,
  };
}

async function filaVenta(vid: number) {
  return one(
    `SELECT v.*, u.nombre AS usuario_nombre
     FROM ventas_caja v LEFT JOIN usuarios u ON u.id=v.usuario_id
     WHERE v.id=?`,
    [vid],
  );
}

async function crearClienteCaja(data: Record<string, unknown>) {
  const nombre = String(data.nombre || "").trim().toUpperCase();
  const cuit = String(data.cuit || "").trim();
  const direccion = String(data.direccion || "").trim();
  if (!nombre) return { error: "El nombre o razón social es obligatorio." };
  if (!cuit) return { error: "El CUIT es obligatorio para un cliente nuevo." };
  if (!direccion) return { error: "La dirección es obligatoria para un cliente nuevo." };
  try {
    let facturaTipo = String(data.factura_tipo || "").trim().toLowerCase();
    if (!["ri", "exento", "a", "b", "c", "x"].includes(facturaTipo)) facturaTipo = "";
    const r = await run(
      "INSERT INTO clientes (nombre, direccion, telefono, cuit, factura_tipo, activo, creado_en) VALUES (?,?,?,?,?,1,?)",
      [nombre, direccion, "", cuit, facturaTipo || null, ahora()],
    );
    const row = await one("SELECT * FROM clientes WHERE id=?", [Number(r.lastInsertRowid)]);
    return { cliente: row };
  } catch {
    return { error: "Ya existe un cliente con ese nombre." };
  }
}

/** Maneja rutas /api/caja/*. Devuelve null si no corresponde. */
export async function handleCaja(
  ctx: APIContext,
  u: Usuario,
  method: string,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/api/caja/") && !path.startsWith("/api/afip/")) return null;
  await ensureCaja();
  const q = ctx.url.searchParams;
  const key = `${method} ${path}`;

  if (key === "POST /api/caja/clientes-rapido") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre || "").trim().toUpperCase();
    const telefono = String(data.telefono || "").trim();
    if (!nombre) return err("El nombre es obligatorio.");
    if (!telefono) return err("El teléfono es obligatorio.");
    try {
      const r = await run(
        "INSERT INTO clientes (nombre, direccion, telefono, cuit, factura_tipo, activo, creado_en) VALUES (?,?,?,?,?,1,?)",
        [nombre, String(data.direccion || "").trim(), telefono, String(data.cuit || "").trim() || null, null, ahora()],
      );
      const cli = await one("SELECT * FROM clientes WHERE id=?", [Number(r.lastInsertRowid)]);
      return json({ ok: true, cliente: cli });
    } catch {
      return err("Ya existe un cliente con ese nombre.");
    }
  }

  if (key === "GET /api/caja/buscar-tubo") {
    if (!puede(u, "admin", "cobrador", "despacho", "reparto")) return err("No tiene permiso para esta acción.", 403);
    const qq = String(q.get("q") || "").trim();
    if (!qq) return json({ ok: true, tubos: [] });
    const exact = qq.toUpperCase();
    const sin0 = exact.replace(/^0+/, "") || exact;
    const like = `%${qq}%`;
    const tubos = await all(
      `SELECT t.id, t.numero, t.estado, t.cliente_id, t.articulo_id, t.lote, t.fecha_vto, t.propiedad,
              t.codigo_proveedor, a.codigo AS articulo_codigo, a.descripcion AS articulo_descripcion,
              a.grupo, a.capacidad, c.nombre AS cliente_nombre
       FROM tubos t
       JOIN articulos a ON a.id=t.articulo_id
       LEFT JOIN clientes c ON c.id=t.cliente_id
       WHERE t.activo=1 AND IFNULL(a.es_tubo,1)=1 AND (
         UPPER(TRIM(t.numero))=? OR LTRIM(UPPER(TRIM(t.numero)),'0')=?
         OR UPPER(TRIM(IFNULL(t.codigo_proveedor,'')))=?
         OR LTRIM(UPPER(TRIM(IFNULL(t.codigo_proveedor,''))),'0')=?
         OR t.numero LIKE ? OR IFNULL(t.codigo_proveedor,'') LIKE ?
         OR a.codigo LIKE ? OR a.descripcion LIKE ?
       )
       ORDER BY CASE
         WHEN UPPER(TRIM(t.numero))=? THEN 0
         WHEN LTRIM(UPPER(TRIM(t.numero)),'0')=? THEN 1
         ELSE 2 END, t.numero
       LIMIT 25`,
      [exact, sin0, exact, sin0, like, like, like, like, exact, sin0],
    );
    return json({ ok: true, tubos });
  }

  if (key === "GET /api/caja/cheques") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const estado = String(q.get("estado") || "").trim();
    let sql = `SELECT ch.*, cl.nombre AS cliente_nombre
      FROM cheques ch LEFT JOIN clientes cl ON cl.id=ch.cliente_id WHERE 1=1`;
    const args: (string | number)[] = [];
    if (estado) {
      sql += " AND ch.estado=?";
      args.push(estado);
    }
    sql += " ORDER BY ch.id DESC LIMIT 300";
    return json({ cheques: await all(sql, args) });
  }

  async function precioServ(clave: string) {
    const row = await one("SELECT precio FROM precios_caja WHERE clave=?", [clave]);
    return Number(row?.precio || 0);
  }

  async function armarItemsOs(data: Record<string, unknown>) {
    let capacidad = String(data.capacidad || "").trim().toLowerCase();
    capacidad = ["grande", ">", "gt", "sup", "superior"].includes(capacidad) ? "grande" : "chico";
    let trabajos = data.trabajos;
    if (typeof trabajos === "string") trabajos = trabajos.split(",").map((t) => t.trim()).filter(Boolean);
    if (!Array.isArray(trabajos)) trabajos = [];
    let lista = (trabajos as unknown[]).map((t) => String(t).trim().toLowerCase());
    const uno = String(data.trabajo || "").trim().toLowerCase();
    if (uno && !lista.includes(uno)) lista.push(uno);
    let robinete = [1, true, "1", "true", "si", "sí", "on"].includes(data.robinete as never);
    if (lista.includes("robinete")) {
      robinete = true;
      lista = lista.filter((t) => t !== "robinete");
    }
    const items: { clave: string; descripcion: string; cantidad: number; precio: number; total: number }[] = [];
    if (lista.some((t) => ["ph", "prueba_hidraulica", "prueba"].includes(t))) {
      const clave = capacidad === "grande" ? "serv:ph_grande" : "serv:ph_chico";
      const precio = await precioServ(clave);
      items.push({
        clave,
        descripcion: capacidad === "grande" ? "PH tubo > 3 m³" : "PH tubo ≤ 3 m³",
        cantidad: 1,
        precio,
        total: precio,
      });
    }
    if (lista.some((t) => ["cambio_gas", "cambio"].includes(t))) {
      const clave = capacidad === "grande" ? "serv:cambio_gas_grande" : "serv:cambio_gas_chico";
      const precio = await precioServ(clave);
      items.push({
        clave,
        descripcion: capacidad === "grande" ? "Cambio de gas > 3 m³" : "Cambio de gas ≤ 3 m³",
        cantidad: 1,
        precio,
        total: precio,
      });
    }
    if (lista.includes("otro")) {
      let otroMonto = 0;
      try { otroMonto = parseMonto(data.otro_monto || 0); } catch { otroMonto = 0; }
      const detalleOtro = String(data.detalle || data.otro_detalle || "Otro trabajo").trim();
      if (otroMonto > 0) {
        items.push({ clave: "serv:otro", descripcion: detalleOtro.slice(0, 120), cantidad: 1, precio: otroMonto, total: otroMonto });
      }
    }
    if (robinete) {
      const precio = await precioServ("serv:robinete");
      items.push({ clave: "serv:robinete", descripcion: "Cambio de robinete", cantidad: 1, precio, total: precio });
    }
    const extraClaves = Array.isArray(data.servicios)
      ? (data.servicios as unknown[]).map((x) => String(x || "").trim()).filter(Boolean)
      : [];
    const usados = new Set(items.map((it) => it.clave));
    for (const clave of extraClaves) {
      if (usados.has(clave) || !clave.startsWith("serv:")) continue;
      if (["serv:robinete", "serv:ph_chico", "serv:ph_grande", "serv:cambio_gas_chico", "serv:cambio_gas_grande", "serv:otro"].includes(clave)) continue;
      const row = await one("SELECT * FROM precios_caja WHERE clave=? AND tipo='servicio'", [clave]);
      if (!row) continue;
      const precio = Number(row.precio || 0);
      items.push({
        clave,
        descripcion: String(row.nombre || clave),
        cantidad: 1,
        precio,
        total: precio,
      });
      usados.add(clave);
    }
    const total = Math.round(items.reduce((s, it) => s + Number(it.total), 0) * 100) / 100;
    const trabajoTxt = [...lista, ...(robinete ? ["robinete"] : []), ...extraClaves].filter(Boolean).sort().join(",");
    return { items, total, capacidad, trabajoTxt };
  }

  if (key === "GET /api/caja/ordenes-servicio") {
    if (!puedeOs(u)) return err("No tiene permiso para esta acción.", 403);
    const estado = String(q.get("estado") || "").trim().toLowerCase();
    let sql = "SELECT * FROM ordenes_servicio WHERE 1=1";
    const args: (string | number)[] = [];
    if (["pendiente", "en_proceso", "listo", "entregado", "cancelado"].includes(estado)) {
      sql += " AND estado=?";
      args.push(estado);
    } else if (estado === "abiertas") {
      sql += " AND estado IN ('pendiente','en_proceso','listo')";
    }
    const qq = String(q.get("q") || "").trim();
    if (qq) {
      sql += " AND (cliente_nombre LIKE ? OR IFNULL(cliente_telefono,'') LIKE ? OR descripcion_item LIKE ? OR CAST(id AS TEXT)=?)";
      const like = `%${qq}%`;
      args.push(like, like, like, qq);
    }
    sql += " ORDER BY fecha DESC, id DESC LIMIT 300";
    const ordenes = await all(sql, args);
    for (const r of ordenes) {
      try { r.items = JSON.parse(String(r.items_json || "[]")); } catch { r.items = []; }
    }
    const precios = (await preciosLista()).filter((p) => p.tipo === "servicio");
    return json({ ok: true, ordenes, precios });
  }

  const osOne = path.match(/^\/api\/caja\/ordenes-servicio\/(\d+)$/);
  if (method === "GET" && osOne) {
    if (!puedeOs(u)) return err("No tiene permiso para esta acción.", 403);
    const row = await one("SELECT * FROM ordenes_servicio WHERE id=?", [Number(osOne[1])]);
    if (!row) return err("Orden no encontrada.", 404);
    try { row.items = JSON.parse(String(row.items_json || "[]")); } catch { row.items = []; }
    if (row.cliente_id) {
      const cli = await one("SELECT rubro FROM clientes WHERE id=?", [row.cliente_id]);
      row.cliente_rubro = cli?.rubro || "";
    }
    return json({ ok: true, orden: row });
  }

  if (key === "POST /api/caja/ordenes-servicio") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    let nombre = String(data.cliente_nombre || "").trim();
    let telefono = String(data.cliente_telefono || "").trim();
    let direccion = String(data.cliente_direccion || "").trim();
    let cuit = String(data.cliente_cuit || "").trim();
    let clienteId: number | null = null;
    try {
      clienteId = data.cliente_id ? Number(data.cliente_id) : null;
      if (!clienteId) clienteId = null;
    } catch { clienteId = null; }
    if (clienteId) {
      const cli = await one("SELECT * FROM clientes WHERE id=?", [clienteId]);
      if (!cli) return err("Cliente no encontrado.", 404);
      nombre = nombre || String(cli.nombre || "");
      telefono = telefono || String(cli.telefono || "");
      direccion = direccion || String(cli.direccion || "");
      cuit = cuit || String(cli.cuit || "");
    }
    if (!nombre) return err("Indicá el nombre del cliente.");
    if (!telefono) return err("El teléfono es obligatorio para avisar cuando esté listo.");
    const gasOs = String(data.gas || "").trim();
    const tuboNro = String(data.tubo_numero || data.numero_tubo || "").trim();
    const capTxt = String(data.capacidad_txt || data.capacidad || "").trim();
    const dejaOtro = String(data.deja_otro || data.otro_deja || "").trim();
    let descItem = String(data.descripcion_item || data.descripcion || "").trim();
    const partesDeja = [gasOs && `Gas ${gasOs}`, capTxt && `cap. ${capTxt}`, tuboNro && `nº ${tuboNro}`, dejaOtro].filter(Boolean);
    if (!descItem) descItem = partesDeja.join(" · ");
    if (!descItem) descItem = "Orden de servicio";
    const { items, total: totalTrab, capacidad, trabajoTxt } = await armarItemsOs(data);
    let aCuenta = 0;
    try { aCuenta = data.a_cuenta != null && data.a_cuenta !== "" ? parseMonto(data.a_cuenta) : 0; } catch { aCuenta = 0; }
    if (aCuenta > 0) {
      items.push({
        clave: "serv:a_cuenta",
        descripcion: "A cuenta / seña",
        cantidad: 1,
        precio: aCuenta,
        total: aCuenta,
      });
    }
    const total = Math.round((totalTrab + aCuenta) * 100) / 100;
    const detalle = String(data.detalle || "").trim();
    const facturar = [1, true, "1", "true", "si", "sí"].includes(data.facturar as never) ? 1 : 0;
    const cobrado = ![0, false, "0", "false", "no"].includes(data.cobrar as never);
    const t = ahora();
    const fecha = hoy();
    const hora = t.slice(11, 16);
    const cur = await run(
      `INSERT INTO ordenes_servicio (
        fecha, hora, cliente_id, cliente_nombre, cliente_telefono, cliente_direccion, cliente_cuit,
        descripcion_item, trabajo, capacidad, detalle, items_json, total, facturar, estado,
        venta_id, usuario_id, observaciones, creado_en, actualizado_en
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        fecha, hora, clienteId, nombre, telefono, direccion, cuit,
        descItem, trabajoTxt, capacidad, detalle, JSON.stringify(items),
        total, facturar, "pendiente", null, u.id,
        String(data.observaciones || "").trim(), t, t,
      ],
    );
    const oid = Number(cur.lastInsertRowid);
    let ventaId: number | null = null;
    const cobraSena = !cobrado && aCuenta > 0;
    if ((cobrado && total > 0) || cobraSena) {
      const montoVenta = cobraSena ? aCuenta : total;
      const descVenta = `OS #${oid} · ${descItem} · ${trabajoTxt.replace(/,/g, " + ")}`;
      const vcur = await run(
        `INSERT INTO ventas_caja (
          fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total, medio_pago,
          facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit, usuario_id, creado_en, actualizado_en
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          fecha, hora, "general", "", descVenta, 1, montoVenta, montoVenta,
          normalizarMedio(data.medio_pago || "efectivo", "gas"),
          facturar, facturar ? "pendiente" : "no",
          clienteId, nombre, cuit, u.id, t, t,
        ],
      );
      ventaId = Number(vcur.lastInsertRowid);
      const itemsVenta = cobraSena ? items.filter((it) => it.clave === "serv:a_cuenta") : items;
      for (const it of itemsVenta) {
        await run(
          `INSERT INTO ventas_caja_items (venta_id, tipo, gas, descripcion, cantidad, precio_unitario, total, precio_clave)
           VALUES (?,?,?,?,?,?,?,?)`,
          [ventaId, "general", "", it.descripcion, it.cantidad, it.precio, it.total, it.clave || ""],
        );
      }
      await run("UPDATE ordenes_servicio SET venta_id=? WHERE id=?", [ventaId, oid]);
    }
    const orden = await one("SELECT * FROM ordenes_servicio WHERE id=?", [oid]);
    if (orden) orden.items = items;
    return json({ ok: true, orden, venta_id: ventaId });
  }

  if (method === "PUT" && osOne) {
    if (!puedeOs(u)) return err("No tiene permiso para esta acción.", 403);
    const oid = Number(osOne[1]);
    const row = await one("SELECT * FROM ordenes_servicio WHERE id=?", [oid]);
    if (!row) return err("Orden no encontrada.", 404);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const estado = String(data.estado || row.estado).trim().toLowerCase();
    if (!["pendiente", "en_proceso", "listo", "entregado", "cancelado"].includes(estado)) {
      return err("Estado inválido.");
    }
    const obs = data.observaciones === undefined ? row.observaciones : data.observaciones;
    await run("UPDATE ordenes_servicio SET estado=?, observaciones=?, actualizado_en=? WHERE id=?", [
      estado, String(obs || "").trim(), ahora(), oid,
    ]);
    const orden = await one("SELECT * FROM ordenes_servicio WHERE id=?", [oid]);
    if (orden) {
      try { orden.items = JSON.parse(String(orden.items_json || "[]")); } catch { orden.items = []; }
    }
    return json({ ok: true, orden });
  }

  const osCobrar = path.match(/^\/api\/caja\/ordenes-servicio\/(\d+)\/cobrar$/);
  if (method === "POST" && osCobrar) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const oid = Number(osCobrar[1]);
    const row = await one("SELECT * FROM ordenes_servicio WHERE id=?", [oid]);
    if (!row) return err("Orden no encontrada.", 404);
    if (row.venta_id) return err("Esta orden ya fue cobrada.");
    const total = Number(row.total || 0);
    if (total <= 0) return err("La orden no tiene importe para cobrar.");
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    let items: { descripcion?: string; cantidad?: number; precio?: number; total?: number; clave?: string }[] = [];
    try { items = JSON.parse(String(row.items_json || "[]")); } catch { items = []; }
    if (!items.length) {
      items = [{ descripcion: String(row.descripcion_item || `OS #${oid}`), cantidad: 1, precio: total, total, clave: "" }];
    }
    const t = ahora();
    const fecha = hoy();
    const hora = t.slice(11, 16);
    const facturar = [1, true, "1", "true", "si", "sí"].includes(data.facturar as never)
      ? 1
      : Number(row.facturar || 0);
    const medio = normalizarMedio(data.medio_pago || "efectivo", "gas");
    const descVenta = `OS #${oid} · ${row.descripcion_item} · ${String(row.trabajo || "").replace(/,/g, " + ")}`;
    const vcur = await run(
      `INSERT INTO ventas_caja (
        fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total, medio_pago,
        facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit, usuario_id, creado_en, actualizado_en
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        fecha, hora, "general", "", descVenta, 1, total, total, medio,
        facturar, facturar ? "pendiente" : "no",
        row.cliente_id, row.cliente_nombre, row.cliente_cuit || "", u.id, t, t,
      ],
    );
    const ventaId = Number(vcur.lastInsertRowid);
    for (const it of items) {
      await run(
        `INSERT INTO ventas_caja_items (venta_id, tipo, gas, descripcion, cantidad, precio_unitario, total, precio_clave)
         VALUES (?,?,?,?,?,?,?,?)`,
        [
          ventaId, "general", "",
          it.descripcion || "Servicio",
          Number(it.cantidad || 1),
          Number(it.precio || it.total || 0),
          Number(it.total || 0),
          it.clave || "",
        ],
      );
    }
    let nuevoEstado = String(data.estado || "entregado").trim().toLowerCase();
    if (!["pendiente", "en_proceso", "listo", "entregado", "cancelado"].includes(nuevoEstado)) {
      nuevoEstado = "entregado";
    }
    await run("UPDATE ordenes_servicio SET venta_id=?, estado=?, actualizado_en=? WHERE id=?", [
      ventaId, nuevoEstado, t, oid,
    ]);
    const orden = await one("SELECT * FROM ordenes_servicio WHERE id=?", [oid]);
    if (orden) orden.items = items;
    return json({ ok: true, orden, venta_id: ventaId });
  }

  if (key === "GET /api/caja/ventas") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    let desde = parseFecha(q.get("desde") || q.get("fecha") || hoy());
    let hasta = parseFecha(q.get("hasta") || q.get("fecha") || desde);
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const estado = String(q.get("estado") || "").trim();
    let sql = `SELECT v.*, u.nombre AS usuario_nombre,
        c.id AS comprobante_id, c.tipo AS comprobante_tipo, c.cae AS comprobante_cae,
        c.numero_txt AS comprobante_numero, c.estado AS comprobante_estado,
        c.saldo AS comprobante_saldo, c.asoc_id AS comprobante_asoc,
        c.punto_venta_afip AS comprobante_pto, COALESCE(cl.rubro, c.mostrador_rubro) AS cliente_rubro,
        c.condicion_pago_id AS condicion_pago_id, cp.nombre AS condicion_pago_nombre,
        (SELECT COUNT(*) FROM comprobantes n WHERE n.asoc_id=c.id AND n.tipo LIKE 'nota_credito%') AS nc_count
      FROM ventas_caja v
      LEFT JOIN usuarios u ON u.id=v.usuario_id
      LEFT JOIN clientes cl ON cl.id=v.cliente_id
      LEFT JOIN comprobantes c ON c.id=(
        SELECT MAX(x.id) FROM comprobantes x
        WHERE x.venta_caja_id=v.id
          AND (v.tipo LIKE 'nota_credito%' OR x.tipo NOT LIKE 'nota_credito%')
      )
      LEFT JOIN condiciones_pago cp ON cp.id=c.condicion_pago_id
      WHERE v.fecha>=? AND v.fecha<=?`;
    const args: (string | number)[] = [desde, hasta];
    const estados = estado.split(",").map((s) => s.trim()).filter(Boolean);
    if (estados.length) {
      const parts: string[] = [];
      for (const e of estados) {
        if (e === "pendiente") parts.push("v.estado_factura='pendiente'");
        else if (e === "facturado") parts.push("IFNULL(c.cae,'')!=''");
        else if (e === "contado") parts.push("(v.tipo!='salida' AND IFNULL(c.cae,'')='' AND v.tipo NOT LIKE 'nota_credito%')");
        else if (e === "caja") parts.push("(v.tipo NOT LIKE 'nota_credito%' AND v.tipo!='salida' AND IFNULL(c.cae,'')='')");
        else if (e === "comprobantes") parts.push("c.id IS NOT NULL");
        else if (e === "nc") parts.push("v.tipo LIKE 'nota_credito%'");
        else if (e === "salida") parts.push("v.tipo='salida'");
        else if (e === "presupuesto") parts.push("1=0"); /* solo vienen de comprobantes */
        else if (e === "cuenta") parts.push("(IFNULL(v.medio_pago,'')='cuenta_corriente' OR IFNULL(c.saldo,0)>0.009)");
        else if (e === "recibo") parts.push("1=0"); /* vienen de cobros */
      }
      if (parts.length) sql += " AND (" + parts.join(" OR ") + ")";
    }
    const qTxt = String(q.get("q") || "").trim();
    if (qTxt) {
      sql += " AND (v.descripcion LIKE ? OR IFNULL(v.cliente_nombre,'') LIKE ? OR IFNULL(v.cliente_cuit,'') LIKE ?)";
      const like = `%${qTxt}%`;
      args.push(like, like, like);
    }
    const medioF = String(q.get("medio") || "").trim().toLowerCase();
    if (medioF) {
      sql += " AND IFNULL(v.medio_pago,'efectivo')=?";
      args.push(medioF);
    }
    const cliF = String(q.get("cliente") || "").trim();
    if (cliF) {
      sql += " AND (IFNULL(v.cliente_nombre,'') LIKE ? OR IFNULL(v.cliente_cuit,'') LIKE ?)";
      const like = `%${cliF}%`;
      args.push(like, like);
    }
    const gasF = String(q.get("gas") || "").trim().toLowerCase();
    if (gasF && gasF !== "general") {
      sql += " AND v.gas=?";
      args.push(gasF);
    } else if (gasF === "general") {
      sql += " AND (v.gas IS NULL OR TRIM(v.gas)='')";
    }
    const ptoF = parseInt(String(q.get("pto") || "").replace(/\D/g, ""), 10) || 0;
    if (ptoF) {
      sql += " AND CAST(IFNULL(c.punto_venta_afip,'0') AS INTEGER)=?";
      args.push(ptoF);
    }
    const condRaw = String(q.get("cond") || "").trim();
    const sinCond = condRaw === "sin";
    const condF = sinCond ? 0 : Number(condRaw) || 0;
    const pasaCond = (id: unknown) => {
      if (sinCond) return !Number(id || 0);
      if (condF) return Number(id || 0) === condF;
      return true;
    };
    if (sinCond) sql += " AND IFNULL(c.condicion_pago_id,0)=0 AND v.tipo!='salida'";
    else if (condF) {
      sql += " AND c.condicion_pago_id=?";
      args.push(condF);
    }
    sql += " ORDER BY v.fecha DESC, v.id DESC LIMIT 400";
    const ventas = await all(sql, args);
    try {
      const huerfanas = await all(
        `SELECT c.id, c.tipo, c.numero_txt, c.fecha, c.cliente_id, c.cliente_nombre, c.cliente_cuit,
                c.total, c.saldo, c.cae, c.estado, c.asoc_id, c.venta_caja_id, c.punto_venta_afip,
                c.condicion_pago_id, cp.nombre AS condicion_pago_nombre,
                COALESCE(cl.rubro, c.mostrador_rubro) AS cliente_rubro
         FROM comprobantes c
         LEFT JOIN clientes cl ON cl.id=c.cliente_id
         LEFT JOIN condiciones_pago cp ON cp.id=c.condicion_pago_id
         WHERE c.tipo LIKE 'nota_credito%' AND c.fecha>=? AND c.fecha<=?
           AND NOT EXISTS (
             SELECT 1 FROM ventas_caja v WHERE v.id=c.venta_caja_id AND v.tipo LIKE 'nota_credito%'
           )`,
        [desde, hasta],
      );
      for (const n of huerfanas) {
        if (ptoF && Number(n.punto_venta_afip || 0) !== ptoF) continue;
        if (!pasaCond(n.condicion_pago_id)) continue;
        if (estados.length) {
          const quiereNc = estados.includes("nc") || estados.includes("comprobantes");
          const quiereFac = estados.includes("facturado") && n.cae;
          if (!quiereNc && !quiereFac) continue;
          if (estados.includes("facturado") && !estados.includes("nc") && !estados.includes("comprobantes") && !n.cae) continue;
        }
        if (qTxt) {
          const hay = `${n.numero_txt || ""} ${n.cliente_nombre || ""}`.toLowerCase().includes(qTxt.toLowerCase());
          if (!hay) continue;
        }
        ventas.push({
          id: n.venta_caja_id,
          fecha: n.fecha,
          hora: "",
          tipo: n.tipo,
          descripcion: `NC ${n.numero_txt}`,
          total: n.total,
          cliente_id: n.cliente_id,
          cliente_nombre: n.cliente_nombre,
          cliente_cuit: n.cliente_cuit,
          estado_factura: n.cae ? "facturado" : "no",
          comprobante_id: n.id,
          comprobante_tipo: n.tipo,
          comprobante_cae: n.cae,
          comprobante_numero: n.numero_txt,
          comprobante_estado: n.estado,
          comprobante_saldo: n.saldo,
          comprobante_asoc: n.asoc_id,
          comprobante_pto: n.punto_venta_afip,
          cliente_rubro: n.cliente_rubro,
          condicion_pago_id: n.condicion_pago_id,
          condicion_pago_nombre: n.condicion_pago_nombre,
          nc_count: 0,
        });
      }
      ventas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || Number(b.id || 0) - Number(a.id || 0));
    } catch { /* ok */ }
    try {
      const incluirPresu = !estados.length
        || estados.includes("presupuesto")
        || estados.includes("comprobantes");
      if (incluirPresu) {
        const prefs = await all(
          `SELECT c.id, c.tipo, c.numero_txt, c.fecha, c.creado_en, c.cliente_id, c.cliente_nombre,
                  c.cliente_cuit, c.total, c.saldo, c.estado, c.observaciones, c.usuario_id,
                  c.condicion_pago_id, cp.nombre AS condicion_pago_nombre,
                  COALESCE(cl.rubro, c.mostrador_rubro) AS cliente_rubro,
                  u.nombre AS usuario_nombre
           FROM comprobantes c
           LEFT JOIN clientes cl ON cl.id=c.cliente_id
           LEFT JOIN usuarios u ON u.id=c.usuario_id
           LEFT JOIN condiciones_pago cp ON cp.id=c.condicion_pago_id
           WHERE c.tipo='presupuesto' AND c.fecha>=? AND c.fecha<=?
           ORDER BY c.fecha DESC, c.id DESC LIMIT 400`,
          [desde, hasta],
        );
        for (const p of prefs) {
          if (medioF || gasF || ptoF) continue;
          if (!pasaCond(p.condicion_pago_id)) continue;
          if (qTxt) {
            const hay = `${p.numero_txt || ""} ${p.cliente_nombre || ""} ${p.observaciones || ""}`
              .toLowerCase()
              .includes(qTxt.toLowerCase());
            if (!hay) continue;
          }
          if (cliF) {
            const hay = `${p.cliente_nombre || ""} ${p.cliente_cuit || ""}`
              .toLowerCase()
              .includes(cliF.toLowerCase());
            if (!hay) continue;
          }
          ventas.push({
            id: null,
            fecha: p.fecha,
            hora: String(p.creado_en || "").length > 10 ? String(p.creado_en).slice(11, 16) : "",
            tipo: "presupuesto",
            descripcion: p.observaciones || `Presupuesto ${p.numero_txt || ""}`,
            total: p.total,
            medio_pago: "",
            cliente_id: p.cliente_id,
            cliente_nombre: p.cliente_nombre,
            cliente_cuit: p.cliente_cuit,
            estado_factura: "presupuesto",
            cliente_rubro: p.cliente_rubro,
            usuario_nombre: p.usuario_nombre || "",
            comprobante_id: p.id,
            comprobante_tipo: "presupuesto",
            comprobante_cae: "",
            comprobante_numero: p.numero_txt,
            comprobante_estado: p.estado,
            comprobante_saldo: p.saldo,
            condicion_pago_id: p.condicion_pago_id,
            condicion_pago_nombre: p.condicion_pago_nombre,
            nc_count: 0,
          });
        }
        ventas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || Number(b.comprobante_id || b.id || 0) - Number(a.comprobante_id || a.id || 0));
      }
    } catch { /* ok */ }
    try {
      const incluirRecibos = (!estados.length || estados.includes("recibo")) && !gasF && !ptoF && !condF && !sinCond;
      if (incluirRecibos) {
        const recibos = await all(
          `SELECT r.*, us.nombre AS usuario_nombre
           FROM cobros r
           LEFT JOIN usuarios us ON us.id=r.usuario_id
           WHERE r.fecha>=? AND r.fecha<=?
           ORDER BY r.fecha DESC, r.id DESC LIMIT 400`,
          [desde, hasta],
        );
        for (const r of recibos) {
          if (medioF && String(r.medio_pago || "efectivo").toLowerCase() !== medioF) continue;
          const texto = `${r.numero_txt || ""} ${r.cliente_nombre || ""} ${r.cliente_cuit || ""} ${r.observaciones || ""}`.toLowerCase();
          if (qTxt && !texto.includes(qTxt.toLowerCase())) continue;
          if (cliF && !texto.includes(cliF.toLowerCase())) continue;
          ventas.push({
            id: null,
            cobro_id: r.id,
            fecha: r.fecha,
            hora: r.hora || "",
            tipo: "recibo",
            descripcion: `Recibo ${r.numero_txt || ""}${r.observaciones ? " · " + r.observaciones : ""}`,
            total: r.total,
            medio_pago: r.medio_pago,
            cliente_id: r.cliente_id,
            cliente_nombre: r.cliente_nombre,
            cliente_cuit: r.cliente_cuit,
            estado_factura: "recibo",
            usuario_nombre: r.usuario_nombre || "",
            comprobante_id: null,
            comprobante_tipo: "recibo",
            comprobante_numero: r.numero_txt,
            nc_count: 0,
          });
        }
        ventas.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))
          || String(b.hora || "").localeCompare(String(a.hora || "")));
      }
    } catch { /* ok */ }
    let porProducto: unknown[] = [];
    try {
      porProducto = await all(
        `SELECT IFNULL(NULLIF(i.gas,''),'general') AS gas,
                COALESCE(MAX(p.nombre), MAX(i.descripcion), 'Otros') AS nombre,
                SUM(i.total) AS total, SUM(i.cantidad) AS cantidad, COUNT(*) AS n
         FROM ventas_caja_items i
         JOIN ventas_caja v ON v.id=i.venta_id
         LEFT JOIN precios_caja p ON p.clave=i.precio_clave
         WHERE v.fecha>=? AND v.fecha<=? AND v.tipo!='salida' AND IFNULL(v.anulada,0)=0
         GROUP BY IFNULL(NULLIF(i.gas,''),'general')
         ORDER BY total DESC`,
        [desde, hasta],
      );
    } catch {
      porProducto = [];
    }
    const recientes = await all(
      `SELECT c.id, c.nombre, c.cuit, c.direccion, c.telefono, c.codigo, c.factura_tipo
       FROM ventas_caja v JOIN clientes c ON c.id=v.cliente_id
       GROUP BY c.id ORDER BY MAX(v.id) DESC LIMIT 8`,
    );
    return json({
      ok: true,
      desde,
      hasta,
      ventas,
      precios: await preciosLista(),
      medios: await mediosLista(false),
      resumen: await resumenCaja(desde, hasta),
      recientes,
      por_producto: porProducto,
      condiciones_filtro: await all(
        "SELECT id, nombre, activo, IFNULL(borrado,0) AS borrado FROM condiciones_pago ORDER BY IFNULL(borrado,0), activo DESC, id",
      ).catch(() => all("SELECT id, nombre, activo, 0 AS borrado FROM condiciones_pago ORDER BY id")),
    });
  }

  if (key === "GET /api/caja/producto-movimientos") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const desde = parseFecha(q.get("desde") || `${hoy().slice(0, 8)}01`);
    const hasta = parseFecha(q.get("hasta") || hoy());
    const term = String(q.get("q") || q.get("gas") || "").trim().toLowerCase();
    if (term.length < 1) return err("Indicá el producto a buscar.");
    const like = `%${term}%`;
    const rows = await all(
      `SELECT i.descripcion, i.cantidad, i.total, i.gas, i.precio_clave,
              v.id AS venta_id, v.fecha, v.hora, v.cliente_nombre, v.cliente_cuit,
              v.tipo AS venta_tipo, IFNULL(v.anulada,0) AS anulada,
              c.id AS comprobante_id, c.tipo AS comprobante_tipo, c.numero_txt, c.cae
       FROM ventas_caja_items i
       JOIN ventas_caja v ON v.id=i.venta_id
       LEFT JOIN comprobantes c ON c.id=(SELECT MAX(x.id) FROM comprobantes x WHERE x.venta_caja_id=v.id)
       WHERE v.fecha>=? AND v.fecha<=? AND v.tipo!='salida'
         AND (LOWER(IFNULL(i.gas,'')) LIKE ? OR LOWER(IFNULL(i.descripcion,'')) LIKE ?
              OR LOWER(IFNULL(i.precio_clave,'')) LIKE ? OR LOWER(IFNULL(v.descripcion,'')) LIKE ?)
       ORDER BY v.fecha DESC, v.hora DESC, v.id DESC LIMIT 400`,
      [desde, hasta, like, like, like, like],
    );
    return json({ ok: true, desde, hasta, q: term, movimientos: rows });
  }

  if (key === "GET /api/caja/ventas.csv" || key === "GET /api/caja/ventas.xlsx") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    let desde = parseFecha(q.get("desde") || q.get("fecha") || hoy());
    let hasta = parseFecha(q.get("hasta") || q.get("fecha") || desde);
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const estadoExp = String(q.get("estado") || "").trim();
    const estadosExp = estadoExp.split(",").map((s) => s.trim()).filter(Boolean);
    const soloPresu = estadosExp.length === 1 && estadosExp.includes("presupuesto");
    const rows: Array<Record<string, unknown>> = [];
    if (!soloPresu) {
      const ventasRows = await all(
        `SELECT v.fecha, v.hora, v.tipo, v.descripcion, v.cantidad, v.precio_unitario, v.total,
                IFNULL(v.medio_pago,'') AS medio_pago, v.estado_factura,
                IFNULL(v.cliente_nombre,'') AS cliente_nombre, IFNULL(v.cliente_cuit,'') AS cliente_cuit,
                IFNULL(u.nombre,'') AS usuario_nombre,
                IFNULL(c.numero_txt,'') AS numero_txt, IFNULL(c.tipo,'') AS comprobante_tipo
         FROM ventas_caja v
         LEFT JOIN usuarios u ON u.id=v.usuario_id
         LEFT JOIN comprobantes c ON c.id=(
           SELECT MAX(x.id) FROM comprobantes x WHERE x.venta_caja_id=v.id AND x.tipo NOT LIKE 'nota_credito%'
         )
         WHERE v.fecha>=? AND v.fecha<=? ORDER BY v.fecha, v.id`,
        [desde, hasta],
      );
      for (const r of ventasRows) {
        if (estadosExp.includes("salida") && estadosExp.length === 1 && r.tipo !== "salida") continue;
        if (estadosExp.includes("caja") && !estadosExp.includes("salida") && r.tipo === "salida") continue;
        if (estadosExp.includes("facturado") && estadosExp.length === 1 && !String(r.comprobante_tipo || "").startsWith("factura_")) continue;
        if (estadosExp.includes("contado") && estadosExp.length === 1 && r.tipo === "salida") continue;
        rows.push(r);
      }
    }
    const incluirPresu = !estadosExp.length
      || estadosExp.includes("presupuesto")
      || estadosExp.includes("comprobantes");
    if (incluirPresu) {
      const prefs = await all(
        `SELECT c.fecha, substr(IFNULL(c.creado_en,''),12,5) AS hora, c.tipo, IFNULL(c.observaciones,'Presupuesto') AS descripcion,
                1 AS cantidad, c.total AS precio_unitario, c.total,
                '' AS medio_pago, 'presupuesto' AS estado_factura,
                IFNULL(c.cliente_nombre,'') AS cliente_nombre, IFNULL(c.cliente_cuit,'') AS cliente_cuit,
                IFNULL(u.nombre,'') AS usuario_nombre,
                IFNULL(c.numero_txt,'') AS numero_txt, c.tipo AS comprobante_tipo
         FROM comprobantes c
         LEFT JOIN usuarios u ON u.id=c.usuario_id
         WHERE c.tipo='presupuesto' AND c.fecha>=? AND c.fecha<=?
         ORDER BY c.fecha, c.id`,
        [desde, hasta],
      );
      rows.push(...prefs);
      rows.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    }
    const cols = [
      "fecha", "hora", "tipo", "descripcion", "cantidad", "precio_unitario", "total",
      "medio_pago", "estado_factura", "cliente", "cuit", "numero", "usuario",
    ];
    const cell = (r: Record<string, unknown>) => [
      r.fecha, r.hora, r.comprobante_tipo || r.tipo, r.descripcion, r.cantidad, r.precio_unitario, r.total,
      r.medio_pago, r.estado_factura, r.cliente_nombre, r.cliente_cuit, r.numero_txt, r.usuario_nombre,
    ];
    if (key.endsWith(".xlsx")) {
      const escXml = (v: unknown) => String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
      const tipoCelda = (v: unknown) => {
        if (v == null || v === "") return { t: "String", v: "" };
        if (typeof v === "number" || /^-?\d+(\.\d+)?$/.test(String(v))) return { t: "Number", v: String(v) };
        return { t: "String", v: String(v) };
      };
      const filaXml = (vals: unknown[]) =>
        `<Row>${vals.map((v) => {
          const c = tipoCelda(v);
          return `<Cell><Data ss:Type="${c.t}">${escXml(c.v)}</Data></Cell>`;
        }).join("")}</Row>`;
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Ventas">
  <Table>
   ${filaXml(cols)}
   ${rows.map((r) => filaXml(cell(r))).join("\n   ")}
  </Table>
 </Worksheet>
</Workbook>`;
      return new Response(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.ms-excel; charset=utf-8",
          "Content-Disposition": `attachment; filename=ventas-${desde}_${hasta}.xls`,
        },
      });
    }
    const escCsv = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      cols.join(";"),
      ...rows.map((r) => cell(r).map(escCsv).join(";")),
    ];
    const body = "\ufeff" + lines.join("\n");
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename=caja-${desde}_${hasta}.csv`,
      },
    });
  }

  if (key === "GET /api/caja/libro-iva") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    let desde = parseFecha(q.get("desde") || `${hoy().slice(0, 8)}01`);
    let hasta = parseFecha(q.get("hasta") || hoy());
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const cuerpo = await armarLibroIva(desde, hasta);
    if (!cuerpo) return err("No hay facturas con CAE en ese período.");
    const nombre = nombreLibroIva(desde, hasta);
    return new Response(cuerpo, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nombre}"`,
      },
    });
  }

  if (key === "GET /api/caja/libro-iva-informe") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    let desde = parseFecha(q.get("desde") || `${hoy().slice(0, 8)}01`);
    let hasta = parseFecha(q.get("hasta") || hoy());
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    return json({ ok: true, desde, hasta, comprobantes: await informeIvaVentas(desde, hasta) });
  }

  if (key === "GET /api/caja/libro-iva-arca") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    let desde = parseFecha(q.get("desde") || `${hoy().slice(0, 8)}01`);
    let hasta = parseFecha(q.get("hasta") || hoy());
    if (hasta < desde) [desde, hasta] = [hasta, desde];
    const pack = await armarLibroIvaDigitalArca(desde, hasta);
    if (!pack.resumen.ventas && !pack.resumen.compras) {
      return err("No hay comprobantes de ventas con CAE ni compras en ese período.");
    }
    return json({
      ok: true,
      desde,
      hasta,
      ...pack,
    });
  }

  if (key === "PUT /api/caja/precios") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const items = data.precios ?? data;
    let pares: [string, unknown][] = [];
    if (items && typeof items === "object" && !Array.isArray(items)) {
      pares = Object.entries(items as Record<string, unknown>);
    } else if (Array.isArray(items)) {
      pares = items
        .filter((it): it is Record<string, unknown> => !!it && typeof it === "object")
        .map((it) => [String(it.clave || ""), it.precio]);
    }
    const unidades = (data.unidades || {}) as Record<string, unknown>;
    if (unidades && typeof unidades === "object") {
      for (const [clave, unidad] of Object.entries(unidades)) {
        if (!clave.startsWith("gas:")) continue;
        const exists = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [clave]);
        if (!exists) continue;
        let uu = String(unidad || "").trim().toLowerCase();
        if (["kg", "kilo", "kilos"].includes(uu)) uu = "kg";
        else if (["m", "m3", "m³", "metro", "metros"].includes(uu)) uu = "m3";
        else return err(`Unidad inválida para ${clave}. Usá kg o m3.`);
        await run("UPDATE precios_caja SET unidad=? WHERE clave=?", [uu, clave]);
      }
    }
    const minimos = (data.minimos || {}) as Record<string, unknown>;
    if (minimos && typeof minimos === "object") {
      for (const [clave, valor] of Object.entries(minimos)) {
        if (!clave.startsWith("gas:")) continue;
        const exists = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [clave]);
        if (!exists) continue;
        try {
          const n = valor === "" || valor == null ? 0 : parseMonto(valor);
          await run("UPDATE precios_caja SET precio_minimo=? WHERE clave=?", [n, clave]);
        } catch {
          return err(`Carga mínima inválida para ${clave}.`);
        }
      }
    }
    const codigos = (data.codigos || {}) as Record<string, unknown>;
    if (codigos && typeof codigos === "object") {
      for (const [clave, valor] of Object.entries(codigos)) {
        if (!clave.startsWith("gas:") && !clave.startsWith("reg:")) continue;
        const exists = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [clave]);
        if (!exists) continue;
        const codigo = String(valor || "").trim().toUpperCase().slice(0, 24);
        await run("UPDATE precios_caja SET codigo=? WHERE clave=?", [codigo || null, clave]);
      }
    }
    for (const [claveRaw, precio] of pares) {
      const clave = String(claveRaw || "");
      if (clave.startsWith("unidad:") || clave.startsWith("minimo:") || clave.startsWith("codigo:")) continue;
      const exists = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [clave]);
      if (!exists) continue;
      try {
        const n = parseMonto(precio);
        await run("UPDATE precios_caja SET precio=? WHERE clave=?", [n, clave]);
      } catch {
        return err(`Precio inválido para ${clave}.`);
      }
    }
    return json({ ok: true, precios: await preciosLista() });
  }

  if (key === "POST /api/caja/precios/gas") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre || "").trim();
    if (nombre.length < 2) return err("Escribí el nombre del gas.");
    const clave = slugGas(String(data.clave || nombre));
    if (!clave) return err("El nombre no da una clave válida.");
    let unidad = String(data.unidad || "m3").trim().toLowerCase();
    if (["kg", "kilo", "kilos"].includes(unidad)) unidad = "kg";
    else if (["m", "m3", "m³", "metro", "metros"].includes(unidad)) unidad = "m3";
    else return err("Unidad inválida. Usá kg o m3.");
    let precio = 0;
    let precioReg = 0;
    let precioMin = 0;
    try {
      precio = data.precio != null && data.precio !== "" ? parseMonto(data.precio) : 0;
      precioReg =
        data.precio_regulador != null && data.precio_regulador !== ""
          ? parseMonto(data.precio_regulador)
          : 0;
      precioMin =
        data.precio_minimo != null && data.precio_minimo !== ""
          ? parseMonto(data.precio_minimo)
          : 0;
    } catch {
      return err("Precio inválido.");
    }
    const existe = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [`gas:${clave}`]);
    if (existe) return err(`Ya existe el gas «${clave}».`);
    const maxOrd = await one("SELECT COALESCE(MAX(orden),0) AS m FROM precios_caja WHERE tipo='gas'");
    const orden = Number(maxOrd?.m || 0) + 1;
    const codigoGas = String(data.codigo || "").trim().toUpperCase().slice(0, 24)
      || clave.replace(/_/g, "").slice(0, 8).toUpperCase();
    const codigoReg = String(data.codigo_regulador || "").trim().toUpperCase().slice(0, 24)
      || (`REG${clave.replace(/[^a-z0-9]/gi, "").slice(0, 6)}`).toUpperCase();
    await run(
      "INSERT INTO precios_caja (clave, nombre, tipo, precio, unidad, orden, precio_minimo, codigo) VALUES (?,?,?,?,?,?,?,?)",
      [`gas:${clave}`, nombre, "gas", precio, unidad, orden, precioMin, codigoGas],
    );
    await run(
      "INSERT INTO precios_caja (clave, nombre, tipo, precio, unidad, orden, codigo) VALUES (?,?,?,?,?,?,?)",
      [`reg:${clave}`, `Regulador ${nombre}`, "regulador", precioReg, "u", orden, codigoReg],
    );
    return json({ ok: true, clave, precios: await preciosLista() });
  }

  const delGas = path.match(/^\/api\/caja\/precios\/gas\/([^/]+)$/);
  if (method === "DELETE" && delGas) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const gas = slugGas(decodeURIComponent(delGas[1]));
    if (!gas) return err("Gas inválido.");
    const row = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [`gas:${gas}`]);
    if (!row) return err("Ese gas no está en la lista.", 404);
    await run("DELETE FROM precios_caja WHERE clave IN (?,?)", [`gas:${gas}`, `reg:${gas}`]);
    return json({ ok: true, precios: await preciosLista() });
  }

  if (key === "POST /api/caja/precios/servicio") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre || "").trim();
    if (nombre.length < 2) return err("Escribí el nombre del artículo de servicio.");
    const clave = `serv:${slugGas(String(data.clave || nombre))}`;
    if (clave === "serv:") return err("El nombre no da una clave válida.");
    const existe = await one("SELECT 1 AS n FROM precios_caja WHERE clave=?", [clave]);
    if (existe) return err("Ya existe ese artículo de servicio.");
    let precio = 0;
    try {
      precio = data.precio != null && data.precio !== "" ? parseMonto(data.precio) : 0;
    } catch {
      return err("Precio inválido.");
    }
    const maxOrd = await one("SELECT COALESCE(MAX(orden),0) AS m FROM precios_caja WHERE tipo='servicio'");
    await run(
      "INSERT INTO precios_caja (clave, nombre, tipo, precio, unidad, orden) VALUES (?,?,?,?,?,?)",
      [clave, nombre, "servicio", precio, "u", Number(maxOrd?.m || 90) + 1],
    );
    return json({ ok: true, clave, precios: await preciosLista() });
  }

  if (key === "PUT /api/caja/precios/servicios") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const items = Array.isArray(data.items) ? data.items : [];
    for (const raw of items as Array<Record<string, unknown>>) {
      const clave = String(raw.clave || "");
      if (!clave.startsWith("serv:")) continue;
      const exists = await one("SELECT 1 AS n FROM precios_caja WHERE clave=? AND tipo='servicio'", [clave]);
      if (!exists) continue;
      const nombre = String(raw.nombre || "").trim();
      if (nombre.length >= 2) {
        await run("UPDATE precios_caja SET nombre=? WHERE clave=?", [nombre, clave]);
      }
      if (raw.precio != null && raw.precio !== "") {
        try {
          const n = parseMonto(raw.precio);
          await run("UPDATE precios_caja SET precio=? WHERE clave=?", [n, clave]);
        } catch {
          return err(`Precio inválido para ${clave}.`);
        }
      }
    }
    return json({ ok: true, precios: await preciosLista() });
  }

  const delServ = path.match(/^\/api\/caja\/precios\/servicio\/([^/]+)$/);
  if (method === "DELETE" && delServ) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const clave = decodeURIComponent(delServ[1]);
    if (!clave.startsWith("serv:")) return err("Artículo inválido.");
    const row = await one("SELECT 1 AS n FROM precios_caja WHERE clave=? AND tipo='servicio'", [clave]);
    if (!row) return err("Ese artículo no está en la lista.", 404);
    await run("DELETE FROM precios_caja WHERE clave=?", [clave]);
    return json({ ok: true, precios: await preciosLista() });
  }

  if (key === "GET /api/caja/medios") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const todos = String(new URL(ctx.request.url).searchParams.get("todos") || "") === "1";
    if (todos && !puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    return json({ ok: true, medios: await mediosLista(todos) });
  }

  if (key === "POST /api/caja/medios") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre || "").trim();
    if (nombre.length < 2) return err("Escribí el nombre del medio de pago.");
    const clave = slugMedio(String(data.clave || nombre));
    if (!clave) return err("Clave inválida.");
    const existe = await one("SELECT 1 AS n FROM medios_pago WHERE clave=?", [clave]);
    if (existe) return err(`Ya existe el medio «${clave}».`);
    const maxOrd = await one("SELECT COALESCE(MAX(orden),0) AS m FROM medios_pago");
    const enCobro = data.en_cobro === false || data.en_cobro === 0 || data.en_cobro === "0" ? 0 : 1;
    const enSalida = data.en_salida === false || data.en_salida === 0 || data.en_salida === "0" ? 0 : 1;
    await run(
      "INSERT INTO medios_pago (clave, nombre, orden, en_cobro, en_salida, activo) VALUES (?,?,?,?,?,1)",
      [clave, nombre, Number(maxOrd?.m || 0) + 1, enCobro, enSalida],
    );
    return json({ ok: true, medio: await one("SELECT * FROM medios_pago WHERE clave=?", [clave]), medios: await mediosLista(true) });
  }

  const medioPut = path.match(/^\/api\/caja\/medios\/([^/]+)$/);
  if (method === "PUT" && medioPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const clave = decodeURIComponent(medioPut[1]);
    const actual = await one("SELECT * FROM medios_pago WHERE clave=?", [clave]);
    if (!actual) return err("Medio no encontrado.", 404);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = data.nombre != null ? String(data.nombre).trim() : String(actual.nombre);
    if (nombre.length < 2) return err("Nombre inválido.");
    const enCobro = data.en_cobro != null
      ? (data.en_cobro === true || data.en_cobro === 1 || data.en_cobro === "1" ? 1 : 0)
      : Number(actual.en_cobro) ? 1 : 0;
    const enSalida = data.en_salida != null
      ? (data.en_salida === true || data.en_salida === 1 || data.en_salida === "1" ? 1 : 0)
      : Number(actual.en_salida) ? 1 : 0;
    const activo = data.activo != null
      ? (data.activo === true || data.activo === 1 || data.activo === "1" ? 1 : 0)
      : Number(actual.activo) ? 1 : 0;
    const orden = data.orden != null ? Number(data.orden) || Number(actual.orden) : Number(actual.orden);
    await run(
      "UPDATE medios_pago SET nombre=?, en_cobro=?, en_salida=?, activo=?, orden=? WHERE clave=?",
      [nombre, enCobro, enSalida, activo, orden, clave],
    );
    return json({ ok: true, medio: await one("SELECT * FROM medios_pago WHERE clave=?", [clave]), medios: await mediosLista(true) });
  }

  if (method === "DELETE" && medioPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const clave = decodeURIComponent(medioPut[1]);
    const actual = await one("SELECT * FROM medios_pago WHERE clave=?", [clave]);
    if (!actual) return err("Medio no encontrado.", 404);
    if (clave === "efectivo") return err("No se puede borrar el medio Efectivo.");
    const enUso = await one(
      "SELECT COUNT(*) AS n FROM ventas_caja WHERE IFNULL(medio_pago,'')=?",
      [clave],
    );
    if (Number(enUso?.n || 0) > 0) {
      await run("UPDATE medios_pago SET activo=0 WHERE clave=?", [clave]);
      return json({
        ok: true,
        desactivado: true,
        mensaje: "Está en uso: se desactivó en lugar de borrarlo.",
        medios: await mediosLista(true),
      });
    }
    await run("DELETE FROM medios_pago WHERE clave=?", [clave]);
    return json({ ok: true, borrado: true, medios: await mediosLista(true) });
  }

  if (key === "POST /api/caja/presupuesto") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const itemsIn = Array.isArray(data.items) ? data.items as Array<Record<string, unknown>> : [];
    if (!itemsIn.length) return err("Sumá al menos un ítem al ticket para armar el presupuesto.");
    const items: Array<{ descripcion: string; cantidad: number; precio: number; total: number; precio_clave?: string }> = [];
    let total = 0;
    for (const raw of itemsIn) {
      const desc = String(raw.descripcion || "").trim();
      const cant = Number(String(raw.cantidad ?? 1).toString().replace(",", "."));
      let pu = Number(String(raw.precio ?? raw.precio_unitario ?? 0).toString().replace(",", "."));
      let sub = Number(String(raw.total ?? raw.subtotal ?? 0).toString().replace(",", "."));
      if (!desc) return err("Cada línea necesita descripción.");
      if (!(cant > 0) || !Number.isFinite(cant)) return err("Cantidad inválida en una línea.");
      if (!Number.isFinite(pu) || pu < 0) pu = 0;
      if (!Number.isFinite(sub) || sub <= 0) sub = Math.round(cant * pu * 100) / 100;
      if (!(sub > 0) && !(pu > 0)) return err("Indicá precio en las líneas del presupuesto.");
      if (!(pu > 0) && sub > 0) pu = Math.round((sub / cant) * 100) / 100;
      total += sub;
      let precioClave = String(raw.precio_caja_clave || raw.precio_clave || "").trim();
      if (!precioClave) {
        const tipoIt = String(raw.tipo || "").trim();
        const g = String(raw.gas || "").trim().toLowerCase();
        if (g && (tipoIt === "gas" || tipoIt === "regulador")) {
          precioClave = `${tipoIt === "regulador" ? "reg" : "gas"}:${g}`;
        }
      }
      items.push({
        descripcion: desc,
        cantidad: cant,
        precio: pu,
        total: sub,
        precio_clave: precioClave,
      });
    }
    total = Math.round(total * 100) / 100;
    if (!(total > 0)) return err("El presupuesto necesita un total mayor a cero.");
    let clienteId: number | null = data.cliente_id != null ? Number(data.cliente_id) || null : null;
    let clienteNombre = String(data.cliente_nombre || "").trim();
    let clienteCuit = String(data.cliente_cuit || "").trim();
    if (clienteId) {
      const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [clienteId]);
      if (!cli) return err("Cliente inválido.");
      clienteNombre = String(nombreFiscal(cli) || clienteNombre || "");
      clienteCuit = String(cli.cuit || clienteCuit || "");
    }
    if (!clienteNombre) clienteNombre = "A confirmar";
    const obs = String(data.observaciones || data.descripcion || "Presupuesto").trim() || "Presupuesto";
    const comp = await insertarComprobanteVenta({
      tipo: "presupuesto",
      vid: null,
      fecha: hoy(),
      clienteId,
      clienteNombre,
      clienteCuit,
      total,
      saldo: 0,
      estado: "presupuesto",
      obs,
      usuarioId: Number(u.id),
      condicionPagoId: null,
      items,
      afip: null,
    });
    if (!comp) return err("No se pudo crear el presupuesto.");
    return json({ ok: true, comprobante: conLabel(comp) });
  }

  if (key === "POST /api/caja/ventas") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    let tipo = String(data.tipo || "").trim();
    const itemsIn = Array.isArray(data.items) ? data.items : null;
    if (tipo === "salida") {
      /* sin ítems */
    } else if (!itemsIn && !["gas", "regulador", "general", "salida"].includes(tipo)) {
      return err("Elegí qué estás registrando.");
    }
    let gas = String(data.gas || "").trim().toLowerCase();
    let descripcion = String(data.descripcion || "").trim();
    let cliente_id: number | null = null;
    let cliente_nombre = "";
    let cliente_cuit = "";
    let facturar = Boolean(data.facturar) && tipo !== "salida";
    let cantidad = 0;
    let precio = 0;
    let total = 0;
    type Linea = {
      tipo: string;
      gas: string;
      descripcion: string;
      cantidad: number;
      precio: number;
      total: number;
      precio_clave: string;
    };
    const lineas: Linea[] = [];

    async function armarLinea(raw: Record<string, unknown>): Promise<Linea | string> {
      const tipoIt = String(raw.tipo || "gas").trim();
      if (!["gas", "regulador", "general"].includes(tipoIt)) return "Tipo de ítem inválido.";
      if (tipoIt === "gas" || tipoIt === "regulador") {
        const g = String(raw.gas || "").trim().toLowerCase();
        const pref = tipoIt === "gas" ? "gas" : "reg";
        const rowP = await one("SELECT * FROM precios_caja WHERE clave=?", [`${pref}:${g}`]);
        if (!rowP) return "Elegí el gas de cada ítem.";
        if (Number(rowP.precio || 0) <= 0) return `Falta el precio de ${rowP.nombre}.`;
        let cant = Math.round(Number(raw.cantidad || 0) * 100) / 100;
        if (!(cant > 0)) return "Indicá la cantidad de cada ítem.";
        let pu = Number(rowP.precio);
        const puIn = raw.precio ?? raw.precio_unitario;
        if (puIn != null && puIn !== "") {
          try {
            pu = typeof puIn === "number" ? Math.round(Number(puIn) * 100) / 100 : parseMonto(puIn);
          } catch {
            return "El precio de un ítem no es válido.";
          }
          if (pu < 0) return "El precio de un ítem no es válido.";
        }
        let tot = Math.round(cant * pu * 100) / 100;
        if (raw.total != null && raw.total !== "") {
          try {
            tot = parseMonto(raw.total);
          } catch {
            return "El total de un ítem no es válido.";
          }
          if (tot <= 0) return "El total de cada ítem debe ser mayor a cero.";
          if (puIn == null || puIn === "") pu = cant ? Math.round((tot / cant) * 100) / 100 : pu;
        }
        const unidad = String(rowP.unidad || "m3").toLowerCase();
        const suf = ["kg", "kilo", "kilos"].includes(unidad) ? "kg" : "m³";
        const desc =
          tipoIt === "gas"
            ? `${rowP.nombre} ${cant} ${suf}`
            : `${rowP.nombre} x ${cant}`;
        return {
          tipo: tipoIt,
          gas: g,
          descripcion: desc,
          cantidad: cant,
          precio: pu,
          total: tot,
          precio_clave: String(rowP.clave),
        };
      }
      const desc = String(raw.descripcion || "").trim();
      if (desc.length < 2) return "Escribí qué se vendió en cada ítem.";
      let cant = Math.round(Number(raw.cantidad || 1) * 100) / 100;
      if (!(cant > 0)) cant = 1;
      let tot: number;
      try {
        tot = parseMonto(raw.total != null && raw.total !== "" ? raw.total : raw.precio);
      } catch {
        return "Indicá el precio de cada ítem.";
      }
      if (tot <= 0) return "Indicá el precio de cada ítem.";
      return {
        tipo: "general",
        gas: "",
        descripcion: desc,
        cantidad: cant,
        precio: Math.round((tot / cant) * 100) / 100,
        total: Math.round(tot * 100) / 100,
        precio_clave: "",
      };
    }

    if (itemsIn) {
      for (const raw of itemsIn) {
        if (!raw || typeof raw !== "object") return err("Hay un ítem que no se puede leer.");
        const linea = await armarLinea(raw as Record<string, unknown>);
        if (typeof linea === "string") return err(linea);
        lineas.push(linea);
      }
      if (!lineas.length) return err("Sumá al menos un ítem antes de grabar.");
      if (lineas.length === 1) {
        tipo = lineas[0].tipo;
        gas = lineas[0].gas;
        descripcion = lineas[0].descripcion;
        cantidad = lineas[0].cantidad;
        precio = lineas[0].precio;
        total = lineas[0].total;
      } else {
        tipo = "mixto";
        gas = "";
        descripcion = lineas.map((x) => x.descripcion).join(" + ");
        if (descripcion.length > 240) descripcion = descripcion.slice(0, 237) + "…";
        cantidad = lineas.length;
        total = Math.round(lineas.reduce((s, x) => s + x.total, 0) * 100) / 100;
        precio = total;
      }
      if (data.total != null && data.total !== "") {
        try {
          const totalManual = parseMonto(data.total);
          if (totalManual <= 0) return err("El total debe ser mayor a cero.");
          if (Math.abs(totalManual - total) > 0.02) {
            if (lineas.length === 1) {
              lineas[0].total = totalManual;
              if (lineas[0].cantidad) lineas[0].precio = Math.round((totalManual / lineas[0].cantidad) * 100) / 100;
            } else {
              const last = lineas[lineas.length - 1];
              last.total = Math.round((last.total + (totalManual - total)) * 100) / 100;
              if (last.cantidad) last.precio = Math.round((last.total / last.cantidad) * 100) / 100;
            }
          }
          total = totalManual;
          precio = lineas.length === 1 ? lineas[0].precio : total;
        } catch {
          return err("El total no es válido.");
        }
      }
    } else if (tipo === "gas" || tipo === "regulador") {
      const pref = tipo === "gas" ? "gas" : "reg";
      const rowP = await one("SELECT * FROM precios_caja WHERE clave=?", [`${pref}:${gas}`]);
      if (!rowP) return err("Elegí el gas.");
      if (Number(rowP.precio || 0) <= 0) {
        return err(`Falta el precio de ${rowP.nombre}. Pedile al administrador que lo cargue.`);
      }
      cantidad = Math.round(Number(data.cantidad || 0) * 100) / 100;
      if (!(cantidad > 0)) return err("Indicá la cantidad.");
      precio = Number(rowP.precio);
      if (data.precio != null && data.precio !== "") {
        try {
          precio = parseMonto(data.precio);
        } catch {
          return err("El precio no es válido.");
        }
      }
      if (tipo === "gas") {
        const unidad = String(rowP.unidad || "m3").toLowerCase();
        const suf = ["kg", "kilo", "kilos"].includes(unidad) ? "kg" : "m³";
        descripcion = `${rowP.nombre} ${cantidad} ${suf}`;
      } else {
        descripcion = `${rowP.nombre} x ${cantidad}`;
      }
      total = Math.round(cantidad * precio * 100) / 100;
      if (data.total !== undefined && data.total !== null && data.total !== "") {
        try {
          total = parseMonto(data.total);
        } catch {
          return err("El total no es válido.");
        }
        if (total <= 0) return err("El total debe ser mayor a cero.");
        precio = cantidad ? Math.round((total / cantidad) * 100) / 100 : precio;
      }
    } else if (tipo === "general") {
      if (descripcion.length < 2) return err("Escribí qué se vendió.");
      try {
        total = parseMonto(data.total !== undefined && data.total !== null && data.total !== "" ? data.total : data.precio);
      } catch {
        return err("Indicá el precio.");
      }
      if (total <= 0) return err("Indicá el precio.");
      cantidad = 1;
      precio = total;
      gas = "";
    } else {
      if (descripcion.length < 2) return err("Elegí o escribí el motivo de la salida.");
      try {
        total = parseMonto(data.total !== undefined && data.total !== null && data.total !== "" ? data.total : data.precio);
      } catch {
        return err("Indicá el importe que sale.");
      }
      if (total <= 0) return err("Indicá el importe que sale.");
      cantidad = 1;
      precio = total;
      gas = "";
      facturar = false;
    }

    let estado = "no";
    let clienteFacturaTipo = "";
    let clienteRubro = "industrial";
    const nuevo = data.cliente_nuevo && typeof data.cliente_nuevo === "object"
      ? (data.cliente_nuevo as Record<string, unknown>)
      : null;
    const mostradorIn = tipo !== "salida" ? leerClienteMostrador(data.cliente_mostrador) : null;
    if (typeof mostradorIn === "string") return err(mostradorIn);
    const mostrador = mostradorIn;
    const clienteElegido = !mostrador && Boolean(nuevo || Number(data.cliente_id));
    if (mostrador) {
      if (["cuenta_corriente", "cuenta", "cc"].includes(normalizarMedio(data.medio_pago, tipo))) {
        return err("FC Mostrador es de contado: elegí otro medio de pago.");
      }
      cliente_nombre = mostrador.razon_social;
      cliente_cuit = mostrador.cuit;
      clienteFacturaTipo = mostrador.factura_tipo;
      clienteRubro = mostrador.rubro;
    } else if (nuevo) {
      const created = await crearClienteCaja(nuevo);
      if (created.error) return err(created.error);
      const cli = created.cliente;
      cliente_id = Number(cli!.id);
      cliente_nombre = String(cli!.nombre || "");
      cliente_cuit = String(cli!.cuit || "");
      clienteFacturaTipo = String(cli!.factura_tipo || "");
      clienteRubro = rubroCliente(cli!.rubro);
    } else if (data.cliente_id) {
      const cid = Number(data.cliente_id);
      if (Number.isFinite(cid)) {
        const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [cid]);
        if (!cli) return err("Elegí el cliente o cargá uno nuevo.");
        cliente_id = Number(cli.id);
        cliente_nombre = nombreFiscal(cli);
        cliente_cuit = String(cli.cuit || "");
        clienteFacturaTipo = String(cli.factura_tipo || "");
        clienteRubro = rubroCliente(cli.rubro);
      }
    }
    // Override de letra A/B/C confirmada en el popup de Caja
    if (!mostrador && data.factura_tipo != null && String(data.factura_tipo).trim()) {
      clienteFacturaTipo = String(data.factura_tipo).trim().toLowerCase();
    }

    const fiscal = mostrador ? "afip" : String(data.fiscal || "").trim().toLowerCase();
    let docPedido = mostrador ? "factura" : String(data.tipo_cbte || data.doc || data.cbte || "").trim().toLowerCase();
    const marcaFiscal = ["afip", "blanco", "blanca"].includes(fiscal);
    const esX = docPedido === "factura_x" || docPedido === "x";
    const pideFactura = !esX && (
      ["factura", "fc", "fc_cae"].includes(docPedido) || docPedido.startsWith("factura_")
    );
    if ((marcaFiscal || pideFactura) && tipo !== "salida" && !esX) {
      facturar = true;
      if (!pideFactura) docPedido = "factura";
    }
    const fiscalBlanco = facturar && tipo !== "salida" && !esX && (marcaFiscal || pideFactura);
    if (fiscalBlanco && !cliente_id && !mostrador) {
      const cf = await clienteConsumidorFinal();
      if (cf) {
        cliente_id = Number(cf.id);
        cliente_nombre = String(cf.nombre || "CONSUMIDOR FINAL");
        cliente_cuit = String(cf.cuit || "");
        if (!clienteFacturaTipo) clienteFacturaTipo = String(cf.factura_tipo || "b");
      } else {
        cliente_nombre = "CONSUMIDOR FINAL";
        if (!clienteFacturaTipo) clienteFacturaTipo = "b";
      }
    }
    const cbte = tipoCbteDeFicha(clienteFacturaTipo, fiscalBlanco, docPedido);
    const quiereAfip = fiscalBlanco && ["factura_a", "factura_b", "factura_c"].includes(cbte);
    let afipComp: {
      cae: string;
      cae_vto: string;
      numero: number;
      numero_txt: string;
      punto_venta: string;
      tipo_afip: string;
      tipo?: string;
      factura_tipo?: string;
      neto?: number;
      iva?: number;
      alicuota?: number;
    } | null = null;
    if (quiereAfip) {
      try {
        const pv = await puntoVentaDeRubro(clienteRubro);
        if (pv.error || !pv.pto) return err(pv.error || "Falta el punto de venta.");
        const { emitirAfip } = await import("./afip");
        afipComp = await emitirAfip({
          tipo: cbte,
          pto: pv.pto,
          cliente: { cuit: cliente_cuit, nombre: cliente_nombre, factura_tipo: clienteFacturaTipo },
          fecha: hoy(),
          total,
        });
        estado = "facturado";
        if (cliente_id) {
          await completarFichaClienteSiVacia(cliente_id, {
            factura_tipo: afipComp?.factura_tipo || clienteFacturaTipo || null,
            condicion_pago_id: data.condicion_pago_id != null ? Number(data.condicion_pago_id) || null : null,
          });
        }
      } catch (e) {
        return err(e instanceof Error ? e.message : "Error AFIP");
      }
    }

    let medio_pago = normalizarMedio(data.medio_pago, tipo);
    let chequeId: number | null = null;
    if (tipo === "salida" && (medio_pago === "cheque" || medio_pago === "echeq")) {
      chequeId = Number(data.cheque_id);
      if (!chequeId) return err("Elegí el cheque de la cartera.");
      const cheque = await one("SELECT * FROM cheques WHERE id=?", [chequeId]);
      if (!cheque || String(cheque.estado) !== "en_cartera") return err("Ese cheque no está en cartera.");
      total = Math.round(Number(cheque.monto || 0) * 100) / 100;
      if (total <= 0) return err("El cheque no tiene importe.");
      precio = total;
      medio_pago = String(cheque.tipo) === "echeq" ? "echeq" : "cheque";
    }
    const t = ahora();
    const hora = t.slice(11, 16);
    const ins = await run(
      `INSERT INTO ventas_caja (
        fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total,
        medio_pago, facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit,
        usuario_id, creado_en, actualizado_en
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        hoy(),
        hora,
        tipo,
        gas,
        descripcion,
        cantidad,
        precio,
        total,
        medio_pago,
        facturar ? 1 : 0,
        estado,
        cliente_id,
        cliente_nombre,
        cliente_cuit,
        u.id,
        t,
        t,
      ],
    );
    const vid = Number(ins.lastInsertRowid);
    const aGuardar = lineas.length
      ? lineas
      : tipo !== "salida"
        ? [{
            tipo,
            gas,
            descripcion,
            cantidad,
            precio,
            total,
            precio_clave: gas ? `${tipo === "regulador" ? "reg" : "gas"}:${gas}` : "",
          }]
        : [];
    for (const it of aGuardar) {
      await run(
        `INSERT INTO ventas_caja_items (
          venta_id, tipo, gas, descripcion, cantidad, precio_unitario, total, precio_clave
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [vid, it.tipo, it.gas || "", it.descripcion, it.cantidad, it.precio, it.total, it.precio_clave || ""],
      );
    }
    if (chequeId) {
      await run(
        `INSERT INTO cheque_endosos (cheque_id, fecha, endosatario, observaciones, usuario_id, creado_en)
         VALUES (?,?,?,?,?,?)`,
        [chequeId, hoy(), descripcion || "Salida de caja", `Salida de caja #${vid}`, u.id, t],
      );
      await run("UPDATE cheques SET estado='endosado', actualizado_en=? WHERE id=?", [t, chequeId]);
      try { await run("UPDATE ventas_caja SET cheque_id=? WHERE id=?", [chequeId, vid]); } catch { /* ok */ }
    }
    let comprobanteOut: Record<string, unknown> | null = null;
    if (tipo !== "salida") {
      if (!cliente_id && !mostrador) {
        const cf = await clienteConsumidorFinal();
        if (cf) {
          cliente_id = Number(cf.id);
          cliente_nombre = String(cf.nombre || "CONSUMIDOR FINAL");
          cliente_cuit = String(cf.cuit || "");
          await run(
            "UPDATE ventas_caja SET cliente_id=?, cliente_nombre=?, cliente_cuit=? WHERE id=?",
            [cliente_id, cliente_nombre, cliente_cuit || null, vid],
          );
        } else {
          cliente_nombre = cliente_nombre || "CONSUMIDOR FINAL";
        }
      }
      let condId: number | null =
        data.condicion_pago_id != null && String(data.condicion_pago_id) !== ""
          ? Number(data.condicion_pago_id) || null
          : null;
      if (!condId && cliente_id) {
        const cliRow = await one("SELECT condicion_pago_id FROM clientes WHERE id=?", [cliente_id]);
        condId = cliRow?.condicion_pago_id != null ? Number(cliRow.condicion_pago_id) || null : null;
      }
      const cond = condId ? await one("SELECT * FROM condiciones_pago WHERE id=?", [condId]) : null;
      // Deuda solo con un cliente real y el medio "Cuenta corriente"; efectivo/transf/etc. = cobrado.
      const medioCuenta = ["cuenta_corriente", "cuenta", "cc"].includes(String(medio_pago || "").toLowerCase());
      const esCuenta = clienteElegido && medioCuenta;
      let fechaVto = hoy();
      if (esCuenta) {
        const plazo = Number(cond?.plazo_dias || 0);
        const d = new Date(hoy() + "T12:00:00");
        d.setDate(d.getDate() + (plazo > 0 ? plazo : 30));
        const p = (n: number) => String(n).padStart(2, "0");
        fechaVto = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      }
      if (esCuenta) {
        medio_pago = "cuenta_corriente";
        try {
          await run("UPDATE ventas_caja SET medio_pago=? WHERE id=?", [medio_pago, vid]);
        } catch { /* ok */ }
      }
      await completarFichaClienteSiVacia(cliente_id, {
        condicion_pago_id: condId,
        factura_tipo: clienteFacturaTipo || (afipComp?.factura_tipo || null),
      });
      comprobanteOut = await insertarComprobanteVenta({
        tipo: afipComp?.tipo || cbte,
        vid,
        fecha: hoy(),
        clienteId: cliente_id,
        clienteNombre: cliente_nombre || "CONSUMIDOR FINAL",
        clienteCuit: cliente_cuit,
        total,
        saldo: esCuenta ? total : 0,
        estado: esCuenta ? "abierto" : "pagado",
        obs: descripcion,
        usuarioId: Number(u.id),
        condicionPagoId: condId,
        fechaVencimiento: fechaVto,
        items: aGuardar.map((it) => ({
          descripcion: it.descripcion,
          cantidad: it.cantidad,
          precio: it.precio,
          total: it.total,
          precio_clave: it.precio_clave,
        })),
        afip: afipComp,
      });
      if (mostrador && comprobanteOut) {
        await run(
          `UPDATE comprobantes SET mostrador_direccion=?, mostrador_localidad=?, mostrador_provincia=?,
             mostrador_telefono=?, mostrador_iva=?, mostrador_rubro=? WHERE id=?`,
          [mostrador.direccion, mostrador.localidad, mostrador.provincia, mostrador.telefono,
            mostrador.factura_tipo, mostrador.rubro, Number(comprobanteOut.id)],
        );
        comprobanteOut = await one("SELECT * FROM comprobantes WHERE id=?", [Number(comprobanteOut.id)]);
      }
      if (afipComp && comprobanteOut) {
        try {
          await run(
            "UPDATE ventas_caja SET afip_cae=?, afip_numero=?, estado_factura=? WHERE id=?",
            [afipComp.cae, afipComp.numero_txt, "facturado", vid],
          );
        } catch { /* columnas opcionales */ }
      } else if (comprobanteOut) {
        try {
          await run("UPDATE ventas_caja SET estado_factura=? WHERE id=?", ["no", vid]);
        } catch { /* ok */ }
      }
    }
    return json({ ok: true, venta: await filaVenta(vid), comprobante: comprobanteOut });
  }

  const putVenta = path.match(/^\/api\/caja\/ventas\/(\d+)$/);
  if (method === "PUT" && putVenta) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const vid = Number(putVenta[1]);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const row = await one("SELECT * FROM ventas_caja WHERE id=?", [vid]);
    if (!row) return err("Venta no encontrada.", 404);
    if (String(u.rol) === "cobrador") {
      if (String(row.fecha || "") !== hoy()) return err("Solo podés modificar ventas de hoy.");
      if (String(row.estado_factura || "") === "facturado") {
        return err("Esa venta ya está facturada; pedile al administrador.");
      }
    }
    const descripcion = String(data.descripcion ?? row.descripcion).trim();
    if (descripcion.length < 2) return err("La descripción es obligatoria.");
    let cantidad: number;
    let precio: number;
    try {
      cantidad = data.cantidad !== undefined && data.cantidad !== null && data.cantidad !== ""
        ? Number(data.cantidad)
        : Number(row.cantidad || 1);
      precio = data.precio_unitario !== undefined && data.precio_unitario !== null && data.precio_unitario !== ""
        ? parseMonto(data.precio_unitario)
        : Number(row.precio_unitario || 0);
    } catch {
      return err("Cantidad o precio inválido.");
    }
    if (cantidad < 0 || precio < 0) return err("Cantidad o precio inválido.");
    let total: number;
    if (data.total !== undefined && data.total !== null && data.total !== "") {
      try {
        total = parseMonto(data.total);
      } catch {
        return err("Total inválido.");
      }
      if (cantidad) precio = Math.round((total / cantidad) * 100) / 100;
    } else {
      total = Math.round(cantidad * precio * 100) / 100;
    }
    let facturar = "facturar" in data ? Boolean(data.facturar) : Boolean(row.facturar);
    if (String(row.tipo) === "salida") facturar = false;
    let estado = String(data.estado_factura ?? row.estado_factura ?? "no");
    if (!["no", "pendiente", "facturado", "anulado"].includes(estado)) return err("Estado de factura inválido.");
    if (estado === "facturado" && !String(row.afip_cae || "")) estado = "no";
    if (String(u.rol) === "cobrador" && estado === "facturado") {
      return err("No podés marcar como facturada desde Cobrar.");
    }
    if (!facturar && estado !== "anulado") estado = "no";
    let cliente_id = row.cliente_id != null ? Number(row.cliente_id) : null;
    let cliente_nombre = String(row.cliente_nombre || "");
    let cliente_cuit = String(row.cliente_cuit || "");
    if (facturar && data.cliente_id) {
      const cid = Number(data.cliente_id);
      const cli = await one("SELECT * FROM clientes WHERE id=?", [cid]);
      if (!cli) return err("Cliente no encontrado.");
      cliente_id = Number(cli.id);
      cliente_nombre = nombreFiscal(cli);
      cliente_cuit = String(cli.cuit || "");
    }
    if (facturar && !cliente_id && data.cliente_nuevo && typeof data.cliente_nuevo === "object") {
      const created = await crearClienteCaja(data.cliente_nuevo as Record<string, unknown>);
      if (created.error) return err(created.error);
      cliente_id = Number(created.cliente!.id);
      cliente_nombre = String(created.cliente!.nombre);
      cliente_cuit = String(created.cliente!.cuit || "");
    }
    if (facturar && !cliente_id) {
      const most = await one("SELECT mostrador_iva FROM comprobantes WHERE venta_caja_id=? AND IFNULL(mostrador_iva,'')!='' LIMIT 1", [vid]);
      if (!most) return err("Una venta para facturar necesita cliente.");
    }
    if (!facturar) estado = "no";
    let medio_pago = String(row.medio_pago || "efectivo");
    if ("medio_pago" in data) {
      const nuevo = normalizarMedio(data.medio_pago, String(row.tipo));
      const actual = String(row.medio_pago || "efectivo");
      if (String(row.tipo) === "salida") {
        if (actual === "cheque" || actual === "echeq") medio_pago = actual;
        else if (nuevo === "cheque" || nuevo === "echeq") return err("El cheque se elige al grabar la salida.");
        else medio_pago = nuevo;
      } else medio_pago = nuevo;
    }
    await run(
      `UPDATE ventas_caja
       SET descripcion=?, cantidad=?, precio_unitario=?, total=?, medio_pago=?, facturar=?,
           estado_factura=?, cliente_id=?, cliente_nombre=?, cliente_cuit=?, actualizado_en=?
       WHERE id=?`,
      [
        descripcion,
        Math.round(cantidad * 100) / 100,
        Math.round(precio * 100) / 100,
        total,
        medio_pago || "",
        facturar ? 1 : 0,
        estado,
        cliente_id,
        cliente_nombre,
        cliente_cuit,
        ahora(),
        vid,
      ],
    );
    return json({ ok: true, venta: await filaVenta(vid) });
  }

  if (method === "DELETE" && putVenta) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const vid = Number(putVenta[1]);
    const row = await one("SELECT * FROM ventas_caja WHERE id=?", [vid]);
    if (!row) return err("Venta no encontrada.", 404);
    if (String(u.rol) === "cobrador") {
      if (String(row.fecha || "") !== hoy()) return err("Solo podés borrar ventas de hoy.");
      if (String(row.estado_factura || "") === "facturado") {
        return err("No podés borrar una venta ya facturada.");
      }
    }
    await run("DELETE FROM ventas_caja WHERE id=?", [vid]);
    return json({ ok: true, id: vid });
  }

  const printVenta = path.match(/^\/api\/caja\/ventas\/(\d+)\/imprimir$/);
  if (method === "GET" && printVenta) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const vid = Number(printVenta[1]);
    const venta = await filaVenta(vid);
    if (!venta) return err("Movimiento no encontrado.", 404);
    let items = await all(
      "SELECT * FROM ventas_caja_items WHERE venta_id=? ORDER BY id",
      [vid],
    );
    if (!items.length) {
      const cant = Number(venta.cantidad || 1) || 1;
      let pu = Number(venta.precio_unitario || 0);
      const total = Number(venta.total || 0);
      if (pu <= 0 && cant) pu = Math.round((total / cant) * 100) / 100;
      items = [
        {
          descripcion: venta.descripcion || "Ítem",
          cantidad: cant,
          precio_unitario: pu,
          subtotal: total,
          total,
        },
      ];
    } else {
      items = items.map((it) => ({
        ...it,
        subtotal: it.subtotal != null ? it.subtotal : it.total,
      }));
    }
    const empresa = await cfgEmpresa();
    const doc = String(venta.tipo || "") === "salida" ? "orden_pago" : "factura";
    const comprobante = await one(
      "SELECT * FROM comprobantes WHERE venta_caja_id=? ORDER BY id DESC LIMIT 1",
      [vid],
    );
    if (venta.cliente_id) {
      const cli = await one("SELECT rubro FROM clientes WHERE id=?", [venta.cliente_id]);
      venta.cliente_rubro = cli?.rubro || comprobante?.mostrador_rubro || "";
    } else {
      venta.cliente_rubro = comprobante?.mostrador_rubro || "";
    }
    return json({
      ok: true,
      venta,
      items,
      empresa,
      comprobante: comprobante ? conLabel(comprobante) : null,
      doc,
    });
  }

  const aComp = path.match(/^\/api\/caja\/ventas\/(\d+)\/a-comprobante$/);
  if (method === "POST" && aComp) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const vid = Number(aComp[1]);
    const venta = await filaVenta(vid);
    if (!venta) return err("Venta no encontrada.", 404);
    if (String(venta.tipo) === "salida") return err("Una salida no es factura.");
    const ya = await one("SELECT * FROM comprobantes WHERE venta_caja_id=? ORDER BY id DESC LIMIT 1", [vid]);
    if (ya) return json({ ok: true, comprobante: conLabel(ya) });
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    let clienteId = venta.cliente_id != null ? Number(venta.cliente_id) : null;
    let clienteNombre = String(venta.cliente_nombre || "");
    let clienteCuit = String(venta.cliente_cuit || "");
    let facturaTipo = "";
    if (clienteId) {
      const cli = await one("SELECT * FROM clientes WHERE id=?", [clienteId]);
      if (cli) {
        facturaTipo = String(cli.factura_tipo || "");
        clienteNombre = String(nombreFiscal(cli) || clienteNombre);
        clienteCuit = String(cli.cuit || clienteCuit);
      }
    }
    if (!clienteId) {
      const cf = await clienteConsumidorFinal();
      if (cf) {
        clienteId = Number(cf.id);
        clienteNombre = String(cf.nombre || "CONSUMIDOR FINAL");
        clienteCuit = String(cf.cuit || "");
        facturaTipo = String(cf.factura_tipo || "x");
      } else {
        clienteNombre = clienteNombre || "CONSUMIDOR FINAL";
      }
    }
    const fiscalBlanco = ["afip", "blanco", "blanca"].includes(String(data.fiscal || "").toLowerCase());
    const tipoDoc = tipoCbteDeFicha(facturaTipo, fiscalBlanco, String(data.tipo || data.doc || "factura_x"));
    let items = await all("SELECT * FROM ventas_caja_items WHERE venta_id=? ORDER BY id", [vid]);
    if (!items.length) {
      items = [{
        descripcion: venta.descripcion,
        cantidad: Number(venta.cantidad || 1),
        precio_unitario: Number(venta.precio_unitario || venta.total || 0),
        total: Number(venta.total || 0),
        precio_clave: "",
      }];
    }
    const total = Number(venta.total || 0);
    const creado = await insertarComprobanteVenta({
      tipo: tipoDoc,
      vid,
      fecha: String(venta.fecha || hoy()),
      clienteId,
      clienteNombre: clienteNombre || "CONSUMIDOR FINAL",
      clienteCuit,
      total,
      saldo: 0,
      estado: "pagado",
      obs: String(venta.descripcion || ""),
      usuarioId: Number(u.id),
      items: items.map((it) => ({
        descripcion: String(it.descripcion || ""),
        cantidad: Number(it.cantidad || 1),
        precio: Number(it.precio_unitario || it.precio || 0),
        total: Number(it.total || it.subtotal || 0),
        precio_clave: String(it.precio_clave || ""),
      })),
      afip: null,
    });
    return json({ ok: true, comprobante: conLabel(creado) });
  }

  if (key === "GET /api/caja/alertas") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const rows = await all(
      `SELECT c.cliente_id, MAX(c.cliente_nombre) AS cliente_nombre,
              COALESCE(SUM(c.saldo),0) AS saldo, MIN(c.fecha) AS desde
       FROM comprobantes c
       WHERE c.saldo > 0.009 AND (c.tipo LIKE 'factura%' OR c.tipo='remito_interno')
       GROUP BY c.cliente_id
       ORDER BY saldo DESC LIMIT 20`,
    );
    const hoyIso = hoy();
    const alertas = rows.map((r) => {
      const desde = String(r.desde || hoyIso);
      const d0 = new Date(desde.slice(0, 10) + "T12:00:00");
      const d1 = new Date(hoyIso + "T12:00:00");
      const dias = Math.max(0, Math.round((d1.getTime() - d0.getTime()) / 86400000));
      return { ...r, dias };
    });
    return json({ ok: true, alertas });
  }

  if (key === "GET /api/caja/deudas") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const rows = await all(
      `SELECT c.cliente_id, MAX(c.cliente_nombre) AS cliente_nombre,
              COALESCE(SUM(c.saldo),0) AS saldo, MIN(c.fecha) AS desde,
              COUNT(*) AS n_comprobantes
       FROM comprobantes c
       WHERE c.saldo > 0.009 AND (c.tipo LIKE 'factura%' OR c.tipo='remito_interno')
       GROUP BY c.cliente_id
       ORDER BY saldo DESC`,
    );
    const hoyIso = hoy();
    const deudas = rows.map((r) => {
      const desde = String(r.desde || hoyIso);
      const d0 = new Date(desde.slice(0, 10) + "T12:00:00");
      const d1 = new Date(hoyIso + "T12:00:00");
      const dias = Math.max(0, Math.round((d1.getTime() - d0.getTime()) / 86400000));
      return { ...r, dias };
    });
    return json({
      ok: true,
      deudas,
      vencidos: deudas.filter((d) => Number(d.dias) > 30),
      proximos: deudas.filter((d) => Number(d.dias) > 0 && Number(d.dias) <= 7),
      total: deudas.reduce((s, d) => s + Number(d.saldo || 0), 0),
      n_clientes: deudas.length,
      n_vencidos: deudas.filter((d) => Number(d.dias) > 30).length,
      n_proximos: deudas.filter((d) => Number(d.dias) > 0 && Number(d.dias) <= 7).length,
    });
  }

  if (key === "GET /api/caja/comprobantes") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const desde = String(ctx.url.searchParams.get("desde") || "2020-01-01");
    const hasta = String(ctx.url.searchParams.get("hasta") || hoy());
    const rows = await all(
      "SELECT * FROM comprobantes WHERE fecha>=? AND fecha<=? ORDER BY id DESC LIMIT 300",
      [desde, hasta],
    );
    return json({ ok: true, comprobantes: rows.map((r) => conLabel(r)), desde, hasta });
  }

  if (key === "POST /api/caja/comprobantes") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const tiposOk = [
      "factura_a", "factura_b", "factura_c", "factura_x", "recibo", "remito_interno",
      "nota_credito_a", "nota_credito_b", "nota_credito_c",
      "nota_debito_a", "nota_debito_b", "nota_debito_c",
    ];
    const clienteId = Number(data.cliente_id);
    if (!clienteId) return err("Debe elegir un cliente.");
    const cli = await one("SELECT * FROM clientes WHERE id=? AND activo=1", [clienteId]);
    if (!cli) return err("Cliente inválido.");
    const fiscalHint = String(data.fiscal || "").trim().toLowerCase();
    const quiereAfipHint = ["afip", "blanco", "blanca"].includes(fiscalHint);
    const tipoPedido = String(data.tipo || "").trim().toLowerCase();
    let tipo = tipoPedido;
    if (tipoPedido === "recibo" || tipoPedido === "remito_interno") {
      tipo = tipoPedido;
    } else {
      tipo = tipoCbteDeFicha(String(cli.factura_tipo || ""), quiereAfipHint, tipoPedido);
    }
    if (!tiposOk.includes(tipo)) return err("Tipo de comprobante inválido.");
    const fecha = parseFecha(String(data.fecha || ""));
    const itemsIn = Array.isArray(data.items) ? data.items : [];
    if (!itemsIn.length && !listaCodigos(data.vacios).length && !listaCodigos(data.llenos).length) {
      return err("Agregá al menos una línea o un tubo.");
    }
    let modoPago = String(data.modo_pago || "cuenta").trim().toLowerCase();
    let medio = String(data.medio_pago || "efectivo").trim().toLowerCase() || "efectivo";
    const obs = String(data.observaciones || "").trim();
    let condId = data.condicion_pago_id != null ? Number(data.condicion_pago_id) : Number(cli.condicion_pago_id || 0) || null;
    if (!condId) condId = null;
    const cond = condId ? await one("SELECT * FROM condiciones_pago WHERE id=?", [condId]) : null;
    const modoPedido = String(data.modo_pago || "").trim().toLowerCase();
    // Contado explícito siempre gana. Si hay condición, manda genera_deuda.
    if (modoPedido === "contado") modoPago = "contado";
    else if (cond) modoPago = parseGeneraDeuda(cond.genera_deuda) ? "cuenta" : "contado";
    else if (modoPago !== "cuenta" && modoPago !== "contado") modoPago = "cuenta";
    if (tipo === "recibo") modoPago = "contado";
    if (modoPago === "cuenta") medio = "cuenta_corriente";
    else if (["cuenta_corriente", "cuenta", "cc"].includes(medio)) medio = "efectivo";

    const items: Array<Record<string, unknown>> = [];
    let subtotal = 0;
    for (const raw of itemsIn as Array<Record<string, unknown>>) {
      const desc = String(raw.descripcion || "").trim();
      const cant = Number(raw.cantidad || 1);
      const pu = Number(String(raw.precio_unitario ?? raw.precio ?? 0).toString().replace(",", "."));
      if (!desc) return err("Cada línea necesita descripción.");
      if (!(cant > 0) || !Number.isFinite(pu)) return err("Cantidad o precio inválido en una línea.");
      const sub = Math.round(cant * pu * 100) / 100;
      subtotal += sub;
      const rol = String(raw.rol || "").trim().toLowerCase();
      items.push({
        descripcion: desc,
        cantidad: cant,
        precio_unitario: pu,
        subtotal: sub,
        tubo_id: raw.tubo_id ? Number(raw.tubo_id) : null,
        articulo_id: raw.articulo_id ? Number(raw.articulo_id) : null,
        precio_caja_clave: raw.precio_caja_clave ? String(raw.precio_caja_clave) : null,
        rol,
        tubo_numero: String(raw.tubo_numero || "").trim(),
      });
    }
    const llenos = new Set(listaCodigos(data.llenos));
    const vacios = new Set(listaCodigos(data.vacios));
    for (const it of items) {
      const n = String(it.tubo_numero || "").trim();
      if (!n) continue;
      if (String(it.rol) === "vacio") vacios.add(n);
      else if (String(it.rol) === "lleno" || it.tubo_id) llenos.add(n);
    }
    subtotal = Math.round(subtotal * 100) / 100;
    const recargo = 0;
    const descuento = 0;
    let total = subtotal;
    if (total < 0) return err("El total no puede ser negativo.");
    if (total <= 0 && !llenos.size && !vacios.size) return err("El total debe ser mayor a 0.");

    const cfgRows = await all("SELECT clave, valor FROM config");
    const cfgMap: Record<string, string> = {};
    for (const r of cfgRows) cfgMap[String(r.clave)] = String(r.valor ?? "");
    let ivaAlic = parseFloat(String(cfgMap.iva_alicuota || "21").replace(",", "."));
    if (!Number.isFinite(ivaAlic) || ivaAlic < 0) ivaAlic = 21;
    const preciosConIva = String(cfgMap.precios_con_iva || "1") !== "0";
    const artIds = [...new Set(items.map((it) => Number(it.articulo_id || 0)).filter(Boolean))];
    const alicArt = new Map<number, number>();
    if (artIds.length) {
      try {
        const rowsA = await all(
          `SELECT id, iva_alicuota FROM articulos WHERE id IN (${artIds.map(() => "?").join(",")})`,
          artIds,
        );
        for (const r of rowsA) {
          if (r.iva_alicuota == null || String(r.iva_alicuota).trim() === "") continue;
          const a = Number(r.iva_alicuota);
          if (Number.isFinite(a) && a >= 0) alicArt.set(Number(r.id), a);
        }
      } catch { /* columna nueva */ }
    }
    for (const it of items) {
      it.iva_alicuota = alicArt.get(Number(it.articulo_id || 0)) ?? ivaAlic;
    }
    let neto = total;
    let iva = 0;
    let ivaUsed = ivaAlic;
    let ivaGrupos: Array<{ alicuota: number; neto: number; iva: number; total: number }> = [];
    if (String(cfgMap.afip_condicion || "").includes("mono")) {
      ivaUsed = 0;
    } else {
      const { desgloseIva } = await import("./afip");
      const lineas = items.map((it) => {
        const a = Number(it.iva_alicuota || 0);
        const sub = Number(it.subtotal || 0);
        return { alicuota: a, total: preciosConIva ? sub : Math.round(sub * (1 + a / 100) * 100) / 100 };
      });
      ivaGrupos = desgloseIva(lineas);
      if (ivaGrupos.length) {
        total = Math.round(ivaGrupos.reduce((s, g) => s + g.total, 0) * 100) / 100;
        neto = Math.round(ivaGrupos.reduce((s, g) => s + g.neto, 0) * 100) / 100;
        iva = Math.round(ivaGrupos.reduce((s, g) => s + g.iva, 0) * 100) / 100;
        if (ivaGrupos.length === 1) ivaUsed = ivaGrupos[0].alicuota;
      }
    }

    const fiscal = String(data.fiscal || "").trim().toLowerCase();
    const quiereAfip = ["afip", "blanco", "blanca"].includes(fiscal);
    let cae: string | null = null;
    let caeVto: string | null = null;
    let puntoVentaAfip: string | null = null;
    let tipoAfip: string | null = null;
    let numero = 0;
    let numeroTxt = "";

    if (quiereAfip && ["factura_a", "factura_b", "factura_c"].includes(tipo)) {
      try {
        const pv = await puntoVentaDeRubro(rubroCliente(cli.rubro));
        if (pv.error || !pv.pto) return err(pv.error || "Falta el punto de venta.");
        const { emitirAfip, AfipError } = await import("./afip");
        const af = await emitirAfip({
          tipo,
          pto: pv.pto,
          cliente: {
            cuit: String(cli.cuit || ""),
            nombre: nombreFiscal(cli),
            factura_tipo: String(cli.factura_tipo || ""),
          },
          fecha,
          total,
          ivaGrupos: ivaGrupos.length ? ivaGrupos : undefined,
        });
        numero = af.numero;
        numeroTxt = af.numero_txt;
        cae = af.cae;
        caeVto = af.cae_vto;
        puntoVentaAfip = af.punto_venta;
        tipoAfip = af.tipo_afip;
        if (af.tipo) tipo = af.tipo;
        await completarFichaClienteSiVacia(clienteId, {
          factura_tipo: af.factura_tipo || String(cli.factura_tipo || "") || null,
          condicion_pago_id: condId,
        });
        if (af.neto != null) neto = af.neto;
        if (af.iva != null) iva = af.iva;
        if (af.alicuota != null) ivaUsed = af.alicuota;
        ivaGrupos = af.iva_detalle || [];
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Error AFIP";
        return err(msg);
      }
    } else {
      const ser = await one("SELECT siguiente FROM comprobante_series WHERE tipo=?", [tipo]);
      numero = Number(ser?.siguiente || 1);
      await run("UPDATE comprobante_series SET siguiente=? WHERE tipo=?", [numero + 1, tipo]);
      numeroTxt = `0001-${String(numero).padStart(8, "0")}`;
    }

    const tipoFichaDesdeCbte =
      tipo === "factura_a" ? "ri"
        : tipo === "factura_c" ? "c"
          : tipo === "factura_b" ? "b"
            : tipo === "factura_x" ? "x"
              : "";
    await completarFichaClienteSiVacia(clienteId, {
      condicion_pago_id: condId,
      factura_tipo: tipoFichaDesdeCbte || String(cli.factura_tipo || "") || null,
    });

    const tnow = ahora();
    const saldo = modoPago === "contado" ? 0 : total;
    const estado = modoPago === "contado" ? "pagado" : "abierto";
    const plazo = cond ? Number(cond.plazo_dias || 0) : 0;
    let fechaVto = fecha;
    if (modoPago === "cuenta") {
      const d = new Date(fecha + "T12:00:00");
      d.setDate(d.getDate() + (plazo > 0 ? plazo : 30));
      const p = (n: number) => String(n).padStart(2, "0");
      fechaVto = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    }

    const ins = await run(
      `INSERT INTO comprobantes (
        tipo, numero, numero_txt, fecha, cliente_id, cliente_nombre, cliente_cuit,
        estado, total, saldo, observaciones, venta_caja_id,
        cae, cae_vto, punto_venta_afip, tipo_afip,
        usuario_id, creado_en, actualizado_en,
        fecha_vencimiento, condicion_pago_id, recargo, descuento, subtotal,
        neto, iva, iva_alicuota, iva_detalle
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        tipo, numero, numeroTxt, fecha, clienteId, nombreFiscal(cli), cli.cuit ? String(cli.cuit) : null,
        estado, total, saldo, obs, null,
        cae, caeVto, puntoVentaAfip, tipoAfip,
        u.id, tnow, tnow,
        fechaVto, condId, recargo, descuento, subtotal,
        neto, iva, ivaUsed, ivaGrupos.length ? JSON.stringify(ivaGrupos) : null,
      ],
    );
    const cid = Number((ins as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0);
    if (!cid) return err("No se pudo crear el comprobante.");
    for (const it of items) {
      await run(
        `INSERT INTO comprobante_items (
          comprobante_id, descripcion, cantidad, precio_unitario, subtotal,
          tubo_id, articulo_id, precio_caja_clave, iva_alicuota
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
        [
          cid, it.descripcion, it.cantidad, it.precio_unitario, it.subtotal,
          it.tubo_id, it.articulo_id, it.precio_caja_clave, it.iva_alicuota ?? null,
        ],
      );
    }

    const mov = await aplicarTubosFactura({
      clienteId,
      usuarioId: Number(u.id),
      fecha,
      numeroTxt,
      vacios: [...vacios],
      llenos: [...llenos],
    });

    let vid: number | null = null;
    try {
      const descVenta = items
        .filter((it) => Number(it.precio_unitario) > 0 || String(it.rol) !== "vacio")
        .map((it) => String(it.descripcion))
        .slice(0, 4)
        .join(" · ") || `Comprobante ${numeroTxt}`;
      const insV = await run(
        `INSERT INTO ventas_caja (
          fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total,
          medio_pago, facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit,
          usuario_id, creado_en, actualizado_en
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          fecha,
          tnow.slice(11, 16),
          "general",
          "",
          descVenta,
          1,
          total,
          total,
          medio,
          cae ? 1 : 0,
          cae ? "facturado" : "no",
          clienteId,
          nombreFiscal(cli),
          cli.cuit ? String(cli.cuit) : null,
          u.id,
          tnow,
          tnow,
        ],
      );
      vid = Number((insV as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0) || null;
      if (vid) {
        await run("UPDATE comprobantes SET venta_caja_id=? WHERE id=?", [vid, cid]);
        for (const it of items) {
          const clave = String(it.precio_caja_clave || "");
          const gas = clave.startsWith("gas:") ? clave.slice(4) : "";
          try {
            await run(
              `INSERT INTO ventas_caja_items (
                venta_id, tipo, gas, descripcion, cantidad, precio_unitario, total, precio_clave
              ) VALUES (?,?,?,?,?,?,?,?)`,
              [
                vid,
                gas ? "gas" : "general",
                gas,
                it.descripcion,
                it.cantidad,
                it.precio_unitario,
                it.subtotal,
                clave,
              ],
            );
          } catch { /* tabla opcional */ }
        }
      }
    } catch {
      /* la venta de caja no debe impedir el comprobante */
    }

    const comp = await one("SELECT * FROM comprobantes WHERE id=?", [cid]);
    return json({
      ok: true,
      comprobante: comp,
      tubos_despachados: mov.despachados,
      tubos_recibidos: mov.recibidos,
      avisos: mov.avisos,
    });
  }

  const compMatch = path.match(/^\/api\/caja\/comprobantes\/(\d+)$/);
  if (method === "GET" && compMatch) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(compMatch[1]);
    const comp = await one("SELECT * FROM comprobantes WHERE id=?", [cid]);
    if (!comp) return err("Comprobante no encontrado.", 404);
    const items = await all("SELECT * FROM comprobante_items WHERE comprobante_id=? ORDER BY id", [cid]);
    return json({ ok: true, comprobante: comp, items });
  }

  const printComp = path.match(/^\/api\/caja\/comprobantes\/(\d+)\/imprimir$/);
  if (method === "GET" && printComp) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(printComp[1]);
    const comp = await one("SELECT * FROM comprobantes WHERE id=?", [cid]);
    if (!comp) return err("Comprobante no encontrado.", 404);
    const items = await all(
      `SELECT i.*, IFNULL(p.codigo,'') AS codigo
       FROM comprobante_items i
       LEFT JOIN precios_caja p ON p.clave=i.precio_caja_clave
       WHERE i.comprobante_id=? ORDER BY i.id`,
      [cid],
    );
    const empresa = await cfgEmpresa();
    const cli = comp.cliente_id
      ? await one("SELECT * FROM clientes WHERE id=?", [comp.cliente_id])
      : null;
    const cond = comp.condicion_pago_id
      ? await one("SELECT * FROM condiciones_pago WHERE id=?", [comp.condicion_pago_id])
      : null;
    const usr = comp.usuario_id
      ? await one("SELECT nombre FROM usuarios WHERE id=?", [comp.usuario_id])
      : null;
    return json({
      ok: true,
      comprobante: {
        ...conLabel(comp),
        items,
        cliente_direccion: cli?.direccion || comp.mostrador_direccion || "",
        cliente_localidad: cli?.localidad || comp.mostrador_localidad || "",
        cliente_provincia: cli?.provincia || comp.mostrador_provincia || "",
        cliente_telefono: cli?.telefono || comp.mostrador_telefono || "",
        cliente_codigo: cli?.codigo || (comp.mostrador_iva ? "MOSTRADOR" : ""),
        cliente_factura_tipo: cli?.factura_tipo || comp.mostrador_iva || "",
        cliente_rubro: cli?.rubro || comp.mostrador_rubro || "",
        condicion: cond,
        usuario_nombre: usr?.nombre || "",
      },
      empresa,
    });
  }

  const ncMatch = path.match(/^\/api\/caja\/comprobantes\/(\d+)\/nota-credito$/);
  if (method === "POST" && ncMatch) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const origId = Number(ncMatch[1]);
    const orig = await one("SELECT * FROM comprobantes WHERE id=?", [origId]);
    if (!orig) return err("Comprobante no encontrado.", 404);
    const tOrig = String(orig.tipo || "");
    if (!["factura_a", "factura_b", "factura_c"].includes(tOrig)) {
      return err("Solo se puede hacer NC sobre factura A, B o C.");
    }
    const itemsOrig = await all("SELECT * FROM comprobante_items WHERE comprobante_id=? ORDER BY id", [origId]);
    const dataNc = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const pedidos = Array.isArray(dataNc.items) ? dataNc.items as Array<Record<string, unknown>> : [];
    let itemsNc = itemsOrig.map((it) => ({
      ...it,
      cantidad: Number(it.cantidad || 0),
      precio_unitario: Number(it.precio_unitario || 0),
      subtotal: Number(it.subtotal || 0),
    }));
    if (pedidos.length) {
      itemsNc = [];
      for (const p of pedidos) {
        const origIt = itemsOrig.find((x) => Number(x.id) === Number(p.id));
        if (!origIt) continue;
        let cant = Number(p.cantidad);
        if (!Number.isFinite(cant) || cant <= 0) cant = Number(origIt.cantidad || 0);
        const max = Number(origIt.cantidad || 0);
        if (cant > max) cant = max;
        const pu = Number(origIt.precio_unitario || 0);
        const sub = Math.round(cant * pu * 100) / 100;
        if (cant <= 0 || sub <= 0) continue;
        itemsNc.push({ ...origIt, cantidad: cant, precio_unitario: pu, subtotal: sub });
      }
    }
    if (!itemsNc.length) return err("Elegí al menos un artículo para la nota de crédito.");
    const { notaCreditoDeFactura, emitirAfip, tipoAfipDeComprobante } = await import("./afip");
    let tipoNc = notaCreditoDeFactura(tOrig);
    let facturaTipoCliente = tOrig === "factura_a" ? "ri" : tOrig === "factura_c" ? "c" : "b";
    if (orig.cliente_id) {
      const cliFt = await one("SELECT factura_tipo FROM clientes WHERE id=?", [orig.cliente_id]);
      if (cliFt?.factura_tipo) facturaTipoCliente = String(cliFt.factura_tipo);
    } else if (orig.mostrador_iva) {
      facturaTipoCliente = String(orig.mostrador_iva);
    }
    const total = Math.round(itemsNc.reduce((s, it) => s + Number(it.subtotal || 0), 0) * 100) / 100;
    if (total <= 0) return err("La factura no tiene importe para acreditar.");
    const yaNc = await one(
      `SELECT COALESCE(SUM(total),0) AS s FROM comprobantes
       WHERE asoc_id=? AND tipo LIKE 'nota_credito%'`,
      [origId],
    );
    const restante = Math.round((Math.abs(Number(orig.total || 0)) - Number(yaNc?.s || 0)) * 100) / 100;
    if (total - restante > 0.05) {
      return err(`Ya hay notas de crédito sobre esta factura. Queda ${restante.toFixed(2)} para acreditar.`);
    }
    const esTotal = Math.abs(total - Math.abs(Number(orig.total || 0))) < 0.05;
    const anularVenta = dataNc.anular_venta !== false;
    const cancelarDeuda = dataNc.cancelar_deuda !== false;
    const fiscal = String(orig.cae || "") ? "afip" : "interno";
    let cae: string | null = null;
    let caeVto: string | null = null;
    let puntoVentaAfip: string | null = String(orig.punto_venta_afip || "") || null;
    let tipoAfip: string | null = null;
    let numero = 0;
    let numeroTxt = "";
    const fecha = hoy();
    const alicOrig = Number(orig.iva_alicuota ?? 21);
    const ivaGruposNc = itemsNc.some((it) => it.iva_alicuota != null && String(it.iva_alicuota) !== "")
      ? itemsNc.map((it) => ({
        total: Number(it.subtotal || 0),
        alicuota: it.iva_alicuota != null && String(it.iva_alicuota) !== "" ? Number(it.iva_alicuota) : alicOrig,
      }))
      : undefined;
    let netoNc = Number(orig.neto ?? total);
    let ivaNc = Number(orig.iva ?? 0);
    let alicNc = alicOrig;
    let detalleNc: unknown[] = [];
    if (fiscal === "afip") {
      try {
        const ptoNc = parseInt(String(orig.punto_venta_afip || "").trim(), 10);
        const af = await emitirAfip({
          tipo: tipoNc,
          pto: Number.isFinite(ptoNc) && ptoNc > 0 ? ptoNc : undefined,
          cliente: {
            cuit: String(orig.cliente_cuit || ""),
            nombre: String(orig.cliente_nombre || ""),
            factura_tipo: facturaTipoCliente,
          },
          fecha,
          total,
          ivaGrupos: ivaGruposNc,
          asoc: {
            tipo_afip: orig.tipo_afip || tipoAfipDeComprobante(tOrig),
            punto_venta: orig.punto_venta_afip || "",
            numero: orig.numero,
            fecha: String(orig.fecha || ""),
          },
        });
        numero = af.numero;
        numeroTxt = af.numero_txt;
        cae = af.cae;
        caeVto = af.cae_vto;
        puntoVentaAfip = af.punto_venta;
        tipoAfip = af.tipo_afip;
        if (af.tipo) tipoNc = af.tipo;
        netoNc = af.neto;
        ivaNc = af.iva;
        alicNc = af.alicuota;
        detalleNc = af.iva_detalle || [];
      } catch (e) {
        return err(e instanceof Error ? e.message : "Error AFIP");
      }
    } else {
      const ser = await one("SELECT siguiente FROM comprobante_series WHERE tipo=?", [tipoNc]);
      numero = Number(ser?.siguiente || 1);
      await run("UPDATE comprobante_series SET siguiente=? WHERE tipo=?", [numero + 1, tipoNc]);
      numeroTxt = `0001-${String(numero).padStart(8, "0")}`;
    }
    const tnow = ahora();
    const ins = await run(
      `INSERT INTO comprobantes (
        tipo, numero, numero_txt, fecha, cliente_id, cliente_nombre, cliente_cuit,
        estado, total, saldo, observaciones, venta_caja_id,
        cae, cae_vto, punto_venta_afip, tipo_afip,
        usuario_id, creado_en, actualizado_en,
        fecha_vencimiento, condicion_pago_id, recargo, descuento, subtotal,
        neto, iva, iva_alicuota, asoc_id, iva_detalle
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        tipoNc, numero, numeroTxt, fecha, orig.cliente_id, orig.cliente_nombre, orig.cliente_cuit,
        "pagado", total, 0, `NC de ${orig.numero_txt || origId}${esTotal ? "" : " (parcial)"}`, null,
        cae, caeVto, puntoVentaAfip, tipoAfip,
        u.id, tnow, tnow,
        fecha, orig.condicion_pago_id, 0, 0, total,
        netoNc, ivaNc, alicNc, origId, detalleNc.length ? JSON.stringify(detalleNc) : null,
      ],
    );
    const nid = Number((ins as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0);
    if (!nid) return err("No se pudo crear la nota de crédito.");
    if (orig.mostrador_iva) {
      await run(
        `UPDATE comprobantes SET mostrador_direccion=?, mostrador_localidad=?, mostrador_provincia=?,
           mostrador_telefono=?, mostrador_iva=?, mostrador_rubro=? WHERE id=?`,
        [String(orig.mostrador_direccion || ""), String(orig.mostrador_localidad || ""), String(orig.mostrador_provincia || ""),
          String(orig.mostrador_telefono || ""), String(orig.mostrador_iva), String(orig.mostrador_rubro || ""), nid],
      );
    }
    for (const it of itemsNc) {
      await run(
        `INSERT INTO comprobante_items (
          comprobante_id, descripcion, cantidad, precio_unitario, subtotal,
          tubo_id, articulo_id, precio_caja_clave
        ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          nid, it.descripcion, it.cantidad, it.precio_unitario, it.subtotal,
          it.tubo_id, it.articulo_id, it.precio_caja_clave,
        ],
      );
    }
    let saldoOrig = Math.max(0, Math.round((Number(orig.saldo || 0) - total) * 100) / 100);
    if (cancelarDeuda) saldoOrig = 0;
    const estadoOrig = esTotal && anularVenta
      ? "anulado"
      : (saldoOrig <= 0 ? "pagado" : String(orig.estado || "abierto"));
    await run(
      "UPDATE comprobantes SET saldo=?, estado=?, actualizado_en=? WHERE id=?",
      [saldoOrig, estadoOrig, tnow, origId],
    );
    if (orig.venta_caja_id && esTotal && anularVenta) {
      try {
        await run("UPDATE ventas_caja SET anulada=1, actualizado_en=? WHERE id=?", [tnow, orig.venta_caja_id]);
      } catch { /* ok */ }
    }
    const descNc = `NC ${numeroTxt} de ${orig.numero_txt || origId}${esTotal ? "" : " parcial"}`;
    let vidNc: number | null = null;
    const valsNc = [
      fecha, tnow.slice(11, 16), tipoNc, "",
      descNc, 1, total, total,
      "efectivo", cae ? 1 : 0, cae ? "facturado" : "no",
      orig.cliente_id, orig.cliente_nombre, orig.cliente_cuit,
      u.id, tnow, tnow,
    ];
    try {
      const insV = await run(
        `INSERT INTO ventas_caja (
          fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total,
          medio_pago, facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit,
          usuario_id, creado_en, actualizado_en, anulada
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [...valsNc, esTotal && anularVenta ? 1 : 0],
      );
      vidNc = Number((insV as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0) || null;
    } catch {
      try {
        const insV = await run(
          `INSERT INTO ventas_caja (
            fecha, hora, tipo, gas, descripcion, cantidad, precio_unitario, total,
            medio_pago, facturar, estado_factura, cliente_id, cliente_nombre, cliente_cuit,
            usuario_id, creado_en, actualizado_en
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          valsNc,
        );
        vidNc = Number((insV as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0) || null;
      } catch { /* sin fila de historial */ }
    }
    if (vidNc) {
      await run("UPDATE comprobantes SET venta_caja_id=? WHERE id=?", [vidNc, nid]);
      if (!(esTotal && anularVenta)) {
        for (const it of itemsNc) {
          const gas = String(it.precio_caja_clave || "").split(":")[1] || "";
          await run(
            `INSERT INTO ventas_caja_items (venta_id, tipo, gas, descripcion, cantidad, precio_unitario, total, precio_clave)
             VALUES (?,?,?,?,?,?,?,?)`,
            [
              vidNc, "nota_credito", gas, it.descripcion,
              -Math.abs(Number(it.cantidad || 0)),
              Number(it.precio_unitario || 0),
              -Math.abs(Number(it.subtotal || 0)),
              it.precio_caja_clave || "",
            ],
          );
        }
      }
    }
    const nc = await one("SELECT * FROM comprobantes WHERE id=?", [nid]);
    return json({ ok: true, comprobante: conLabel(nc), anulo_venta: Boolean(esTotal && anularVenta), cancelo_deuda: cancelarDeuda });
  }

  if (key === "GET /api/caja/condiciones") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const todos = ctx.url.searchParams.get("todos") === "1";
    const rows = await all(
      todos
        ? "SELECT * FROM condiciones_pago WHERE IFNULL(borrado,0)=0 ORDER BY id"
        : "SELECT * FROM condiciones_pago WHERE activo=1 AND IFNULL(borrado,0)=0 ORDER BY id",
    );
    return json({ ok: true, condiciones: rows });
  }

  if (key === "POST /api/caja/condiciones") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre || "").trim();
    if (!nombre) return err("Poné el nombre de la condición (sale en la factura).");
    const repetida = await one(
      "SELECT id FROM condiciones_pago WHERE LOWER(TRIM(nombre))=LOWER(?) AND IFNULL(borrado,0)=0",
      [nombre],
    );
    if (repetida) return err("Ya existe una condición con ese nombre.");
    const genera = parseGeneraDeuda(data.genera_deuda);
    const plazo = Math.max(0, Math.round(Number(data.plazo_dias) || 0));
    const recargo = Math.max(0, Number(String(data.recargo_pct ?? 0).replace(",", ".")) || 0);
    const descuento = Math.max(0, Number(String(data.descuento_pct ?? 0).replace(",", ".")) || 0);
    const ins = await run(
      `INSERT INTO condiciones_pago
        (nombre, genera_deuda, plazo_dias, recargo_pct, descuento_pct, activo, creado_en)
       VALUES (?,?,?,?,?,1,?)`,
      [nombre, genera ? 1 : 0, plazo, recargo, descuento, ahora()],
    );
    const id = Number((ins as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0);
    const row = id ? await one("SELECT * FROM condiciones_pago WHERE id=?", [id]) : null;
    return json({ ok: true, condicion: row });
  }

  const condPut = path.match(/^\/api\/caja\/condiciones\/(\d+)$/);
  if (method === "PUT" && condPut) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const id = Number(condPut[1]);
    const actual = await one("SELECT * FROM condiciones_pago WHERE id=?", [id]);
    if (!actual) return err("Condición no encontrada.", 404);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = String(data.nombre ?? actual.nombre ?? "").trim();
    if (!nombre) return err("Poné el nombre de la condición (sale en la factura).");
    const genera = data.genera_deuda != null
      ? parseGeneraDeuda(data.genera_deuda)
      : Number(actual.genera_deuda) === 1;
    const plazo = data.plazo_dias != null
      ? Math.max(0, Math.round(Number(data.plazo_dias) || 0))
      : Number(actual.plazo_dias || 0);
    const recargo = data.recargo_pct != null
      ? Math.max(0, Number(String(data.recargo_pct).replace(",", ".")) || 0)
      : Number(actual.recargo_pct || 0);
    const descuento = data.descuento_pct != null
      ? Math.max(0, Number(String(data.descuento_pct).replace(",", ".")) || 0)
      : Number(actual.descuento_pct || 0);
    const activo = data.activo != null
      ? (data.activo === true || data.activo === 1 || data.activo === "1" ? 1 : 0)
      : Number(actual.activo) ? 1 : 0;
    await run(
      `UPDATE condiciones_pago
       SET nombre=?, genera_deuda=?, plazo_dias=?, recargo_pct=?, descuento_pct=?, activo=?
       WHERE id=?`,
      [nombre, genera ? 1 : 0, plazo, recargo, descuento, activo, id],
    );
    const row = await one("SELECT * FROM condiciones_pago WHERE id=?", [id]);
    return json({ ok: true, condicion: row });
  }

  const delCond = path.match(/^\/api\/caja\/condiciones\/(\d+)$/);
  if (method === "DELETE" && delCond) {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    const id = Number(delCond[1]);
    const actual = await one("SELECT * FROM condiciones_pago WHERE id=?", [id]);
    if (!actual) return err("Condición no encontrada.", 404);
    const enClientes = await one(
      "SELECT COUNT(*) AS n FROM clientes WHERE condicion_pago_id=?",
      [id],
    );
    if (Number(enClientes?.n || 0) > 0) {
      await run("UPDATE clientes SET condicion_pago_id=NULL WHERE condicion_pago_id=?", [id]);
    }
    // Baja lógica: deja de aparecer al facturar, pero queda en facturas viejas y en el filtro de Ventas.
    await run("UPDATE condiciones_pago SET activo=0, borrado=1 WHERE id=?", [id]);
    return json({ ok: true, borrada: true });
  }

  if (key === "POST /api/afip/probar") {
    if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);
    try {
      const { probarAfip } = await import("./afip");
      return json(await probarAfip());
    } catch (e) {
      return err(e instanceof Error ? e.message : "Error AFIP");
    }
  }

  const ccMatch = path.match(/^\/api\/caja\/cuenta-corriente\/(\d+)$/);
  if (method === "GET" && ccMatch) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const cid = Number(ccMatch[1]);
    const cli = await one("SELECT * FROM clientes WHERE id=?", [cid]);
    if (!cli) return err("Cliente no encontrado.", 404);
    const comprobantes = (await all(
      "SELECT * FROM comprobantes WHERE cliente_id=? ORDER BY id DESC LIMIT 200",
      [cid],
    )).map((r) => conLabel(r));
    const abiertos = comprobantes.filter((c) => Number(c?.saldo || 0) > 0.009);
    const cobros = await all(
      "SELECT * FROM cobros WHERE cliente_id=? ORDER BY id DESC LIMIT 200",
      [cid],
    );
    const saldo = abiertos.reduce((s, c) => s + Number(c?.saldo || 0), 0);
    return json({
      ok: true,
      cliente: cli,
      saldo: Math.round(saldo * 100) / 100,
      abiertos,
      comprobantes,
      cobros,
    });
  }

  if (key === "POST /api/caja/cobros") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const data = (await ctx.request.json().catch(() => ({}))) as Record<string, unknown>;
    const clienteId = Number(data.cliente_id);
    if (!clienteId) return err("Elegí el cliente.");
    const cli = await one("SELECT * FROM clientes WHERE id=?", [clienteId]);
    if (!cli) return err("Cliente no encontrado.");
    const appsIn = Array.isArray(data.aplicaciones) ? data.aplicaciones as Array<Record<string, unknown>> : [];
    const apps: Array<{ comprobante_id: number; monto: number; row: Record<string, unknown> }> = [];
    let total = 0;
    for (const a of appsIn) {
      const idc = Number(a.comprobante_id);
      let monto = 0;
      try { monto = parseMonto(a.monto); } catch { return err("Importe de imputación inválido."); }
      if (!idc || monto <= 0) continue;
      const row = await one("SELECT * FROM comprobantes WHERE id=? AND cliente_id=?", [idc, clienteId]);
      if (!row) return err("Hay un comprobante que no es de este cliente.");
      const saldo = Math.round(Number(row.saldo || 0) * 100) / 100;
      if (monto - saldo > 0.009) return err(`El importe supera el saldo de ${row.numero_txt}.`);
      apps.push({ comprobante_id: idc, monto, row });
      total += monto;
    }
    total = Math.round(total * 100) / 100;
    if (total <= 0) return err("Marcá al menos una factura a cobrar.");
    const medio = normalizarMedio(data.medio_pago || "efectivo", "gas");
    const ser = await one("SELECT siguiente FROM comprobante_series WHERE tipo='recibo_interno'");
    const numero = Number(ser?.siguiente || 1);
    await run("UPDATE comprobante_series SET siguiente=? WHERE tipo='recibo_interno'", [numero + 1]);
    const numeroTxt = `0001-${String(numero).padStart(8, "0")}`;
    const tnow = ahora();
    const fecha = parseFecha(String(data.fecha || ""));
    const hora = tnow.slice(11, 16);
    const ins = await run(
      `INSERT INTO cobros (
        numero, numero_txt, fecha, hora, cliente_id, cliente_nombre, cliente_cuit,
        total, medio_pago, observaciones, usuario_id, creado_en
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        numero, numeroTxt, fecha, hora, clienteId, nombreFiscal(cli),
        cli.cuit ? String(cli.cuit) : null, total, medio,
        String(data.observaciones || "").trim(), u.id, tnow,
      ],
    );
    const cobroId = Number((ins as { lastInsertRowid?: number | bigint }).lastInsertRowid || 0);
    if (!cobroId) return err("No se pudo grabar el recibo.");
    for (const a of apps) {
      await run(
        "INSERT INTO cobro_aplicaciones (cobro_id, comprobante_id, monto) VALUES (?,?,?)",
        [cobroId, a.comprobante_id, a.monto],
      );
      const nuevo = Math.max(0, Math.round((Number(a.row.saldo || 0) - a.monto) * 100) / 100);
      await run(
        "UPDATE comprobantes SET saldo=?, estado=?, actualizado_en=? WHERE id=?",
        [nuevo, nuevo <= 0.009 ? "pagado" : String(a.row.estado || "abierto"), tnow, a.comprobante_id],
      );
    }
    return json({ ok: true, cobro_id: cobroId, numero: numeroTxt, total });
  }

  const printCobro = path.match(/^\/api\/caja\/cobros\/(\d+)\/imprimir$/);
  if (method === "GET" && printCobro) {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const id = Number(printCobro[1]);
    const cobro = await one("SELECT * FROM cobros WHERE id=?", [id]);
    if (!cobro) return err("Recibo no encontrado.", 404);
    const apps = await all(
      `SELECT a.monto, c.tipo, c.numero_txt, c.fecha, c.total AS factura_total, c.saldo
       FROM cobro_aplicaciones a
       JOIN comprobantes c ON c.id=a.comprobante_id
       WHERE a.cobro_id=? ORDER BY a.id`,
      [id],
    );
    const cli = cobro.cliente_id
      ? await one("SELECT * FROM clientes WHERE id=?", [cobro.cliente_id])
      : null;
    const usr = cobro.usuario_id
      ? await one("SELECT nombre FROM usuarios WHERE id=?", [cobro.usuario_id])
      : null;
    return json({
      ok: true,
      cobro: {
        ...cobro,
        cliente_direccion: cli?.direccion || "",
        cliente_localidad: cli?.localidad || "",
        cliente_provincia: cli?.provincia || "",
        cliente_telefono: cli?.telefono || "",
        cliente_codigo: cli?.codigo || "",
        cliente_factura_tipo: cli?.factura_tipo || "",
        cliente_rubro: cli?.rubro || "",
        usuario_nombre: usr?.nombre || "",
      },
      aplicaciones: apps.map((a) => ({
        ...a,
        tipo_label: LABELS_CBTE[String(a.tipo || "")] || String(a.tipo || ""),
      })),
      empresa: await cfgEmpresa(),
    });
  }

  if (key === "GET /api/caja/deudas/saldos" || key === "GET /api/caja/deudas/saldos.xls" || key === "GET /api/caja/deudas/saldos.pdf") {
    if (!puede(u, "admin", "cobrador")) return err("No tiene permiso para esta acción.", 403);
    const hasta = parseFecha(q.get("hasta") || hoy());
    const informe = await informeSaldosClientes(hasta);
    if (key.endsWith(".xls")) {
      const xml = excelSaldosClientes(informe);
      return new Response(xml, {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.ms-excel; charset=utf-8",
          "Content-Disposition": `attachment; filename="saldos-clientes-${hasta}.xls"`,
        },
      });
    }
    if (key.endsWith(".pdf")) {
      const pdf = pdfSaldosClientes(informe);
      return new Response(pdf, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="saldos-clientes-${hasta}.pdf"`,
        },
      });
    }
    return json({ ok: true, ...informe });
  }

  return err("Ruta no encontrada.", 404);
}

function r2(n: number) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function diasEntre(desde: string, hasta: string) {
  const a = new Date(String(desde).slice(0, 10) + "T12:00:00").getTime();
  const b = new Date(String(hasta).slice(0, 10) + "T12:00:00").getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

function tramoAntiguedad(dias: number) {
  if (dias <= 30) return "d0";
  if (dias <= 60) return "d30";
  if (dias <= 90) return "d60";
  return "d90";
}

async function informeSaldosClientes(hasta: string) {
  const docs = await all(
    `SELECT c.id, c.cliente_id, c.tipo, c.numero_txt, c.fecha, c.fecha_vencimiento, c.total, c.saldo,
            c.cliente_nombre, c.cliente_cuit,
            cl.codigo AS cliente_codigo, cl.nombre AS ficha_nombre, cl.razon_social, cl.cuit AS ficha_cuit
     FROM comprobantes c
     LEFT JOIN clientes cl ON cl.id=c.cliente_id
     WHERE c.fecha<=?
       AND (c.tipo LIKE 'factura%' OR c.tipo='remito_interno' OR c.tipo LIKE 'nota_debito%')
     ORDER BY c.fecha, c.id`,
    [hasta],
  );
  const cobradoHasta = await all(
    `SELECT a.comprobante_id, COALESCE(SUM(a.monto),0) AS monto
     FROM cobro_aplicaciones a
     JOIN cobros g ON g.id=a.cobro_id
     WHERE g.fecha<=?
     GROUP BY a.comprobante_id`,
    [hasta],
  );
  const cobradoTodo = await all(
    `SELECT comprobante_id, COALESCE(SUM(monto),0) AS monto
     FROM cobro_aplicaciones GROUP BY comprobante_id`,
  );
  const ncHasta = await all(
    `SELECT asoc_id, COALESCE(SUM(total),0) AS monto
     FROM comprobantes
     WHERE tipo LIKE 'nota_credito%' AND asoc_id IS NOT NULL AND fecha<=?
     GROUP BY asoc_id`,
    [hasta],
  );
  const ncTodo = await all(
    `SELECT asoc_id, COALESCE(SUM(total),0) AS monto
     FROM comprobantes
     WHERE tipo LIKE 'nota_credito%' AND asoc_id IS NOT NULL
     GROUP BY asoc_id`,
  );
  const mapa = (rows: Record<string, unknown>[], idKey: string) => {
    const m = new Map<number, number>();
    for (const r of rows) m.set(Number(r[idKey]), Number(r.monto || 0));
    return m;
  };
  const cobH = mapa(cobradoHasta, "comprobante_id");
  const cobT = mapa(cobradoTodo, "comprobante_id");
  const ncH = mapa(ncHasta, "asoc_id");
  const ncT = mapa(ncTodo, "asoc_id");

  const comprobantes: Array<Record<string, unknown>> = [];
  for (const d of docs) {
    const id = Number(d.id);
    const original = r2(Number(d.saldo || 0) + (cobT.get(id) || 0) + (ncT.get(id) || 0));
    if (original <= 0.009) continue;
    const cobrado = r2(cobH.get(id) || 0);
    const notas = r2(ncH.get(id) || 0);
    const saldo = r2(original - cobrado - notas);
    if (saldo <= 0.009) continue;
    const fecha = String(d.fecha || "").slice(0, 10);
    const vence = String(d.fecha_vencimiento || fecha).slice(0, 10);
    const dias = diasEntre(fecha, hasta);
    const diasVto = diasEntre(vence, hasta);
    comprobantes.push({
      id,
      cliente_id: d.cliente_id,
      codigo: String(d.cliente_codigo || ""),
      cliente: String(d.razon_social || d.ficha_nombre || d.cliente_nombre || ""),
      cuit: String(d.ficha_cuit || d.cliente_cuit || ""),
      tipo: String(d.tipo || ""),
      tipo_label: LABELS_CBTE[String(d.tipo || "")] || String(d.tipo || ""),
      numero: String(d.numero_txt || ""),
      fecha,
      vencimiento: vence,
      total: r2(Number(d.total || 0)),
      original,
      cobrado,
      notas_credito: notas,
      saldo,
      dias,
      vencido: vence < hasta,
      dias_vencido: vence < hasta ? diasVto : 0,
      tramo: tramoAntiguedad(dias),
    });
  }

  const porCliente = new Map<number, Record<string, unknown>>();
  for (const c of comprobantes) {
    const id = Number(c.cliente_id || 0);
    const prev = porCliente.get(id) || {
      cliente_id: id,
      codigo: c.codigo,
      cliente: c.cliente,
      cuit: c.cuit,
      n_comprobantes: 0,
      saldo: 0,
      desde: c.fecha,
      d0: 0,
      d30: 0,
      d60: 0,
      d90: 0,
      vencido: 0,
    };
    prev.n_comprobantes = Number(prev.n_comprobantes || 0) + 1;
    prev.saldo = r2(Number(prev.saldo || 0) + Number(c.saldo || 0));
    if (String(c.fecha) < String(prev.desde || c.fecha)) prev.desde = c.fecha;
    const tramo = String(c.tramo || "d0");
    prev[tramo] = r2(Number(prev[tramo] || 0) + Number(c.saldo || 0));
    if (c.vencido) prev.vencido = r2(Number(prev.vencido || 0) + Number(c.saldo || 0));
    porCliente.set(id, prev);
  }
  const clientes = [...porCliente.values()]
    .map((c) => ({ ...c, dias: diasEntre(String(c.desde || hasta), hasta) }))
    .sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0));

  const total = r2(clientes.reduce((s, c) => s + Number(c.saldo || 0), 0));
  const vencido = r2(clientes.reduce((s, c) => s + Number(c.vencido || 0), 0));
  return {
    hasta,
    total,
    vencido,
    n_clientes: clientes.length,
    n_comprobantes: comprobantes.length,
    clientes,
    comprobantes,
    antiguedad: {
      d0: r2(clientes.reduce((s, c) => s + Number(c.d0 || 0), 0)),
      d30: r2(clientes.reduce((s, c) => s + Number(c.d30 || 0), 0)),
      d60: r2(clientes.reduce((s, c) => s + Number(c.d60 || 0), 0)),
      d90: r2(clientes.reduce((s, c) => s + Number(c.d90 || 0), 0)),
    },
  };
}

function xmlEsc(v: unknown) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function excelSaldosClientes(inf: Awaited<ReturnType<typeof informeSaldosClientes>>) {
  const celda = (v: unknown) => {
    if (typeof v === "number" && Number.isFinite(v)) return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
    return `<Cell><Data ss:Type="String">${xmlEsc(v)}</Data></Cell>`;
  };
  const fila = (vals: unknown[]) => `<Row>${vals.map(celda).join("")}</Row>`;
  const hoja = (nombre: string, filas: unknown[][]) =>
    `<Worksheet ss:Name="${xmlEsc(nombre)}"><Table>${filas.map(fila).join("")}</Table></Worksheet>`;
  const fechaTxt = String(inf.hasta).split("-").reverse().join("/");
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 ${hoja("Saldos", [
   ["Saldos de clientes al " + fechaTxt],
   ["Total", inf.total, "Clientes", inf.n_clientes, "Comprobantes", inf.n_comprobantes, "Vencido", inf.vencido],
   [],
   ["Código", "Cliente", "CUIT", "Comprobantes", "Desde", "Días", "Saldo", "Vencido", "0 a 30", "31 a 60", "61 a 90", "Más de 90"],
   ...inf.clientes.map((c) => [c.codigo, c.cliente, c.cuit, c.n_comprobantes, c.desde, c.dias, c.saldo, c.vencido, c.d0, c.d30, c.d60, c.d90]),
 ])}
 ${hoja("Comprobantes", [
   ["Comprobantes pendientes al " + fechaTxt],
   ["Código", "Cliente", "CUIT", "Tipo", "Número", "Fecha", "Vencimiento", "Total", "Cobrado", "NC", "Saldo", "Días", "Vencido"],
   ...inf.comprobantes.map((c) => [c.codigo, c.cliente, c.cuit, c.tipo_label, c.numero, c.fecha, c.vencimiento, c.total, c.cobrado, c.notas_credito, c.saldo, c.dias, c.vencido ? "Sí" : "No"]),
 ])}
 ${hoja("Para el estudio", [
   ["Listado para el estudio contable al " + fechaTxt],
   ["Código", "Cliente", "CUIT", "Saldo", "Comprobantes pendientes"],
   ...inf.clientes.map((c) => [
     c.codigo,
     c.cliente,
     c.cuit,
     c.saldo,
     inf.comprobantes.filter((x) => Number(x.cliente_id) === Number(c.cliente_id)).map((x) => `${x.tipo_label} ${x.numero} ${x.fecha} $${x.saldo}`).join(" | "),
   ]),
 ])}
</Workbook>`;
}

function pdfTexto(v: unknown) {
  return String(v ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function pdfSaldosClientes(inf: Awaited<ReturnType<typeof informeSaldosClientes>>) {
  const fechaTxt = String(inf.hasta).split("-").reverse().join("/");
  const money = (n: unknown) => Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lineas: string[] = [];
  const add = (s: string) => lineas.push(s);
  add(`Gasonor SRL - Saldos de clientes al ${fechaTxt}`);
  add(`Total adeudado: $ ${money(inf.total)}    Clientes: ${inf.n_clientes}    Comprobantes: ${inf.n_comprobantes}    Vencido: $ ${money(inf.vencido)}`);
  add(`Antiguedad: 0-30 $ ${money(inf.antiguedad.d0)}   31-60 $ ${money(inf.antiguedad.d30)}   61-90 $ ${money(inf.antiguedad.d60)}   +90 $ ${money(inf.antiguedad.d90)}`);
  add("");
  add("SALDOS POR CLIENTE");
  add("Codigo  Cliente                          CUIT            Comp.  Desde       Dias      Saldo");
  for (const c of inf.clientes) {
    add(
      `${String(c.codigo || "").padEnd(7).slice(0, 7)} ${String(c.cliente || "").padEnd(32).slice(0, 32)} ${String(c.cuit || "").padEnd(15).slice(0, 15)} ${String(c.n_comprobantes).padStart(5)}  ${String(c.desde || "").split("-").reverse().join("/")}  ${String(c.dias).padStart(4)}  ${money(c.saldo).padStart(12)}`,
    );
  }
  add("");
  add("COMPROBANTES PENDIENTES");
  add("Cliente                          Comprobante              Fecha       Vence       Saldo");
  for (const c of inf.comprobantes) {
    add(
      `${String(c.cliente || "").padEnd(32).slice(0, 32)} ${`${c.tipo_label} ${c.numero}`.padEnd(24).slice(0, 24)} ${String(c.fecha || "").split("-").reverse().join("/")}  ${String(c.vencimiento || "").split("-").reverse().join("/")}  ${money(c.saldo).padStart(12)}${c.vencido ? "  vencido" : ""}`,
    );
  }
  if (!inf.clientes.length) add("No hay saldos pendientes a esa fecha.");

  const porPagina = 48;
  const paginas: string[][] = [];
  for (let i = 0; i < lineas.length; i += porPagina) paginas.push(lineas.slice(i, i + porPagina));
  if (!paginas.length) paginas.push(["Sin datos"]);

  const objs: string[] = [];
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = paginas.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${paginas.length} >>`);
  paginas.forEach((pag, i) => {
    const contentId = 4 + i * 2;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${3 + paginas.length * 2} 0 R >> >> >>`);
    const cmds = ["BT", "/F1 9 Tf", "40 800 Td", "12 TL"];
    pag.forEach((ln, idx) => {
      cmds.push(`${idx ? "T* " : ""}(${pdfTexto(ln)}) Tj`);
    });
    cmds.push("ET");
    const stream = cmds.join("\n");
    objs.push(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  });
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");

  let out = "%PDF-1.4\n";
  const offsets = [0];
  objs.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
