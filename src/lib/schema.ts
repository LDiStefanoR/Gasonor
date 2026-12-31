import { all, count, one, run } from "./db";
import { hashPassword } from "./auth";
import { permisosPorPerfil, serializarPermisos } from "./permisos";
import { ahora } from "./tiempo";

const DDL = `
CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT
);
CREATE TABLE IF NOT EXISTS articulos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT NOT NULL UNIQUE,
  descripcion TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL,
  es_tubo INTEGER NOT NULL DEFAULT 0,
  grupo TEXT,
  capacidad TEXT,
  propiedad_default TEXT,
  codigo_proveedor TEXT
);
CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE,
  nombre TEXT NOT NULL,
  direccion TEXT,
  telefono TEXT,
  localidad TEXT,
  provincia TEXT,
  cuit TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS proveedores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE,
  direccion TEXT,
  telefono TEXT,
  cuit TEXT,
  fantasia TEXT,
  condicion_iva TEXT,
  email TEXT,
  localidad TEXT,
  provincia TEXT,
  codigo_postal TEXT,
  ingresos_brutos TEXT,
  inicio_actividades TEXT,
  clase TEXT NOT NULL DEFAULT 'planta',
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT NOT NULL UNIQUE,
  clave TEXT NOT NULL,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tubos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  articulo_id INTEGER NOT NULL,
  lote TEXT,
  fecha_vto TEXT,
  estado TEXT NOT NULL,
  cliente_id INTEGER,
  notas TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  propiedad TEXT NOT NULL DEFAULT 'empresa',
  propietario_cliente_id INTEGER,
  codigo_proveedor TEXT,
  proveedor_id INTEGER
);
CREATE TABLE IF NOT EXISTS movimientos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tubo_id INTEGER NOT NULL,
  fecha TEXT NOT NULL,
  tipo TEXT NOT NULL,
  estado_desde TEXT,
  estado_hasta TEXT,
  cliente_id INTEGER,
  articulo_id INTEGER,
  numero TEXT,
  lote TEXT,
  fecha_vto TEXT,
  observaciones TEXT,
  creado_en TEXT NOT NULL,
  usuario_id INTEGER
);
CREATE TABLE IF NOT EXISTS documentos_planta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL,
  proveedor_id INTEGER NOT NULL,
  usuario_id INTEGER,
  remito TEXT,
  fecha TEXT NOT NULL,
  hora TEXT,
  observaciones TEXT,
  creado_en TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'cerrado'
);
CREATE TABLE IF NOT EXISTS documento_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id INTEGER NOT NULL,
  tubo_id INTEGER NOT NULL,
  codigo_leido TEXT,
  lote TEXT
);
CREATE TABLE IF NOT EXISTS repartos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL,
  usuario_id INTEGER,
  creado_por INTEGER,
  estado TEXT NOT NULL DEFAULT 'abierto',
  observaciones TEXT,
  creado_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reparto_paradas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reparto_id INTEGER NOT NULL,
  cliente_id INTEGER NOT NULL,
  orden INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS reparto_tareas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  parada_id INTEGER NOT NULL,
  tipo TEXT NOT NULL,
  detalle TEXT
);
CREATE INDEX IF NOT EXISTS idx_tubos_estado ON tubos(estado);
CREATE INDEX IF NOT EXISTS idx_tubos_numero ON tubos(numero);
CREATE INDEX IF NOT EXISTS idx_tubos_codprov ON tubos(codigo_proveedor);
CREATE INDEX IF NOT EXISTS idx_art_codprov ON articulos(codigo_proveedor);
CREATE INDEX IF NOT EXISTS idx_mov_fecha ON movimientos(fecha);
`;

const SCHEMA_VER = "24";
let ready = false;

