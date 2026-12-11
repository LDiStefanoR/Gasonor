import type { APIContext } from "astro";
import { all, one, run } from "./db";
import { puede, type Usuario } from "./auth";

function ahora() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function hoy() {
  return ahora().slice(0, 10);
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

function texto(v: unknown) {
  return String(v ?? "").trim();
}

function num(v: unknown) {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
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

async function body(ctx: APIContext) {
  try {
    return (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function nombreCompleto(row: Record<string, unknown>) {
  return [texto(row.nombre), texto(row.apellido)].filter(Boolean).join(" ").trim() || "Sin nombre";
}

async function saldoEmpleado(id: number) {
  const row = await one(
    "SELECT COALESCE(SUM(debe),0) - COALESCE(SUM(haber),0) AS saldo FROM empleado_movimientos WHERE empleado_id=?",
    [id],
  );
  return Number(row?.saldo || 0);
}

async function movsConSubtotal(id: number) {
  const rows = await all(
    "SELECT * FROM empleado_movimientos WHERE empleado_id=? ORDER BY fecha, id",
    [id],
  );
  let acum = 0;
  return rows.map((m) => {
    acum += Number(m.debe || 0) - Number(m.haber || 0);
    return { ...m, subtotal: acum };
  });
}

let ready = false;

export async function ensureEmpleados() {
  if (ready) return;
  await run(`CREATE TABLE IF NOT EXISTS empleados (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    apellido TEXT,
    dni TEXT,
    cuil TEXT,
    telefono TEXT,
    puesto TEXT,
    fecha_ingreso TEXT,
    direccion TEXT,
    notas TEXT,
    activo INTEGER NOT NULL DEFAULT 1,
    creado_en TEXT NOT NULL,
    actualizado_en TEXT
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleado_movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id INTEGER NOT NULL,
    fecha TEXT NOT NULL,
    concepto TEXT NOT NULL,
    debe REAL NOT NULL DEFAULT 0,
    haber REAL NOT NULL DEFAULT 0,
    creado_en TEXT NOT NULL,
    usuario_id INTEGER
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleado_horarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    empleado_id INTEGER NOT NULL,
    fecha TEXT NOT NULL,
    hora_entrada TEXT,
    hora_salida TEXT,
    observaciones TEXT,
    creado_en TEXT NOT NULL,
    usuario_id INTEGER
  )`);
  await run("CREATE INDEX IF NOT EXISTS idx_emp_mov ON empleado_movimientos(empleado_id, fecha, id)");
  await run("CREATE INDEX IF NOT EXISTS idx_emp_hor ON empleado_horarios(empleado_id, fecha, id)");
  ready = true;
}

export async function handleEmpleados(
  ctx: APIContext,
  u: Usuario | null,
  method: string,
  path: string,
): Promise<Response | null> {
  if (!path.startsWith("/api/empleados")) return null;
  if (!u) return err("Debe iniciar sesión.", 401);
  if (!puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);

  const key = `${method} ${path}`;

  if (key === "GET /api/empleados") {
    const q = (ctx.url.searchParams.get("q") || "").trim();
    const where = ["activo=1"];
    const args: string[] = [];
    if (q) {
      const like = `%${q}%`;
      where.push("(nombre LIKE ? OR IFNULL(apellido,'') LIKE ? OR IFNULL(dni,'') LIKE ? OR IFNULL(puesto,'') LIKE ? OR IFNULL(telefono,'') LIKE ?)");
      args.push(like, like, like, like, like);
    }
    const rows = await all(
      `SELECT e.*,
        (SELECT COALESCE(SUM(m.debe),0) - COALESCE(SUM(m.haber),0) FROM empleado_movimientos m WHERE m.empleado_id=e.id) AS saldo
       FROM empleados e
       WHERE ${where.join(" AND ")}
       ORDER BY e.apellido, e.nombre`,
      args,
    );
    const empleados = rows.map((e) => ({
      ...e,
      nombre_completo: nombreCompleto(e),
      saldo: Number(e.saldo || 0),
    }));
    const tot = await one(
      `SELECT COALESCE(SUM(s),0) AS deuda FROM (
         SELECT COALESCE(SUM(debe),0) - COALESCE(SUM(haber),0) AS s
         FROM empleado_movimientos GROUP BY empleado_id
       )`,
    );
    return json({ ok: true, empleados, deuda_total: Number(tot?.deuda || 0) });
  }

  if (key === "POST /api/empleados") {
    const data = await body(ctx);
    const nombre = texto(data.nombre);
    if (!nombre) return err("El nombre es obligatorio.");
    const r = await run(
      `INSERT INTO empleados (nombre, apellido, dni, cuil, telefono, puesto, fecha_ingreso, direccion, notas, activo, creado_en)
       VALUES (?,?,?,?,?,?,?,?,?,1,?)`,
      [
        nombre,
        texto(data.apellido) || null,
        texto(data.dni) || null,
        texto(data.cuil) || null,
        texto(data.telefono) || null,
        texto(data.puesto) || null,
        data.fecha_ingreso ? parseFecha(String(data.fecha_ingreso)) : null,
        texto(data.direccion) || null,
        texto(data.notas) || null,
        ahora(),
      ],
    );
    const id = Number(r.lastInsertRowid);
    const empleado = await one("SELECT * FROM empleados WHERE id=?", [id]);
    return json({
      ok: true,
      empleado: { ...empleado, nombre_completo: nombreCompleto(empleado || {}), saldo: 0 },
    });
  }

  const mFicha = path.match(/^\/api\/empleados\/(\d+)$/);
  if (mFicha && method === "GET") {
    const id = Number(mFicha[1]);
    const empleado = await one("SELECT * FROM empleados WHERE id=?", [id]);
    if (!empleado) return err("Empleado no encontrado.", 404);
    const movimientos = await movsConSubtotal(id);
    const horarios = await all(
      "SELECT * FROM empleado_horarios WHERE empleado_id=? ORDER BY fecha DESC, id DESC",
      [id],
    );
    const saldo = await saldoEmpleado(id);
    return json({
      ok: true,
      empleado: { ...empleado, nombre_completo: nombreCompleto(empleado) },
      movimientos,
      horarios,
      saldo,
    });
  }

  if (mFicha && method === "PUT") {
    const id = Number(mFicha[1]);
    const row = await one("SELECT id FROM empleados WHERE id=?", [id]);
    if (!row) return err("Empleado no encontrado.", 404);
    const data = await body(ctx);
    const nombre = texto(data.nombre);
    if (!nombre) return err("El nombre es obligatorio.");
    await run(
      `UPDATE empleados SET nombre=?, apellido=?, dni=?, cuil=?, telefono=?, puesto=?, fecha_ingreso=?, direccion=?, notas=?, actualizado_en=? WHERE id=?`,
      [
        nombre,
        texto(data.apellido) || null,
        texto(data.dni) || null,
        texto(data.cuil) || null,
        texto(data.telefono) || null,
        texto(data.puesto) || null,
        data.fecha_ingreso ? parseFecha(String(data.fecha_ingreso)) : null,
        texto(data.direccion) || null,
        texto(data.notas) || null,
        ahora(),
        id,
      ],
    );
    return json({ ok: true });
  }

  const mMov = path.match(/^\/api\/empleados\/(\d+)\/movimientos$/);
  if (mMov && method === "POST") {
    const id = Number(mMov[1]);
    const emp = await one("SELECT id FROM empleados WHERE id=?", [id]);
    if (!emp) return err("Empleado no encontrado.", 404);
    const data = await body(ctx);
    const concepto = texto(data.concepto);
    if (!concepto) return err("El concepto es obligatorio.");
    const debe = Math.max(0, num(data.debe));
    const haber = Math.max(0, num(data.haber));
    if (!debe && !haber) return err("Cargá un importe en debe o haber.");
    await run(
      "INSERT INTO empleado_movimientos (empleado_id, fecha, concepto, debe, haber, creado_en, usuario_id) VALUES (?,?,?,?,?,?,?)",
      [id, parseFecha(String(data.fecha || "")), concepto, debe, haber, ahora(), u.id],
    );
    return json({ ok: true, saldo: await saldoEmpleado(id) });
  }

  const mDelMov = path.match(/^\/api\/empleados\/(\d+)\/movimientos\/(\d+)$/);
  if (mDelMov && method === "DELETE") {
    const eid = Number(mDelMov[1]);
    const mid = Number(mDelMov[2]);
    const row = await one("SELECT id FROM empleado_movimientos WHERE id=? AND empleado_id=?", [mid, eid]);
    if (!row) return err("Movimiento no encontrado.", 404);
    await run("DELETE FROM empleado_movimientos WHERE id=?", [mid]);
    return json({ ok: true, saldo: await saldoEmpleado(eid) });
  }

  const mHor = path.match(/^\/api\/empleados\/(\d+)\/horarios$/);
  if (mHor && method === "POST") {
    const id = Number(mHor[1]);
    const emp = await one("SELECT id FROM empleados WHERE id=?", [id]);
    if (!emp) return err("Empleado no encontrado.", 404);
    const data = await body(ctx);
    if (!texto(data.fecha)) return err("La fecha es obligatoria.");
    await run(
      "INSERT INTO empleado_horarios (empleado_id, fecha, hora_entrada, hora_salida, observaciones, creado_en, usuario_id) VALUES (?,?,?,?,?,?,?)",
      [
        id,
        parseFecha(String(data.fecha)),
        texto(data.hora_entrada) || null,
        texto(data.hora_salida) || null,
        texto(data.observaciones) || null,
        ahora(),
        u.id,
      ],
    );
    return json({ ok: true });
  }

  const mDelHor = path.match(/^\/api\/empleados\/(\d+)\/horarios\/(\d+)$/);
  if (mDelHor && method === "DELETE") {
    const eid = Number(mDelHor[1]);
    const hid = Number(mDelHor[2]);
    const row = await one("SELECT id FROM empleado_horarios WHERE id=? AND empleado_id=?", [hid, eid]);
    if (!row) return err("Horario no encontrado.", 404);
    await run("DELETE FROM empleado_horarios WHERE id=?", [hid]);
    return json({ ok: true });
  }

  return err("Ruta no encontrada.", 404);
}
