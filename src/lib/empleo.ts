import type { APIContext } from "astro";
import { all, one, run } from "./db";
import { puede, type Usuario } from "./auth";

const ESTADOS = ["inicial", "visto", "seleccionado", "borrado"] as const;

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

async function body(ctx: APIContext) {
  try {
    return (await ctx.request.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const PAGINA_INICIAL = {
  titulo: "¿Querés trabajar con nosotros?",
  bienvenida:
    "En Gasonor buscamos gente de oficio para el reparto de gases en Rosario y la zona. Si manejás camión y podés comprometerte por una temporada, dejanos tus datos. Leemos cada postulación y te llamamos si el perfil coincide.",
  puesto: "Chofer de camión con experiencia",
  modalidad: "Por temporada",
  descripcion:
    "El puesto es de chofer para el reparto de tubos y gases, con salida desde el depósito de Rosario (Dr. Riva 1215). Se trabaja por temporada: hay que estar disponible para las recorridas, cumplir horarios y cuidar la carga y a los clientes.",
  requisitos: [
    "Carnet de conducir habilitante para camión, vigente",
    "Experiencia comprobable manejando camión",
    "Disposición para trabajar por temporada, incluso sábados y en el horario del reparto",
    "Conocer Rosario y alrededores, o disposición para aprender las recorridas",
    "Responsabilidad con la carga, los horarios y el trato con sanatorios, comercios e industrias",
    "Residencia en Rosario o en la zona, con forma de llegar al depósito",
  ].join("\n"),
  cierre: "Completá el formulario. Si el perfil coincide, te contactamos por teléfono. No hace falta mandar un currículum aparte.",
  activo: 1,
};

const PREGUNTAS_INICIALES: { texto: string; tipo: "si_no" | "texto" }[] = [
  { texto: "¿Tenés carnet de camión vigente?", tipo: "si_no" },
  { texto: "¿Tenés experiencia manejando camión?", tipo: "si_no" },
  { texto: "¿Podés trabajar por temporada, con disponibilidad en el horario de reparto?", tipo: "si_no" },
  { texto: "Contanos tu experiencia como chofer: qué vehículos manejaste y durante cuánto tiempo.", tipo: "texto" },
  { texto: "¿En qué barrio o localidad vivís y cómo llegás hasta el depósito?", tipo: "texto" },
];

let ready = false;

export async function ensureEmpleo() {
  if (ready) return;
  await run(`CREATE TABLE IF NOT EXISTS empleo_pagina (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    titulo TEXT NOT NULL,
    bienvenida TEXT NOT NULL,
    puesto TEXT NOT NULL,
    modalidad TEXT NOT NULL,
    descripcion TEXT NOT NULL,
    requisitos TEXT NOT NULL,
    cierre TEXT NOT NULL,
    activo INTEGER NOT NULL DEFAULT 1
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleo_preguntas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    orden INTEGER NOT NULL DEFAULT 0,
    texto TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'texto',
    activa INTEGER NOT NULL DEFAULT 1
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleo_postulaciones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    telefono TEXT NOT NULL,
    email TEXT,
    localidad TEXT,
    estado TEXT NOT NULL DEFAULT 'inicial',
    creado_en TEXT NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleo_respuestas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    postulacion_id INTEGER NOT NULL,
    pregunta_id INTEGER,
    pregunta_texto TEXT NOT NULL,
    tipo TEXT NOT NULL,
    valor TEXT NOT NULL
  )`);
  await run(`CREATE TABLE IF NOT EXISTS empleo_seguimiento (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    postulacion_id INTEGER NOT NULL,
    fecha TEXT NOT NULL,
    comentario TEXT NOT NULL,
    usuario_id INTEGER,
    creado_en TEXT NOT NULL
  )`);
  const pagina = await one("SELECT id FROM empleo_pagina WHERE id=1");
  if (!pagina) {
    await run(
      `INSERT INTO empleo_pagina (id, titulo, bienvenida, puesto, modalidad, descripcion, requisitos, cierre, activo)
       VALUES (1,?,?,?,?,?,?,?,1)`,
      [
        PAGINA_INICIAL.titulo,
        PAGINA_INICIAL.bienvenida,
        PAGINA_INICIAL.puesto,
        PAGINA_INICIAL.modalidad,
        PAGINA_INICIAL.descripcion,
        PAGINA_INICIAL.requisitos,
        PAGINA_INICIAL.cierre,
      ],
    );
  }
  const nPreg = await one("SELECT COUNT(*) AS n FROM empleo_preguntas");
  if (!Number(nPreg?.n || 0)) {
    let orden = 1;
    for (const p of PREGUNTAS_INICIALES) {
      await run(
        "INSERT INTO empleo_preguntas (orden, texto, tipo, activa) VALUES (?,?,?,1)",
        [orden, p.texto, p.tipo],
      );
      orden += 1;
    }
  }
  ready = true;
}

function paginaPublica(row: Record<string, unknown> | null) {
  const p = row || PAGINA_INICIAL;
  return {
    titulo: String(p.titulo || ""),
    bienvenida: String(p.bienvenida || ""),
    puesto: String(p.puesto || ""),
    modalidad: String(p.modalidad || ""),
    descripcion: String(p.descripcion || ""),
    requisitos: String(p.requisitos || ""),
    cierre: String(p.cierre || ""),
    activo: Number(p.activo ?? 1) ? 1 : 0,
  };
}

export async function handleEmpleo(ctx: APIContext, u: Usuario | null, method: string, path: string) {
  const publico =
    (method === "GET" && path === "/api/empleo") ||
    (method === "POST" && path === "/api/empleo/postular");
  if (!publico && !puede(u, "admin")) return err("No tiene permiso para esta acción.", 403);

  if (method === "GET" && path === "/api/empleo") {
    const pagina = paginaPublica(await one("SELECT * FROM empleo_pagina WHERE id=1"));
    const preguntas = pagina.activo
      ? await all(
          "SELECT id, orden, texto, tipo FROM empleo_preguntas WHERE activa=1 ORDER BY orden, id",
        )
      : [];
    return json({ ok: true, pagina, preguntas });
  }

  if (method === "POST" && path === "/api/empleo/postular") {
    const data = await body(ctx);
    if (String(data.empresa_web || "").trim()) return json({ ok: true });
    const pagina = paginaPublica(await one("SELECT * FROM empleo_pagina WHERE id=1"));
    if (!pagina.activo) return err("En este momento no hay búsquedas abiertas.");
    const nombre = String(data.nombre || "").trim();
    const telefono = String(data.telefono || "").trim();
    const email = String(data.email || "").trim();
    const localidad = String(data.localidad || "").trim();
    if (nombre.length < 3) return err("Escribí tu nombre y apellido.");
    if (telefono.replace(/\D/g, "").length < 8) return err("Escribí un teléfono de contacto.");
    const preguntas = await all(
      "SELECT id, texto, tipo FROM empleo_preguntas WHERE activa=1 ORDER BY orden, id",
    );
    const crudas = Array.isArray(data.respuestas) ? data.respuestas : [];
    const porId = new Map<number, string>();
    for (const item of crudas) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const id = Number(rec.pregunta_id);
      if (!Number.isFinite(id)) continue;
      porId.set(id, String(rec.valor || "").trim());
    }
    const respuestas: { id: number; texto: string; tipo: string; valor: string }[] = [];
    for (const p of preguntas) {
      const id = Number(p.id);
      const tipo = String(p.tipo) === "si_no" ? "si_no" : "texto";
      const valor = porId.get(id) || "";
      if (tipo === "si_no" && valor !== "si" && valor !== "no") {
        return err("Respondé sí o no en: " + String(p.texto));
      }
      if (tipo === "texto" && valor.length < 2) {
        return err("Completá la respuesta: " + String(p.texto));
      }
      respuestas.push({ id, texto: String(p.texto), tipo, valor: valor.slice(0, 4000) });
    }
    const ins = await run(
      "INSERT INTO empleo_postulaciones (nombre, telefono, email, localidad, estado, creado_en) VALUES (?,?,?,?, 'inicial', ?)",
      [nombre.slice(0, 160), telefono.slice(0, 40), email.slice(0, 160), localidad.slice(0, 120), ahora()],
    );
    const postulacionId = Number(ins.lastInsertRowid);
    for (const r of respuestas) {
      await run(
        "INSERT INTO empleo_respuestas (postulacion_id, pregunta_id, pregunta_texto, tipo, valor) VALUES (?,?,?,?,?)",
        [postulacionId, r.id, r.texto, r.tipo, r.valor],
      );
    }
    return json({ ok: true });
  }

  if (method === "GET" && path === "/api/empleo/admin") {
    const estado = String(ctx.url.searchParams.get("estado") || "").trim();
    const pagina = paginaPublica(await one("SELECT * FROM empleo_pagina WHERE id=1"));
    const preguntas = await all("SELECT * FROM empleo_preguntas ORDER BY orden, id");
    const conteos = await all("SELECT estado, COUNT(*) AS n FROM empleo_postulaciones GROUP BY estado");
    const filtro = ESTADOS.includes(estado as (typeof ESTADOS)[number]) ? estado : "";
    const candidatos = await all(
      `SELECT p.*,
              (SELECT MAX(fecha) FROM empleo_seguimiento s WHERE s.postulacion_id=p.id) AS ultimo_seguimiento,
              (SELECT COUNT(*) FROM empleo_seguimiento s WHERE s.postulacion_id=p.id) AS notas
       FROM empleo_postulaciones p
       WHERE (? = '' AND p.estado != 'borrado') OR p.estado = ?
       ORDER BY p.id DESC`,
      [filtro, filtro],
    );
    return json({ ok: true, pagina, preguntas, candidatos, conteos });
  }

  if (method === "PUT" && path === "/api/empleo/pagina") {
    const data = await body(ctx);
    const titulo = String(data.titulo || "").trim();
    const bienvenida = String(data.bienvenida || "").trim();
    const puesto = String(data.puesto || "").trim();
    const modalidad = String(data.modalidad || "").trim();
    const descripcion = String(data.descripcion || "").trim();
    const requisitos = String(data.requisitos || "").trim();
    const cierre = String(data.cierre || "").trim();
    if (!titulo || !puesto) return err("El título y el puesto no pueden quedar vacíos.");
    const activo = data.activo === false || data.activo === 0 || data.activo === "0" ? 0 : 1;
    await run(
      `UPDATE empleo_pagina
       SET titulo=?, bienvenida=?, puesto=?, modalidad=?, descripcion=?, requisitos=?, cierre=?, activo=?
       WHERE id=1`,
      [titulo, bienvenida, puesto, modalidad, descripcion, requisitos, cierre, activo],
    );
    return json({ ok: true, pagina: paginaPublica(await one("SELECT * FROM empleo_pagina WHERE id=1")) });
  }

  if (method === "POST" && path === "/api/empleo/preguntas") {
    const data = await body(ctx);
    const texto = String(data.texto || "").trim();
    const tipo = String(data.tipo || "") === "si_no" ? "si_no" : "texto";
    if (texto.length < 3) return err("Escribí la pregunta.");
    const max = await one("SELECT COALESCE(MAX(orden),0) AS n FROM empleo_preguntas");
    await run(
      "INSERT INTO empleo_preguntas (orden, texto, tipo, activa) VALUES (?,?,?,1)",
      [Number(max?.n || 0) + 1, texto.slice(0, 500), tipo],
    );
    return json({ ok: true });
  }

  const preg = path.match(/^\/api\/empleo\/preguntas\/(\d+)$/);
  if (preg && method === "PUT") {
    const data = await body(ctx);
    const id = Number(preg[1]);
    const row = await one("SELECT * FROM empleo_preguntas WHERE id=?", [id]);
    if (!row) return err("Pregunta no encontrada.", 404);
    const texto = String(data.texto ?? row.texto).trim();
    const tipo = String(data.tipo ?? row.tipo) === "si_no" ? "si_no" : "texto";
    const activa = data.activa === false || data.activa === 0 || data.activa === "0" ? 0 : 1;
    if (texto.length < 3) return err("Escribí la pregunta.");
    await run("UPDATE empleo_preguntas SET texto=?, tipo=?, activa=? WHERE id=?", [texto.slice(0, 500), tipo, activa, id]);
    return json({ ok: true });
  }
  if (preg && method === "DELETE") {
    await run("DELETE FROM empleo_preguntas WHERE id=?", [Number(preg[1])]);
    return json({ ok: true });
  }

  const ficha = path.match(/^\/api\/empleo\/candidatos\/(\d+)$/);
  if (ficha && method === "GET") {
    const id = Number(ficha[1]);
    const candidato = await one("SELECT * FROM empleo_postulaciones WHERE id=?", [id]);
    if (!candidato) return err("Candidato no encontrado.", 404);
    const respuestas = await all(
      "SELECT * FROM empleo_respuestas WHERE postulacion_id=? ORDER BY id",
      [id],
    );
    const seguimiento = await all(
      "SELECT * FROM empleo_seguimiento WHERE postulacion_id=? ORDER BY fecha DESC, id DESC",
      [id],
    );
    return json({ ok: true, candidato, respuestas, seguimiento });
  }
  if (ficha && method === "PUT") {
    const id = Number(ficha[1]);
    const row = await one("SELECT id FROM empleo_postulaciones WHERE id=?", [id]);
    if (!row) return err("Candidato no encontrado.", 404);
    const data = await body(ctx);
    const estado = String(data.estado || "").trim();
    if (!ESTADOS.includes(estado as (typeof ESTADOS)[number])) return err("Estado no válido.");
    await run("UPDATE empleo_postulaciones SET estado=? WHERE id=?", [estado, id]);
    return json({ ok: true });
  }

  const nota = path.match(/^\/api\/empleo\/candidatos\/(\d+)\/seguimiento$/);
  if (nota && method === "POST") {
    const id = Number(nota[1]);
    const row = await one("SELECT id FROM empleo_postulaciones WHERE id=?", [id]);
    if (!row) return err("Candidato no encontrado.", 404);
    const data = await body(ctx);
    const fecha = String(data.fecha || hoy()).slice(0, 10);
    const comentario = String(data.comentario || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return err("Elegí el día del seguimiento.");
    if (comentario.length < 2) return err("Escribí el comentario.");
    await run(
      "INSERT INTO empleo_seguimiento (postulacion_id, fecha, comentario, usuario_id, creado_en) VALUES (?,?,?,?,?)",
      [id, fecha, comentario.slice(0, 2000), u?.id ?? null, ahora()],
    );
    return json({ ok: true });
  }

  const borrarNota = path.match(/^\/api\/empleo\/seguimiento\/(\d+)$/);
  if (borrarNota && method === "DELETE") {
    await run("DELETE FROM empleo_seguimiento WHERE id=?", [Number(borrarNota[1])]);
    return json({ ok: true });
  }

  return null;
}
