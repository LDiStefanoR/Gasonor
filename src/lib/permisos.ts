/** Catálogo de permisos por módulo / subfunción (guardados en usuarios.permisos JSON). */

export type PermisosMap = Record<string, boolean>;

export type PermisoDef = { id: string; label: string };

export type ModuloPermisos = {
  id: string;
  label: string;
  permisos: PermisoDef[];
};

export const MODULOS_PERMISOS: ModuloPermisos[] = [
  {
    id: "catalogo",
    label: "Catálogo",
    permisos: [
      { id: "catalogo.ver", label: "Ver" },
      { id: "catalogo.crear", label: "Crear" },
      { id: "catalogo.editar", label: "Editar" },
      { id: "catalogo.eliminar", label: "Eliminar" },
      { id: "catalogo.clientes", label: "Clientes" },
      { id: "catalogo.proveedores", label: "Proveedores" },
    ],
  },
  {
    id: "ciclo",
    label: "Ciclo",
    permisos: [
      { id: "ciclo.ver", label: "Ver" },
      { id: "ciclo.recibir_lleno", label: "Recibir lleno" },
      { id: "ciclo.enviar_cliente", label: "Enviar a cliente" },
      { id: "ciclo.recibir_vacio", label: "Recibir vacío" },
      { id: "ciclo.enviar_planta", label: "Enviar a planta" },
      { id: "ciclo.completar", label: "Completar documentos" },
      { id: "ciclo.escanear_planta", label: "Escanear planta" },
      { id: "ciclo.escanear_cliente", label: "Escanear cliente" },
    ],
  },
  {
    id: "logistica",
    label: "Logística",
    permisos: [
      { id: "logistica.ver", label: "Ver" },
      { id: "logistica.reparto", label: "Reparto" },
      { id: "logistica.ubicacion", label: "Ubicación" },
      { id: "logistica.prospeccion", label: "Prospección" },
      { id: "logistica.postulaciones", label: "Postulaciones" },
      { id: "logistica.calendario", label: "Calendario" },
    ],
  },
  {
    id: "ventas",
    label: "Ventas",
    permisos: [
      { id: "ventas.ver", label: "Ver" },
      { id: "ventas.facturar", label: "Facturar" },
      { id: "ventas.crear", label: "Crear" },
      { id: "ventas.editar", label: "Editar" },
      { id: "ventas.anular", label: "Anular" },
      { id: "ventas.cae", label: "CAE" },
      { id: "ventas.cuentas", label: "Cuentas corrientes" },
    ],
  },
  {
    id: "cajas",
    label: "Caja",
    permisos: [
      { id: "cajas.ver", label: "Ver" },
      { id: "cajas.cobrar", label: "Cobrar" },
      { id: "cajas.ordenes_servicio", label: "Órdenes de servicio" },
      { id: "cajas.cheques", label: "Cheques" },
      { id: "cajas.config", label: "Configuración" },
    ],
  },
  {
    id: "compras",
    label: "Compras",
    permisos: [
      { id: "compras.ver", label: "Ver" },
      { id: "compras.factura", label: "Factura proveedor" },
      { id: "compras.ordenes", label: "Órdenes de compra" },
      { id: "compras.notas", label: "NC / ND" },
      { id: "compras.pagos", label: "Órdenes de pago" },
      { id: "compras.cuentas", label: "Cuentas corrientes" },
      { id: "compras.estadisticas", label: "Estadística" },
    ],
  },
  {
    id: "administracion",
    label: "Administración",
    permisos: [
      { id: "administracion.ver", label: "Ver" },
      { id: "administracion.empleados", label: "Empleados" },
      { id: "administracion.usuarios", label: "Usuarios y permisos" },
      { id: "administracion.historial", label: "Historial" },
      { id: "administracion.empresa", label: "Empresa" },
      { id: "administracion.web", label: "Web (visitas y WhatsApp)" },
    ],
  },
  {
    id: "info",
    label: "Informes",
    permisos: [
      { id: "info.ver", label: "Ver" },
      { id: "info.expedicion", label: "Expedición de cilindros" },
      { id: "info.libro_iva", label: "Libro de IVA" },
    ],
  },
];

export const TODOS_LOS_PERMISOS: string[] = MODULOS_PERMISOS.flatMap((m) => m.permisos.map((p) => p.id));

