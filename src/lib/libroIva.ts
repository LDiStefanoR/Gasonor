/**
 * Libro de IVA:
 * 1) COMP_LID_ALI (84) — layout legacy del estudio / programa anterior.
 * 2) LIBRO_IVA_DIGITAL_* — layouts oficiales ARCA (RG 4597).
 */
import { all } from "./db";

const TIPOS: Record<string, number> = {
  factura_a: 1,
  factura_b: 6,
  factura_c: 11,
  nota_debito_a: 2,
  nota_debito_b: 7,
  nota_debito_c: 12,
  nota_credito_a: 3,
  nota_credito_b: 8,
  nota_credito_c: 13,
};

const FISCALES = Object.keys(TIPOS);

function digitos(n: number, ancho: number) {
  const v = Math.abs(Math.round(Number(n) || 0));
  return String(v).padStart(ancho, "0").slice(-ancho);
}

function centavos(n: number) {
  return Math.round(Math.abs(Number(n) || 0) * 100);
}

function importe15(n: number) {
  return digitos(centavos(n), 15);
}

function alfa(s: string, ancho: number) {
  const t = String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^\w\s./-]/g, " ");
  return (t + " ".repeat(ancho)).slice(0, ancho);
}

function fechaAfip(f: string) {
  const d = String(f || "").replace(/\D/g, "");
  if (d.length >= 8) return d.slice(0, 8);
  return "00000000";
}

/** Código de alícuota AFIP: 0003 = 0%, 0004 = 10,5%, 0005 = 21%, 0006 = 27%. */
export function codigoAlicuota(pct: number, iva: number) {
  const p = Math.round((Number(pct) || 0) * 100) / 100;
  if (Math.abs(p - 27) < 0.05) return "0006";
  if (Math.abs(p - 10.5) < 0.05) return "0004";
  if (Math.abs(p - 5) < 0.05) return "0008";
  if (Math.abs(p - 2.5) < 0.05) return "0009";
  if (Math.abs(p) < 0.05 || (!(Math.abs(iva) > 0.004) && Math.abs(p - 21) > 0.05)) return "0003";
  return "0005";
}

export function lineaLibroIva(row: {
  tipo: number;
  punto: number;
  numero: number;
  cuit: string;
  neto: number;
  alicuota: string;
  iva: number;
}) {
  const cuit = String(row.cuit || "").replace(/\D/g, "").padStart(11, "0").slice(-11);
  return (
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 21) +
    "0000000000" +
    cuit +
    digitos(centavos(row.neto), 15) +
    String(row.alicuota || "0005").padStart(4, "0").slice(-4) +
    digitos(centavos(row.iva), 15)
  );
}

export function nombreLibroIva(desde: string, hasta: string) {
  const mes = desde.slice(0, 7);
  if (mes === hasta.slice(0, 7) && /^\d{4}-\d{2}$/.test(mes)) {
    return `COMP_LID_ALI_MES_${Number(mes.slice(5, 7))}.TXT`;
  }
  const compacto = (f: string) => f.replace(/-/g, "");
  return `COMP_LID_ALI_${compacto(desde)}_${compacto(hasta)}.TXT`;
}

function parsePuntoNumero(numeroTxt: string, puntoAfip: string | null | undefined, numero: number) {
  let punto = Number(String(puntoAfip || "").replace(/\D/g, "") || 0);
  let nro = Number(numero || 0);
  const txt = String(numeroTxt || "").trim();
  if (txt.includes("-")) {
    const parts = txt.split("-");
    if (!punto) punto = Number(String(parts[0] || "").replace(/\D/g, "") || 0);
    if (!nro) nro = Number(String(parts[parts.length - 1] || "").replace(/\D/g, "") || 0);
  } else if (!nro && txt) {
    nro = Number(txt.replace(/\D/g, "") || 0);
  }
  return { punto, nro };
}

function desagregarIva(total: number, alic: number, tipoN: number, netoIn?: unknown, ivaIn?: unknown) {
  const vacio = (v: unknown) => v == null || v === "" || (typeof v === "number" && Number.isNaN(v));
  let neto = Number(netoIn);
  let iva = Number(ivaIn);
  if (!vacio(netoIn) && !vacio(ivaIn) && Number.isFinite(neto) && Number.isFinite(iva)) return { neto, iva, alic };
  if (alic > 0 && tipoN !== 11 && tipoN !== 12 && tipoN !== 13 && tipoN !== 111) {
    neto = Math.round((Math.abs(total) / (1 + alic / 100)) * 100) / 100;
    iva = Math.round((Math.abs(total) - neto) * 100) / 100;
  } else {
    neto = Math.abs(total);
    iva = 0;
  }
  return { neto, iva, alic };
}