export async function ensureSchema() {
  if (ready) return;
  try {
    const row = await one("SELECT valor FROM config WHERE clave=?", ["schema_ver"]);
    if (String(row?.valor || "") === SCHEMA_VER) {
      ready = true;
      return;
    }
  } catch {
    /* primera vez: aún no hay config */
  }
  for (const stmt of DDL.split(";").map((s) => s.trim()).filter(Boolean)) {
    await run(stmt);
  }
  await run(
    "INSERT INTO config (clave, valor) VALUES ('empresa', 'Gasonor SRL') ON CONFLICT(clave) DO UPDATE SET valor='Gasonor SRL'",
  );
  await run(
    "INSERT OR IGNORE INTO config (clave, valor) VALUES ('titulo_informe', 'Informe de expedición de cilindros')",
  );
  await run("INSERT OR IGNORE INTO config (clave, valor) VALUES ('codigo_informe', 'InfTubo5')");
  await run(
    `INSERT OR IGNORE INTO config (clave, valor) VALUES ('reparto_campos', '{"direccion":true,"telefono":true,"localidad":true,"tubos":true}')`,
  );
  for (const col of [
    "ALTER TABLE articulos ADD COLUMN retener INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE tubos ADD COLUMN retener INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE documento_items ADD COLUMN lote TEXT",
    "ALTER TABLE movimientos ADD COLUMN usuario_id INTEGER",
    "ALTER TABLE reparto_paradas ADD COLUMN completada INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE reparto_paradas ADD COLUMN completada_en TEXT",
    "ALTER TABLE reparto_paradas ADD COLUMN completada_por INTEGER",
    "ALTER TABLE reparto_paradas ADD COLUMN comentario TEXT",
    "ALTER TABLE reparto_paradas ADD COLUMN lugar TEXT",
    "ALTER TABLE reparto_paradas ADD COLUMN direccion TEXT",
    "ALTER TABLE reparto_paradas ADD COLUMN localidad TEXT",
    "ALTER TABLE reparto_paradas ADD COLUMN telefono TEXT",
    "ALTER TABLE proveedores ADD COLUMN cuit TEXT",
    "ALTER TABLE proveedores ADD COLUMN fantasia TEXT",
    "ALTER TABLE proveedores ADD COLUMN condicion_iva TEXT",
    "ALTER TABLE proveedores ADD COLUMN email TEXT",
    "ALTER TABLE proveedores ADD COLUMN localidad TEXT",
    "ALTER TABLE proveedores ADD COLUMN provincia TEXT",
    "ALTER TABLE proveedores ADD COLUMN codigo_postal TEXT",
    "ALTER TABLE proveedores ADD COLUMN ingresos_brutos TEXT",
    "ALTER TABLE proveedores ADD COLUMN inicio_actividades TEXT",
    "ALTER TABLE proveedores ADD COLUMN clase TEXT",
    "ALTER TABLE documentos_planta ADD COLUMN estado TEXT NOT NULL DEFAULT 'cerrado'",
    "ALTER TABLE documentos_planta ADD COLUMN cerrado_por INTEGER",
    "ALTER TABLE documentos_planta ADD COLUMN cerrado_en TEXT",
    "ALTER TABLE usuarios ADD COLUMN ultima_vez TEXT",
    "ALTER TABLE usuarios ADD COLUMN ultima_lat REAL",
    "ALTER TABLE usuarios ADD COLUMN ultima_lng REAL",
    "ALTER TABLE usuarios ADD COLUMN permisos TEXT",
    "ALTER TABLE compras ADD COLUMN condicion_pago TEXT",
    "ALTER TABLE compras ADD COLUMN fecha_vencimiento TEXT",
    "ALTER TABLE compras ADD COLUMN compra_origen_id INTEGER",
    "ALTER TABLE clientes ADD COLUMN seguimiento_activo INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE clientes ADD COLUMN factura_tipo TEXT",
    "ALTER TABLE clientes ADD COLUMN condicion_pago_id INTEGER",
    "ALTER TABLE clientes ADD COLUMN notas TEXT",
    "ALTER TABLE clientes ADD COLUMN direccion_facturacion TEXT",
    "ALTER TABLE clientes ADD COLUMN direccion_reparto TEXT",
    "ALTER TABLE clientes ADD COLUMN creado_por INTEGER",
    "ALTER TABLE clientes ADD COLUMN rubro TEXT DEFAULT 'industrial'",
    "ALTER TABLE articulos ADD COLUMN iva_alicuota REAL",
    "ALTER TABLE proveedores ADD COLUMN codigo TEXT",
    "ALTER TABLE articulos ADD COLUMN uso TEXT DEFAULT 'venta'",
    "ALTER TABLE articulos ADD COLUMN precio REAL",
    "ALTER TABLE clientes ADD COLUMN razon_social TEXT",
    "ALTER TABLE usuarios ADD COLUMN novedades_vistas TEXT",
    "ALTER TABLE clientes ADD COLUMN codigo_postal TEXT",
    "ALTER TABLE compras ADD COLUMN fecha_registro TEXT",
    "ALTER TABLE compras ADD COLUMN impuestos_internos REAL",
  ]) {
    try {
      await run(col);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/duplicate column|already exists|no such table/i.test(msg)) throw e;
    }
  }
  await run("UPDATE clientes SET rubro='industrial' WHERE rubro IS NULL OR TRIM(rubro)=''");
  await run("UPDATE proveedores SET clase='planta' WHERE clase IS NULL OR TRIM(clase)=''");
  try {
    await run(
      `UPDATE clientes SET direccion_facturacion = direccion
       WHERE IFNULL(TRIM(direccion_facturacion),'')='' AND IFNULL(TRIM(direccion),'')!=''`,
    );
  } catch {
    /* columnas nuevas */
  }
  await run(`CREATE TABLE IF NOT EXISTS cliente_notas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_id INTEGER NOT NULL,
    texto TEXT NOT NULL,
    creado_en TEXT,
    usuario_id INTEGER
  )`);
  await run("CREATE INDEX IF NOT EXISTS idx_cliente_notas ON cliente_notas(cliente_id, id)");
  await run(
    `INSERT INTO cliente_notas (cliente_id, texto, creado_en, usuario_id)
     SELECT c.id, TRIM(c.notas), NULL, NULL FROM clientes c
     WHERE TRIM(IFNULL(c.notas,''))!=''
       AND NOT EXISTS (SELECT 1 FROM cliente_notas n WHERE n.cliente_id=c.id)`,
  );
  await run(`CREATE TABLE IF NOT EXISTS reparto_tracking (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    precision_m REAL,
    registrado_en TEXT NOT NULL
  )`);
  await run("CREATE INDEX IF NOT EXISTS idx_track_user ON reparto_tracking(usuario_id, registrado_en)");
  await run(`CREATE TABLE IF NOT EXISTS padron_arca (
    cuit TEXT PRIMARY KEY,
    imp_iva TEXT,
    monotributo TEXT,
    denominacion TEXT,
    actualizado TEXT
  )`);
  await run(`CREATE TABLE IF NOT EXISTS compras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proveedor_id INTEGER,
    documento_planta_id INTEGER,
    tipo_comprobante TEXT,
    numero TEXT,
    fecha TEXT,
    importe REAL,
    observaciones TEXT,
    archivo_nombre TEXT,
    archivo_mime TEXT,
    archivo_b64 TEXT,
    creado_en TEXT NOT NULL,
    usuario_id INTEGER
  )`);
  for (const col of [
    "ALTER TABLE compras ADD COLUMN letra TEXT",
    "ALTER TABLE compras ADD COLUMN neto REAL",
    "ALTER TABLE compras ADD COLUMN iva REAL",
    "ALTER TABLE compras ADD COLUMN iva_detalle TEXT",
    "ALTER TABLE compras ADD COLUMN fecha_registro TEXT",
    "ALTER TABLE compras ADD COLUMN impuestos_internos REAL",
  ]) {
    try { await run(col); } catch { /* ok */ }
  }
  try {
    await run(
      `UPDATE compras SET fecha_registro = substr(creado_en, 1, 10)
       WHERE IFNULL(TRIM(fecha_registro),'')='' AND IFNULL(TRIM(creado_en),'')!=''`,
    );
  } catch {
    /* columnas nuevas */
  }
  await run(`CREATE TABLE IF NOT EXISTS compra_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    compra_id INTEGER NOT NULL,
    articulo_id INTEGER,
    codigo TEXT,
    descripcion TEXT NOT NULL,
    cantidad REAL NOT NULL DEFAULT 1,
    precio_unitario REAL NOT NULL DEFAULT 0,
    iva_alicuota REAL NOT NULL DEFAULT 21,
    neto REAL NOT NULL DEFAULT 0,
    iva REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0
  )`);
  await run("CREATE INDEX IF NOT EXISTS idx_compra_items ON compra_items(compra_id)");
  await run(`CREATE TABLE IF NOT EXISTS compra_tubos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    compra_id INTEGER NOT NULL,
    tubo_id INTEGER NOT NULL,
    tipo TEXT NOT NULL,
    numero TEXT
  )`);
  await run("CREATE INDEX IF NOT EXISTS idx_compra_tubos ON compra_tubos(compra_id)");
  await run(`CREATE TABLE IF NOT EXISTS pagos_proveedor (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proveedor_id INTEGER,
    fecha TEXT NOT NULL,
    importe REAL NOT NULL DEFAULT 0,
    medio TEXT NOT NULL,
    numero TEXT NOT NULL,
    cheque_id INTEGER,
    observaciones TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL
  )`);
  try { await run("ALTER TABLE pagos_proveedor ADD COLUMN tipo TEXT DEFAULT 'recibo'"); } catch { /* ok */ }
  try { await run("ALTER TABLE pagos_proveedor ADD COLUMN concepto TEXT"); } catch { /* ok */ }
  await run(`CREATE TABLE IF NOT EXISTS cheques (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL DEFAULT 'cheque',
    banco TEXT,
    numero TEXT NOT NULL,
    monto REAL NOT NULL DEFAULT 0,
    librador TEXT,
    fecha_emision TEXT,
    fecha_pago TEXT,
    estado TEXT NOT NULL DEFAULT 'en_cartera',
    cliente_id INTEGER,
    cobro_id INTEGER,
    observaciones TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS cheque_endosos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cheque_id INTEGER NOT NULL,
    fecha TEXT NOT NULL,
    endosatario TEXT NOT NULL,
    observaciones TEXT,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL
  )`);
  await run("UPDATE usuarios SET rol='despacho' WHERE rol IN ('despacho_total','despacho_general','despacho')");
  const nUsers = await count("SELECT COUNT(*) AS n FROM usuarios");
  if (!nUsers) {
    const t = ahora();
    await run(
      "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
      ["admin", hashPassword("gasonor"), "Administrador", "admin", serializarPermisos(permisosPorPerfil("admin")), t],
    );
    await run(
      "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
      ["despacho", hashPassword("despacho"), "Despacho", "despacho", serializarPermisos(permisosPorPerfil("despacho")), t],
    );
    await run(
      "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
      ["reparto", hashPassword("reparto"), "Reparto", "reparto", serializarPermisos(permisosPorPerfil("reparto")), t],
    );
    await run(
      "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
      ["cobrador", hashPassword("cobrador"), "Cobrador", "cobrador", serializarPermisos(permisosPorPerfil("cobrador")), t],
    );
  } else {
    const cob = await count("SELECT COUNT(*) AS n FROM usuarios WHERE lower(usuario)='cobrador'");
    if (!cob) {
      await run(
        "INSERT INTO usuarios (usuario, clave, nombre, rol, activo, permisos, creado_en) VALUES (?,?,?,?,1,?,?)",
        ["cobrador", hashPassword("cobrador"), "Cobrador", "cobrador", serializarPermisos(permisosPorPerfil("cobrador")), ahora()],
      );
    }
  }
  // Rellenar permisos JSON a usuarios viejos (según su perfil legacy).
  try {
    const sinPerm = await all(
      "SELECT id, rol FROM usuarios WHERE permisos IS NULL OR TRIM(IFNULL(permisos,''))=''",
    );
    for (const u of sinPerm) {
      await run("UPDATE usuarios SET permisos=? WHERE id=?", [
        serializarPermisos(permisosPorPerfil(String(u.rol || ""))),
        Number(u.id),
      ]);
    }
  } catch {
    /* columna permisos aún no disponible en algún entorno */
  }
  const nProv = await count("SELECT COUNT(*) AS n FROM proveedores");
  if (!nProv) {
    await run(
      "INSERT INTO proveedores (nombre, direccion, telefono, activo, creado_en) VALUES (?,?,?,1,?)",
      ["PLANTA PRINCIPAL", "", "", ahora()],
    );
  }
  await run(
    "INSERT INTO config (clave, valor) VALUES ('schema_ver', ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor",
    [SCHEMA_VER],
  );
  ready = true;
}