/** Permisos por defecto según el perfil legacy (admin / despacho / reparto / cobrador). */
export function permisosPorPerfil(rol: string): PermisosMap {
  const r = String(rol || "").trim().toLowerCase();
  const set = (...ids: string[]): PermisosMap => {
    const out: PermisosMap = {};
    for (const id of TODOS_LOS_PERMISOS) out[id] = false;
    for (const id of ids) out[id] = true;
    return out;
  };
  if (r === "admin") {
    const out: PermisosMap = {};
    for (const id of TODOS_LOS_PERMISOS) out[id] = true;
    return out;
  }
  if (r === "despacho") {
    return set(
      "catalogo.ver",
      "ciclo.ver",
      "ciclo.escanear_planta",
      "ciclo.completar",
      "cajas.ver",
      "cajas.ordenes_servicio",
    );
  }
  if (r === "reparto") {
    return set(
      "ciclo.ver",
      "ciclo.escanear_cliente",
      "logistica.ver",
      "logistica.reparto",
      "logistica.ubicacion",
      "cajas.ver",
      "cajas.ordenes_servicio",
    );
  }
  if (r === "cobrador") {
    return set(
      "ventas.ver",
      "ventas.facturar",
      "ventas.crear",
      "ventas.editar",
      "ventas.anular",
      "ventas.cae",
      "ventas.cuentas",
      "cajas.ver",
      "cajas.cobrar",
      "cajas.ordenes_servicio",
      "cajas.cheques",
    );
  }
  return set();
}

export function parsePermisos(raw: unknown, rolFallback?: string): PermisosMap {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string" && raw.trim()) {
    try {
      obj = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      obj = null;
    }
  } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  if (!obj || !Object.keys(obj).length) {
    return permisosPorPerfil(rolFallback || "");
  }
  // Compat: antes reparto/prospección vivían bajo ciclo.*
  if (obj["ciclo.reparto"] && obj["logistica.reparto"] == null) obj["logistica.reparto"] = obj["ciclo.reparto"];
  if (obj["ciclo.reparto"] && obj["logistica.ubicacion"] == null) obj["logistica.ubicacion"] = obj["ciclo.reparto"];
  if (obj["ciclo.prospeccion"] && obj["logistica.prospeccion"] == null) obj["logistica.prospeccion"] = obj["ciclo.prospeccion"];
  if (obj["ciclo.prospeccion"] && obj["logistica.postulaciones"] == null) obj["logistica.postulaciones"] = obj["ciclo.prospeccion"];
  if (obj["ciclo.prospeccion"] && obj["logistica.calendario"] == null) obj["logistica.calendario"] = obj["ciclo.prospeccion"];
  if (
    (obj["logistica.reparto"] || obj["logistica.ubicacion"] || obj["logistica.prospeccion"] ||
      obj["logistica.postulaciones"] || obj["logistica.calendario"]) &&
    obj["logistica.ver"] == null
  ) {
    obj["logistica.ver"] = true;
  }
  const out: PermisosMap = {};
  for (const id of TODOS_LOS_PERMISOS) {
    out[id] = !!obj[id];
  }
  return out;
}

export function serializarPermisos(p: PermisosMap | Record<string, unknown> | null | undefined): string {
  const out: PermisosMap = {};
  for (const id of TODOS_LOS_PERMISOS) out[id] = !!(p && (p as PermisosMap)[id]);
  return JSON.stringify(out);
}

export function tienePermiso(permisos: PermisosMap | null | undefined, ...claves: string[]): boolean {
  if (!permisos) return false;
  return claves.some((c) => !!permisos[c]);
}

/**
 * Deriva el perfil legacy (columna usuarios.rol) a partir de los checkboxes.
 * Se guarda solo para APIs internas que todavía miran el rol; la UI ya no lo muestra.
 */
export function rolDesdePermisos(p: PermisosMap | null | undefined): string {
  const perms = p || {};
  const on = (id: string) => !!perms[id];
  const n = Object.values(perms).filter(Boolean).length;
  if (n >= TODOS_LOS_PERMISOS.length - 1) return "admin";
  if (on("administracion.usuarios") && (on("administracion.empresa") || on("catalogo.ver") || on("info.libro_iva"))) {
    return "admin";
  }
  if (on("administracion.usuarios") && on("administracion.empleados")) return "admin";
  const ventas = on("ventas.facturar") || on("ventas.ver") || on("cajas.cobrar");
  const logistica = on("logistica.reparto") || on("logistica.ubicacion");
  const despacho = on("ciclo.escanear_planta") || on("ciclo.completar");
  if (logistica && !ventas && !on("catalogo.ver") && !on("administracion.usuarios")) return "reparto";
  if (despacho && !ventas && !on("administracion.usuarios")) return "despacho";
  if (ventas) return "cobrador";
  if (logistica) return "reparto";
  if (despacho) return "despacho";
  return "cobrador";
}

/** Traduce un rol legacy pedido por la API a claves de permiso equivalentes. */
export function permisosQueCubrenRol(rol: string): string[] {
  const r = String(rol || "").toLowerCase();
  if (r === "admin") {
    return ["administracion.usuarios", "administracion.empresa"];
  }
  if (r === "despacho") {
    return ["ciclo.escanear_planta", "ciclo.completar", "ciclo.ver", "cajas.ordenes_servicio"];
  }
  if (r === "reparto") {
    return ["logistica.reparto", "logistica.ubicacion", "ciclo.escanear_cliente", "cajas.ordenes_servicio"];
  }
  if (r === "cobrador") {
    return ["cajas.cobrar", "ventas.facturar", "ventas.ver", "cajas.cheques", "cajas.ordenes_servicio"];
  }
  return [];
}