function docComprador(cuit: string) {
  const d = String(cuit || "").replace(/\D/g, "");
  if (d.length >= 11) return { codigo: "80", id: d.padStart(20, "0").slice(-20) };
  if (d.length >= 7) return { codigo: "96", id: d.padStart(20, "0").slice(-20) };
  return { codigo: "99", id: "0".repeat(20) };
}

function cantAlicuotas(tipoN: number) {
  // B/C y sus NC/ND: 0 según especificación AFIP cabecera.
  if ([6, 7, 8, 11, 12, 13].includes(tipoN)) return 0;
  return 1;
}

function detalleIva(raw: unknown): Array<{ alicuota: number; neto: number; iva: number }> {
  if (!raw) return [];
  try {
    const arr = JSON.parse(String(raw));
    if (!Array.isArray(arr)) return [];
    return arr
      .map((g) => ({ alicuota: Number(g.alicuota), neto: Number(g.neto), iva: Number(g.iva) }))
      .filter((g) => Number.isFinite(g.alicuota) && Number.isFinite(g.neto) && Number.isFinite(g.iva));
  } catch {
    return [];
  }
}

async function ventasFiscales(desde: string, hasta: string) {
  const marcas = FISCALES.map(() => "?").join(",");
  return all(
    `SELECT tipo, numero, fecha, cliente_cuit, cliente_nombre, punto_venta_afip, tipo_afip,
            neto, iva, iva_alicuota, iva_detalle, total, numero_txt, cae_vto
     FROM comprobantes
     WHERE fecha>=? AND fecha<=?
       AND IFNULL(TRIM(cae),'')!=''
       AND tipo IN (${marcas})
     ORDER BY fecha, CAST(IFNULL(punto_venta_afip,'0') AS INTEGER), numero, id`,
    [desde, hasta, ...FISCALES],
  );
}

export async function armarLibroIva(desde: string, hasta: string) {
  const rows = await ventasFiscales(desde, hasta);
  const lineas: string[] = [];
  for (const r of rows) {
    const tipoTxt = String(r.tipo || "").toLowerCase();
    const tipoN = Number(r.tipo_afip || 0) || TIPOS[tipoTxt] || 0;
    if (!tipoN) continue;
    const { punto, nro } = parsePuntoNumero(String(r.numero_txt || ""), r.punto_venta_afip as string, Number(r.numero || 0));
    if (!punto || !nro) continue;
    const alic = Number(r.iva_alicuota ?? 21);
    const { neto, iva } = desagregarIva(Number(r.total || 0), alic, tipoN, r.neto, r.iva);
    lineas.push(
      lineaLibroIva({
        tipo: tipoN,
        punto,
        numero: nro,
        cuit: String(r.cliente_cuit || ""),
        neto,
        alicuota: codigoAlicuota(alic, iva),
        iva,
      }),
    );
  }
  return lineas.join("\r\n");
}

/** Ventas cabecera oficial — 266 caracteres. */
export function lineaVentasCbteArca(row: {
  fecha: string;
  tipo: number;
  punto: number;
  numero: number;
  cuit: string;
  nombre: string;
  total: number;
  neto: number;
  iva: number;
  cantAlic: number;
  fechaVto?: string;
}) {
  const doc = docComprador(row.cuit);
  const noGravado = 0;
  const exento = row.cantAlic === 0 && Math.abs(row.iva) < 0.005 ? 0 : 0;
  return (
    fechaAfip(row.fecha) +
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 20) +
    digitos(row.numero, 20) +
    doc.codigo +
    doc.id +
    alfa(row.nombre || "CONSUMIDOR FINAL", 30) +
    importe15(row.total) +
    importe15(noGravado) +
    importe15(0) +
    importe15(exento) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    "PES" +
    "0001000000" +
    String(row.cantAlic).slice(0, 1) +
    " " +
    importe15(0) +
    fechaAfip(row.fechaVto || row.fecha)
  );
}

/** Ventas alícuotas oficial — 62 caracteres. */
export function lineaVentasAlicArca(row: {
  tipo: number;
  punto: number;
  numero: number;
  neto: number;
  alicuota: string;
  iva: number;
}) {
  return (
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 20) +
    importe15(row.neto) +
    String(row.alicuota || "0005").padStart(4, "0").slice(-4) +
    importe15(row.iva)
  );
}

