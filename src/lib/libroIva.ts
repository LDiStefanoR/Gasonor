/**
 * Listado de alícuotas que el estudio jurídico presenta (libro de IVA).
 * Mismo ancho fijo que COMP_LID_ALI_MES_*.TXT del programa anterior:
 * 3 tipo AFIP + 5 punto de venta + 21 número + 10 ceros + 11 CUIT
 * + 15 neto (centavos) + 4 código de alícuota + 15 IVA (centavos) = 84.
 * Los importes van sin coma, con dos decimales implícitos.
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
  const linea =
    digitos(row.tipo, 3) +
    digitos(row.punto, 5) +
    digitos(row.numero, 21) +
    "0000000000" +
    cuit +
    digitos(centavos(row.neto), 15) +
    String(row.alicuota || "0005").padStart(4, "0").slice(-4) +
    digitos(centavos(row.iva), 15);
  return linea;
}

export function nombreLibroIva(desde: string, hasta: string) {
  const mes = desde.slice(0, 7);
  if (mes === hasta.slice(0, 7) && /^\d{4}-\d{2}$/.test(mes)) {
    return `COMP_LID_ALI_MES_${Number(mes.slice(5, 7))}.TXT`;
  }
  const compacto = (f: string) => f.replace(/-/g, "");
  return `COMP_LID_ALI_${compacto(desde)}_${compacto(hasta)}.TXT`;
}

export async function armarLibroIva(desde: string, hasta: string) {
  const marcas = FISCALES.map(() => "?").join(",");
  const rows = await all(
    `SELECT tipo, numero, fecha, cliente_cuit, punto_venta_afip, tipo_afip,
            neto, iva, iva_alicuota, total, numero_txt
     FROM comprobantes
     WHERE fecha>=? AND fecha<=?
       AND IFNULL(TRIM(cae),'')!=''
       AND tipo IN (${marcas})
     ORDER BY fecha, CAST(IFNULL(punto_venta_afip,'0') AS INTEGER), numero, id`,
    [desde, hasta, ...FISCALES],
  );
  const lineas: string[] = [];
  for (const r of rows) {
    const tipoTxt = String(r.tipo || "").toLowerCase();
    const tipoN = Number(r.tipo_afip || 0) || TIPOS[tipoTxt] || 0;
    if (!tipoN) continue;
    let punto = Number(String(r.punto_venta_afip || "").replace(/\D/g, "") || 0);
    if (!punto) {
      const cabeza = String(r.numero_txt || "").split("-")[0] || "";
      punto = Number(cabeza.replace(/\D/g, "") || 0);
    }
    const numero = Number(r.numero || 0);
    if (!punto || !numero) continue;
    const alic = Number(r.iva_alicuota ?? 21);
    let neto = Number(r.neto);
    let iva = Number(r.iva);
    const total = Number(r.total || 0);
    if (!Number.isFinite(neto) || !Number.isFinite(iva)) {
      if (alic > 0 && tipoN !== 11 && tipoN !== 12 && tipoN !== 13) {
        neto = Math.round((total / (1 + alic / 100)) * 100) / 100;
        iva = Math.round((total - neto) * 100) / 100;
      } else {
        neto = total;
        iva = 0;
      }
    }
    lineas.push(
      lineaLibroIva({
        tipo: tipoN,
        punto,
        numero,
        cuit: String(r.cliente_cuit || ""),
        neto,
        alicuota: codigoAlicuota(alic, iva),
        iva,
      }),
    );
  }
  return lineas.join("\r\n");
}