/** Compras cabecera oficial — 325 caracteres. */
export function lineaComprasCbteArca(row: {
  fecha: string;
  tipo: number;
  punto: number;
  numero: number;
  cuit: string;
  nombre: string;
  total: number;
  neto: number;
  iva: number;
  cantAlic: number;
  impuestosInternos?: number;
}) {
  const cuit = String(row.cuit || "").replace(/\D/g, "").padStart(11, "0").slice(-11);
  const idVend = cuit.padStart(20, "0").slice(-20);
  return (
    fechaAfip(row.fecha) +
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 20) +
    " ".repeat(16) +
    "80" +
    idVend +
    alfa(row.nombre || "PROVEEDOR", 30) +
    importe15(row.total) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    importe15(0) +
    importe15(Math.abs(Number(row.impuestosInternos || 0))) +
    "PES" +
    "0001000000" +
    String(row.cantAlic).slice(0, 1) +
    " " +
    importe15(row.iva) +
    importe15(0) +
    "0".repeat(11) +
    " ".repeat(30) +
    importe15(0)
  );
}

/** Compras alícuotas oficial — 84 caracteres. */
export function lineaComprasAlicArca(row: {
  tipo: number;
  punto: number;
  numero: number;
  cuit: string;
  neto: number;
  alicuota: string;
  iva: number;
}) {
  const cuit = String(row.cuit || "").replace(/\D/g, "").padStart(11, "0").slice(-11);
  return (
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 20) +
    "80" +
    cuit.padStart(20, "0").slice(-20) +
    importe15(row.neto) +
    String(row.alicuota || "0005").padStart(4, "0").slice(-4) +
    importe15(row.iva)
  );
}

function tipoCompraAfip(tipoTxt: string, letraTxt = "") {
  const t = String(tipoTxt || "").toLowerCase();
  let l = String(letraTxt || "").toUpperCase();
  if (!l && (t === "factura_b" || t === "b")) l = "B";
  if (!l && (t === "factura_c" || t === "c")) l = "C";
  const por = (a: number, b: number, c: number) => (l === "B" ? b : l === "C" ? c : a);
  if (t === "nota_credito" || t.includes("credito")) return por(3, 8, 13);
  if (t === "nota_debito" || t.includes("debito")) return por(2, 7, 12);
  if (t === "orden_compra" || t === "remito" || t === "comprobante") return 0;
  if (t === "ticket" || t.includes("ticket") || t.includes("tique")) return por(81, 82, 111);
  return por(1, 6, 11);
}

export type ArchivoArca = { nombre: string; contenido: string };

export async function armarLibroIvaDigitalArca(desde: string, hasta: string): Promise<{
  archivos: ArchivoArca[];
  avisos: string[];
  resumen: { ventas: number; compras: number; ventasAlic: number; comprasAlic: number };
}> {
  const avisos: string[] = [];
  const ventasCbte: string[] = [];
  const ventasAlic: string[] = [];
  const comprasCbte: string[] = [];
  const comprasAlic: string[] = [];

  const ventas = await ventasFiscales(desde, hasta);
  for (const r of ventas) {
    const tipoTxt = String(r.tipo || "").toLowerCase();
    const tipoN = Number(r.tipo_afip || 0) || TIPOS[tipoTxt] || 0;
    if (!tipoN) continue;
    const { punto, nro } = parsePuntoNumero(String(r.numero_txt || ""), r.punto_venta_afip as string, Number(r.numero || 0));
    if (!punto || !nro) continue;
    const alic = Number(r.iva_alicuota ?? 21);
    const { neto, iva } = desagregarIva(Number(r.total || 0), alic, tipoN, r.neto, r.iva);
    const detalle = detalleIva(r.iva_detalle);
    const multi = detalle.length > 1;
    const cant = cantAlicuotas(tipoN) > 0 && multi ? detalle.length : cantAlicuotas(tipoN);
    ventasCbte.push(
      lineaVentasCbteArca({
        fecha: String(r.fecha || ""),
        tipo: tipoN,
        punto,
        numero: nro,
        cuit: String(r.cliente_cuit || ""),
        nombre: String(r.cliente_nombre || ""),
        total: Math.abs(Number(r.total || 0)),
        neto,
        iva,
        cantAlic: cant,
        fechaVto: String(r.cae_vto || r.fecha || ""),
      }),
    );
    if (cant > 0 && multi) {
      for (const g of detalle) {
        ventasAlic.push(
          lineaVentasAlicArca({
            tipo: tipoN,
            punto,
            numero: nro,
            neto: Math.abs(g.neto),
            alicuota: codigoAlicuota(g.alicuota, g.iva),
            iva: Math.abs(g.iva),
          }),
        );
      }
    } else if (cant > 0) {
      ventasAlic.push(
        lineaVentasAlicArca({
          tipo: tipoN,
          punto,
          numero: nro,
          neto,
          alicuota: codigoAlicuota(alic, iva),
          iva,
        }),
      );
    }
  }

  const compras = await all(
    `SELECT c.fecha, c.tipo_comprobante, c.numero, c.importe, c.letra, c.neto, c.iva, c.iva_detalle,
            c.impuestos_internos, p.nombre AS proveedor_nombre, p.cuit AS proveedor_cuit
     FROM compras c
     LEFT JOIN proveedores p ON p.id=c.proveedor_id
     WHERE c.fecha>=? AND c.fecha<=?
       AND IFNULL(c.tipo_comprobante,'') NOT IN ('orden_compra','remito')
       AND IFNULL(c.importe,0) != 0
     ORDER BY c.fecha, c.id`,
    [desde, hasta],
  );

  if (compras.length) {
    avisos.push(
      "Compras: las facturas cargadas con detalle usan su neto e IVA reales; las cargadas solo con importe estiman IVA 21% incluido. El número se toma como 0001-00001234.",
    );
  } else {
    avisos.push("No hay facturas de compra en el período (o solo órdenes/remitos).");
  }

  for (const r of compras) {
    const tipoN = tipoCompraAfip(String(r.tipo_comprobante || ""), String(r.letra || ""));
    if (!tipoN) continue;
    const { punto, nro } = parsePuntoNumero(String(r.numero || ""), null, 0);
    if (!punto || !nro) {
      avisos.push(`Compra sin punto/número parseable: «${r.numero}». Se omitió.`);
      continue;
    }
    const cuit = String(r.proveedor_cuit || "").replace(/\D/g, "");
    if (cuit.length < 11) {
      avisos.push(`Proveedor sin CUIT válido en compra ${r.numero}. Se omitió.`);
      continue;
    }
    const total = Math.abs(Number(r.importe || 0));
    const internos = Math.abs(Number(r.impuestos_internos || 0));
    const conDetalle = r.neto != null && r.iva != null;
    const detalle = conDetalle ? detalleIva(r.iva_detalle) : [];
    const alic = detalle.length === 1 ? detalle[0].alicuota : 21;
    const baseIva = Math.max(0, Math.round((total - internos) * 100) / 100);
    const { neto, iva } = conDetalle
      ? { neto: Math.abs(Number(r.neto)), iva: Math.abs(Number(r.iva)) }
      : desagregarIva(baseIva, alic, tipoN);
    const esC = [11, 12, 13, 111].includes(tipoN);
    const multi = !esC && detalle.length > 1;
    const cant = esC ? 0 : multi ? detalle.length : 1;
    comprasCbte.push(
      lineaComprasCbteArca({
        fecha: String(r.fecha || ""),
        tipo: tipoN,
        punto,
        numero: nro,
        cuit,
        nombre: String(r.proveedor_nombre || ""),
        total,
        neto,
        iva: esC ? 0 : iva,
        cantAlic: cant,
        impuestosInternos: Math.abs(Number(r.impuestos_internos || 0)),
      }),
    );
    const gruposAlic = esC
      ? []
      : multi
        ? detalle.map((g) => ({ neto: Math.abs(g.neto), alicuota: codigoAlicuota(g.alicuota, g.iva), iva: Math.abs(g.iva) }))
        : [{ neto, alicuota: codigoAlicuota(alic, iva), iva }];
    for (const g of gruposAlic) {
      comprasAlic.push(lineaComprasAlicArca({ tipo: tipoN, punto, numero: nro, cuit, ...g }));
    }
  }

  const archivos: ArchivoArca[] = [
    { nombre: "LIBRO_IVA_DIGITAL_VENTAS_CBTE.txt", contenido: ventasCbte.join("\r\n") },
    { nombre: "LIBRO_IVA_DIGITAL_VENTAS_ALICUOTAS.txt", contenido: ventasAlic.join("\r\n") },
    { nombre: "LIBRO_IVA_DIGITAL_COMPRAS_CBTE.txt", contenido: comprasCbte.join("\r\n") },
    { nombre: "LIBRO_IVA_DIGITAL_COMPRAS_ALICUOTAS.txt", contenido: comprasAlic.join("\r\n") },
  ];

  return {
    archivos,
    avisos,
    resumen: {
      ventas: ventasCbte.length,
      compras: comprasCbte.length,
      ventasAlic: ventasAlic.length,
      comprasAlic: comprasAlic.length,
    },
  };
}

function condicionFiscalCliente(facturaTipo: string, tipo: string) {
  const t = String(facturaTipo || "").trim().toLowerCase();
  if (t === "ri" || t === "a" || t.includes("inscripto")) return "Responsable Inscripto";
  if (t === "exento" || t.includes("exent")) return "IVA Exento";
  if (t === "c" || t.includes("mono")) return "Responsable Monotributo";
  if (tipo.endsWith("_a")) return "Responsable Inscripto";
  return "Consumidor Final";
}

/** Ventas con CAE para el informe en pantalla / PDF. Las NC van en negativo. */
export async function informeIvaVentas(desde: string, hasta: string) {
  const marcas = FISCALES.map(() => "?").join(",");
  const rows = await all(
    `SELECT c.id, c.tipo, c.numero, c.numero_txt, c.fecha, c.cliente_nombre, c.cliente_cuit,
            c.punto_venta_afip, c.tipo_afip, c.neto, c.iva, c.iva_alicuota, c.iva_detalle, c.total,
            c.estado, c.cae, c.saldo,
            COALESCE(cl.factura_tipo, c.mostrador_iva) AS cliente_factura_tipo, COALESCE(cl.rubro, c.mostrador_rubro) AS cliente_rubro,
            cp.genera_deuda AS cond_genera_deuda, cp.nombre AS cond_nombre,
            v.medio_pago AS venta_medio
     FROM comprobantes c
     LEFT JOIN clientes cl ON cl.id=c.cliente_id
     LEFT JOIN condiciones_pago cp ON cp.id=c.condicion_pago_id
     LEFT JOIN ventas_caja v ON v.id=c.venta_caja_id
     WHERE c.fecha>=? AND c.fecha<=?
       AND IFNULL(TRIM(c.cae),'')!=''
       AND c.tipo IN (${marcas})
     ORDER BY c.fecha, CAST(IFNULL(c.punto_venta_afip,'0') AS INTEGER), c.tipo, c.numero, c.id`,
    [desde, hasta, ...FISCALES],
  );
  return rows.map((r) => {
    const tipo = String(r.tipo || "").toLowerCase();
    const tipoN = Number(r.tipo_afip || 0) || TIPOS[tipo] || 0;
    const { punto, nro } = parsePuntoNumero(String(r.numero_txt || ""), r.punto_venta_afip as string, Number(r.numero || 0));
    const alic = Number(r.iva_alicuota ?? 21);
    const { neto, iva } = desagregarIva(Number(r.total || 0), alic, tipoN, r.neto, r.iva);
    const signo = tipo.startsWith("nota_credito") ? -1 : 1;
    const co = tipo.startsWith("nota_credito") ? "NC" : tipo.startsWith("nota_debito") ? "ND" : "FA";
    const letra = (tipo.match(/_([abc])$/)?.[1] || "").toUpperCase();
    const gd = String(r.cond_genera_deuda ?? "").trim().toLowerCase();
    const medio = String(r.venta_medio || "").toLowerCase();
    const aCuenta = medio
      ? medio === "cuenta_corriente"
      : ["1", "true", "si", "sí", "cuenta"].includes(gd) || Number(r.saldo || 0) > 0.009;
    const detalle = detalleIva(r.iva_detalle).map((g) => ({
      alicuota: g.alicuota,
      neto: Math.round(signo * Math.abs(g.neto) * 100) / 100,
      iva: Math.round(signo * Math.abs(g.iva) * 100) / 100,
    }));
    return {
      id: Number(r.id),
      fecha: String(r.fecha || ""),
      tipo,
      co,
      letra,
      punto,
      numero: nro,
      numero_txt: `${String(punto).padStart(4, "0")}-${String(nro).padStart(8, "0")}`,
      cliente: String(r.cliente_nombre || "CONSUMIDOR FINAL"),
      cuit: String(r.cliente_cuit || ""),
      condicion_fiscal: condicionFiscalCliente(String(r.cliente_factura_tipo || ""), tipo),
      condicion_venta: aCuenta ? "Cuenta corriente" : "Contado",
      rubro: String(r.cliente_rubro || "") === "medicinal" ? "medicinal" : "industrial",
      alicuota: alic,
      neto: Math.round(signo * Math.abs(neto) * 100) / 100,
      iva: Math.round(signo * Math.abs(iva) * 100) / 100,
      total: Math.round(signo * Math.abs(Number(r.total || 0)) * 100) / 100,
      iva_detalle: detalle.length
        ? detalle
        : [{ alicuota: [11, 12, 13].includes(tipoN) ? 0 : alic, neto: Math.round(signo * Math.abs(neto) * 100) / 100, iva: Math.round(signo * Math.abs(iva) * 100) / 100 }],
    };
  });
}
