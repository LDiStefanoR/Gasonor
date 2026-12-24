/**
 * Factura electrónica AFIP / ARCA (WSAA + WSFEv1) para Vercel/Turso.
 * Usa node-forge para firmar el CMS del ticket WSAA.
 * El SOAP va por https nativo (IPv4 + SECLEVEL=1): el fetch de Node en Vercel
 * falla contra AFIP con "fetch failed" / "dh key too small".
 */
import dns from "node:dns";
import https from "node:https";
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import forge from "node-forge";
import { all, one, run } from "./db";
import { ahora } from "./tiempo";

try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  /* Node viejo */
}

const URLS = {
  homo: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
    padron: "https://awshomo.afip.gov.ar/sr-padron/webservices/personaServiceA5",
  },
  prod: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
    padron: "https://aws.afip.gov.ar/sr-padron/webservices/personaServiceA5",
  },
} as const;

const CBTE: Record<string, number> = {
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

export function tipoAfipDeComprobante(tipo: string) {
  return CBTE[String(tipo || "").toLowerCase()] || 0;
}

export function notaCreditoDeFactura(tipo: string) {
  const t = String(tipo || "").toLowerCase();
  if (t === "factura_a" || t === "nota_debito_a") return "nota_credito_a";
  if (t === "factura_c" || t === "nota_debito_c") return "nota_credito_c";
  return "nota_credito_b";
}

type AfipCfg = {
  ambiente: "homo" | "prod";
  cuit: string;
  pto: number;
  cert: string;
  key: string;
  condicion: string;
};

type TokenCache = { token: string; sign: string; vence: number };
const TOKEN: Record<string, TokenCache> = {};

export class AfipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AfipError";
  }
}

function xmlEsc(texto: unknown) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function texts(xml: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(?:[\\w-]+:)?${name}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

function uno(xml: string, name: string) {
  return texts(xml, name)[0] || "";
}

async function cfgFromDb(): Promise<AfipCfg> {
  const rows = await all("SELECT clave, valor FROM config");
  const map: Record<string, string> = {};
  for (const r of rows) map[String(r.clave)] = String(r.valor ?? "");
  let ambiente = (map.afip_ambiente || "homo").trim().toLowerCase();
  if (ambiente !== "prod" && ambiente !== "homo") ambiente = "homo";
  const cuit = String(map.afip_cuit || map.cuit || "").replace(/\D/g, "");
  let pto = parseInt(String(map.afip_pto_vta || "1").trim() || "1", 10);
  if (!Number.isFinite(pto) || pto < 1) pto = 1;
  return {
    ambiente: ambiente as "homo" | "prod",
    cuit,
    pto,
    cert: (map.afip_cert || "").trim(),
    key: (map.afip_key || "").trim(),
    condicion: (map.afip_condicion || map.condicion_iva || "").trim().toLowerCase(),
  };
}

export async function resumenAfip() {
  const c = await cfgFromDb();
  const rows = await all("SELECT clave, valor FROM config");
  const map: Record<string, string> = {};
  for (const r of rows) map[String(r.clave)] = String(r.valor ?? "");
  return {
    afip_ambiente: c.ambiente,
    afip_cuit: c.cuit,
    afip_pto_vta: String(c.pto),
    afip_pto_nombre: String(map.afip_pto_nombre || ""),
    afip_pto_vta_medicinal: String(map.afip_pto_vta_medicinal || ""),
    afip_pto_nombre_medicinal: String(map.afip_pto_nombre_medicinal || ""),
    afip_condicion: c.condicion,
    afip_cert_ok: c.cert.includes("BEGIN CERTIFICATE") ? "1" : "",
    afip_key_ok: c.key.includes("PRIVATE KEY") ? "1" : "",
    iva_alicuota: map.iva_alicuota || "21",
    precios_con_iva: map.precios_con_iva || "1",
    afip_iva_id: map.afip_iva_id || "",
  };
}

function firmarCms(tra: string, certPem: string, keyPem: string): string {
  try {
    const cert = forge.pki.certificateFromPem(certPem);
    const key = forge.pki.privateKeyFromPem(keyPem);
    const p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(tra, "utf8");
    p7.addCertificate(cert);
    p7.addSigner({
      key,
      certificate: cert,
      digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [
        { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
        { type: forge.pki.oids.messageDigest },
        { type: forge.pki.oids.signingTime, value: new Date() },
      ],
    });
    // WSAA exige CMS attached (contenido dentro del PKCS7), como en afip.py.
    p7.sign({ detached: false });
    const asn1 = p7.toAsn1();
    const der = forge.asn1.toDer(asn1).getBytes();
    return forge.util.encode64(der);
  } catch (e) {
    throw new AfipError("El certificado o la clave privada de AFIP no se pueden usar.");
  }
}

const agenteArca = new https.Agent({
  keepAlive: false,
  minDHSize: 1024,
  ciphers: "DEFAULT:@SECLEVEL=1",
});

function httpsGet(url: string, ms = 12000): Promise<string> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (text: string) => {
      if (settled) return;
      settled = true;
      resolve(text);
    };
    let destino: URL;
    try {
      destino = new URL(url);
    } catch {
      finish("");
      return;
    }
    const req = https.request(
      {
        protocol: "https:",
        hostname: destino.hostname,
        port: 443,
        path: `${destino.pathname}${destino.search}`,
        method: "GET",
        family: 4,
        servername: destino.hostname,
        timeout: ms,
        agent: agenteArca,
        headers: {
          Host: destino.hostname,
          Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
      },
      (res) => {
        const loc = res.headers.location;
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && loc) {
          const next = loc.startsWith("http") ? loc : new URL(loc, url).toString();
          httpsGet(next, ms).then(finish);
          return;
        }
        const partes: Buffer[] = [];
        res.on("data", (chunk) => partes.push(chunk as Buffer));
        res.on("end", () => {
          if (!res.statusCode || res.statusCode >= 400) finish("");
          else finish(Buffer.concat(partes).toString("utf8"));
        });
      },
    );
    req.on("error", () => finish(""));
    req.on("timeout", () => {
      req.destroy();
      finish("");
    });
    req.end();
  });
}

function mensajeRedAfip(err: unknown) {
  const e = err as { message?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = e.code || e.cause?.code || "";
  const raw = `${e.message || ""} ${e.cause?.message || ""} ${code}`.toLowerCase();
  if (raw.includes("dh key too small") || raw.includes("ssl") || raw.includes("cert") || code === "ERR_SSL_DH_KEY_TOO_SMALL") {
    return "AFIP rechazó el TLS del servidor. Reintentá; si sigue, el deploy tiene que salir desde São Paulo (gru1).";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "No se resolvió el DNS de AFIP.";
  if (code === "ECONNRESET" || code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT") {
    return "No se pudo abrir el socket con AFIP (timeout o corte).";
  }
  if ((e.message || "").toLowerCase() === "fetch failed") {
    return "No se pudo conectar con AFIP (fetch failed). Suele ser TLS o red del hosting.";
  }
  return e.message || "No se pudo conectar con AFIP.";
}

function postSoap(url: string, body: string, soapAction: string): Promise<string> {
  const destino = new URL(url);
  const payload = Buffer.from(body, "utf8");
  const action = soapAction ? `"${soapAction.replace(/"/g, "")}"` : '""';
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: destino.hostname,
        port: 443,
        path: `${destino.pathname}${destino.search}`,
        method: "POST",
        family: 4,
        servername: destino.hostname,
        timeout: 25000,
        agent: agenteArca,
        headers: {
          Host: destino.hostname,
          "Content-Type": "text/xml; charset=utf-8",
          "Content-Length": payload.length,
          SOAPAction: action,
          Accept: "text/xml",
          "User-Agent": "Gasonor-WSFEv1/1.0",
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (chunk) => partes.push(chunk as Buffer));
        res.on("end", () => {
          const text = Buffer.concat(partes).toString("utf8");
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new AfipError(`AFIP respondió HTTP ${res.statusCode}.`));
            return;
          }
          resolve(text);
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new AfipError("AFIP no contestó a tiempo (25 s)."));
    });
    req.on("error", (err) => {
      reject(new AfipError(mensajeRedAfip(err)));
    });
    req.write(payload);
    req.end();
  });
}

function arNow() {
  // Fecha “local AR” como UTC components para armar el ticket AFIP.
  const s = ahora(); // YYYY-MM-DD HH:MM:SS
  const [fd, fh] = s.split(" ");
  const [y, m, d] = fd.split("-").map(Number);
  const [hh, mm, ss] = fh.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
}

function fmtIsoAr(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}-03:00`;
}

async function login(cfg: AfipCfg, servicio = "wsfe"): Promise<{ token: string; sign: string }> {
  if (!cfg.cuit || !cfg.cert.includes("BEGIN CERTIFICATE") || !cfg.key.includes("PRIVATE KEY")) {
    throw new AfipError("Falta completar AFIP en Empresa: CUIT, certificado y clave privada.");
  }
  const clave = `${cfg.ambiente}:${cfg.cuit}:${servicio}:${cfg.cert.length}`;
  const guardado = TOKEN[clave];
  if (guardado && guardado.vence > Date.now() + 5 * 60 * 1000) {
    return { token: guardado.token, sign: guardado.sign };
  }
  const ahora = arNow();
  const gen = new Date(ahora.getTime() - 10 * 60 * 1000);
  const exp = new Date(ahora.getTime() + 12 * 60 * 60 * 1000);
  const tra =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<loginTicketRequest version="1.0"><header>' +
    `<uniqueId>${Math.floor(Date.now() / 1000)}</uniqueId>` +
    `<generationTime>${fmtIsoAr(gen)}</generationTime>` +
    `<expirationTime>${fmtIsoAr(exp)}</expirationTime>` +
    `</header><service>${servicio}</service></loginTicketRequest>`;
  const cms = firmarCms(tra, cfg.cert, cfg.key);
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">' +
    "<soapenv:Header/><soapenv:Body><wsaa:loginCms>" +
    `<wsaa:in0>${cms}</wsaa:in0>` +
    "</wsaa:loginCms></soapenv:Body></soapenv:Envelope>";
  const xml = await postSoap(URLS[cfg.ambiente].wsaa, body, "");
  const fault = uno(xml, "faultstring");
  if (fault) throw new AfipError(`AFIP rechazó el acceso: ${fault}`);
  let interno = uno(xml, "loginCmsReturn");
  if (!interno) throw new AfipError("AFIP no devolvió el ticket de acceso.");
  interno = interno.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const token = uno(interno, "token");
  const sign = uno(interno, "sign");
  if (!token || !sign) throw new AfipError("AFIP no autorizó el certificado.");
  const expTxt = uno(interno, "expirationTime");
  let vence = Date.now() + 10 * 60 * 60 * 1000;
  if (expTxt) {
    const t = Date.parse(expTxt);
    if (Number.isFinite(t)) vence = t;
  }
  TOKEN[clave] = { token, sign, vence };
  return { token, sign };
}

async function wsfe(cfg: AfipCfg, inner: string, action: string): Promise<string> {
  const { token, sign } = await login(cfg);
  let body =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:ar="http://ar.gov.afip.dif.FEV1/">' +
    "<soapenv:Header/><soapenv:Body>" +
    `<ar:${action}>` +
    "<ar:Auth>" +
    `<ar:Token>${xmlEsc(token)}</ar:Token>` +
    `<ar:Sign>${xmlEsc(sign)}</ar:Sign>` +
    `<ar:Cuit>${cfg.cuit}</ar:Cuit>` +
    "</ar:Auth>" +
    `${inner}` +
    `</ar:${action}>` +
    "</soapenv:Body></soapenv:Envelope>";
  if (action === "FEDummy") {
    body =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
      'xmlns:ar="http://ar.gov.afip.dif.FEV1/">' +
      "<soapenv:Header/><soapenv:Body><ar:FEDummy/></soapenv:Body></soapenv:Envelope>";
  }
  const xml = await postSoap(URLS[cfg.ambiente].wsfe, body, `http://ar.gov.afip.dif.FEV1/${action}`);
  const fault = uno(xml, "faultstring");
  if (fault) throw new AfipError(`AFIP: ${fault}`);
  return xml;
}

export async function probarAfip() {
  const cfg = await cfgFromDb();
  if (!cfg.cuit || !cfg.cert.includes("BEGIN CERTIFICATE") || !cfg.key.includes("PRIVATE KEY")) {
    throw new AfipError("Falta completar AFIP en Empresa: CUIT, certificado y clave privada.");
  }
  await login(cfg);
  const root = await wsfe(cfg, "", "FEDummy");
  let ptos: PtoVtaAfip[] = [];
  let ptoMsg = "";
  try {
    ptos = await listarPuntosVenta(cfg);
    await resolverPtoVta(cfg);
  } catch (e) {
    ptoMsg = e instanceof Error ? e.message : "No se leyeron los puntos de venta.";
  }
  let ultimoA = "";
  let ultimoB = "";
  let ultimoMsg = "";
  try {
    ultimoA = String(await ultimo(cfg, 1));
  } catch (e) {
    ultimoMsg = e instanceof Error ? e.message : "No se leyó el último comprobante A.";
  }
  try {
    ultimoB = String(await ultimo(cfg, 6));
  } catch (e) {
    ultimoMsg = [ultimoMsg, e instanceof Error ? e.message : "No se leyó el último comprobante B."]
      .filter(Boolean)
      .join(" ");
  }
  const activos = ptos.filter((p) => !p.bloqueado && !p.baja).map((p) => p.nro);
  return {
    ok: true,
    ambiente: cfg.ambiente === "homo" ? "homologación" : "producción",
    cuit: cfg.cuit,
    pto: cfg.pto,
    puntos_venta: activos,
    emisor: emisorEsMonotributo(cfg) ? "monotributo" : "responsable_inscripto",
    appserver: uno(root, "AppServer") || "ok",
    dbserver: uno(root, "DbServer") || "ok",
    authserver: uno(root, "AuthServer") || "ok",
    ultimo_factura_a: ultimoA,
    ultimo_factura_b: ultimoB,
    ultimo_error: [ptoMsg, ultimoMsg].filter(Boolean).join(" "),
  };
}

async function ultimo(cfg: AfipCfg, cbte: number) {
  const root = await wsfe(
    cfg,
    `<ar:PtoVta>${cfg.pto}</ar:PtoVta><ar:CbteTipo>${cbte}</ar:CbteTipo>`,
    "FECompUltimoAutorizado",
  );
  const errores = texts(root, "Msg");
  const nro = uno(root, "CbteNro");
  if (!nro && errores.length) throw new AfipError("AFIP: " + errores.slice(0, 3).join(" "));
  if (!nro) throw new AfipError("AFIP no informó el último número de comprobante.");
  return parseInt(nro, 10);
}

async function alicuotaIva(): Promise<number> {
  const rows = await all("SELECT clave, valor FROM config");
  const map: Record<string, string> = {};
  for (const r of rows) map[String(r.clave)] = String(r.valor ?? "");
  let pct = parseFloat(String(map.iva_alicuota || "21").replace(",", "."));
  if (!Number.isFinite(pct) || pct < 0) pct = 21;
  return pct;
}

function ivaIdDePct(pct: number): number {
  if (pct <= 0) return 3;
  if (Math.abs(pct - 2.5) < 0.05) return 9;
  if (Math.abs(pct - 5) < 0.05) return 8;
  if (Math.abs(pct - 10.5) < 0.05) return 4;
  if (Math.abs(pct - 27) < 0.05) return 6;
  return 5;
}

async function ivaId(pct: number, general: number): Promise<number> {
  if (Math.abs(pct - general) < 0.05) {
    const rows = await all("SELECT clave, valor FROM config WHERE clave='afip_iva_id'");
    const raw = String(rows[0]?.valor ?? "").trim();
    if (/^\d+$/.test(raw)) return parseInt(raw, 10);
  }
  return ivaIdDePct(pct);
}

export type IvaGrupo = { alicuota: number; neto: number; iva: number; total: number };

/** Agrupa importes finales (IVA incluido) por alícuota y separa neto e IVA de cada grupo. */
export function desgloseIva(lineas: Array<{ total: number; alicuota: number }>): IvaGrupo[] {
  const porAlic = new Map<number, number>();
  for (const l of lineas) {
    const a = Math.round(Number(l.alicuota || 0) * 100) / 100;
    porAlic.set(a, (porAlic.get(a) || 0) + Number(l.total || 0));
  }
  const out: IvaGrupo[] = [];
  for (const [alicuota, tot] of porAlic) {
    const total = Math.round(tot * 100) / 100;
    if (Math.abs(total) < 0.005) continue;
    const neto = alicuota > 0 ? Math.round((total / (1 + alicuota / 100)) * 100) / 100 : total;
    out.push({ alicuota, neto, iva: Math.round((total - neto) * 100) / 100, total });
  }
  return out.sort((x, y) => y.alicuota - x.alicuota);
}

function importes(total: number, cbte: number, alicuota: number) {
  const t = Math.round(total * 100) / 100;
  if (cbte === 11 || cbte === 12 || cbte === 13 || alicuota <= 0) return { total: t, neto: t, iva: 0 };
  const factor = 1 + alicuota / 100;
  const neto = Math.round((t / factor) * 100) / 100;
  const iva = Math.round((t - neto) * 100) / 100;
  return { total: t, neto, iva };
}

function claseCbte(cbte: number) {
  if ([1, 2, 3].includes(cbte)) return "A";
  if ([6, 7, 8].includes(cbte)) return "B";
  return "C";
}

function emisorEsMonotributo(cfg: AfipCfg) {
  const cuit = String(cfg.cuit || "").replace(/\D/g, "");
  if (cuit === "30586832596") return false;
  return String(cfg.condicion || "").includes("monotribut");
}

type PtoVtaAfip = { nro: number; emision: string; bloqueado: boolean; baja: string };

/** AFIP manda la palabra NULL (o ceros) cuando el punto sigue activo. */
function fechaBajaReal(valor: string) {
  const v = String(valor || "").trim();
  if (!v || /^(null|nil|n\/a|na|0+|0000-?00-?00)$/i.test(v)) return "";
  return v;
}

export async function listarPuntosVenta(cfg: AfipCfg): Promise<PtoVtaAfip[]> {
  const root = await wsfe(cfg, "", "FEParamGetPtosVenta");
  const out: PtoVtaAfip[] = [];
  for (const b of bloques(root, "PtoVenta")) {
    const nro = parseInt(uno(b, "Nro") || "0", 10);
    if (!nro) continue;
    out.push({
      nro,
      emision: uno(b, "EmisionTipo") || "",
      bloqueado: (uno(b, "Bloqueado") || "N").toUpperCase() === "S",
      baja: fechaBajaReal(uno(b, "FchBaja") || ""),
    });
  }
  return out;
}

async function resolverPtoVta(cfg: AfipCfg, _fijo = false) {
  try {
    const ptos = await listarPuntosVenta(cfg);
    const ok = ptos.some((p) => p.nro === cfg.pto && !p.bloqueado && !p.baja);
    if (ptos.length && !ok) {
      const vio = ptos
        .map((p) => `${p.nro}${p.bloqueado ? " bloqueado" : ""}${p.baja ? " baja " + p.baja : ""}${p.emision ? " " + p.emision : ""}`)
        .join(", ");
      throw new AfipError(`ARCA no tiene activo el punto de venta ${cfg.pto}. Vio: ${vio}`);
    }
  } catch (e) {
    if (e instanceof AfipError) throw e;
  }
  return cfg.pto;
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

/** IVA del receptor: RI → A; mono / exento / CF → B. Nunca C si el emisor es RI. */
function mapIvaACbte(facturaTipo: string, emisorMono: boolean) {
  const t = claveFacturaTipo(facturaTipo);
  let ficha = "b";
  let cond = 5;
  let tipo = "factura_b";
  if (t === "ri") {
    ficha = "ri";
    cond = 1;
    tipo = "factura_a";
  } else if (t === "c") {
    ficha = "c";
    cond = 6;
    tipo = "factura_b";
  } else if (t === "exento") {
    ficha = "exento";
    cond = 4;
    tipo = "factura_b";
  }
  if (emisorMono) tipo = "factura_c";
  return { tipo, cond, factura_tipo: ficha };
}

async function resolverIvaReceptor(cfg: AfipCfg, cuit: string, ficha: string) {
  const explicita = claveFacturaTipo(ficha);
  if (["ri", "b", "c", "exento"].includes(explicita)) {
    return mapIvaACbte(explicita, emisorEsMonotributo(cfg));
  }
  let facturaTipo = explicita;
  if (cuit.length === 11) {
    const partes = await Promise.all([
      consultarPadronArca(cuit).catch(() => null),
      consultarPadronPublico(cuit).catch(() => null),
      consultarPadronSoa(cuit).catch(() => null),
    ]);
    let mix = mezclarPadron(...partes);
    if (!mix.factura_tipo && tieneCertificado(cfg)) {
      const oficial = await conTope(consultarPadronOficial(cfg, cuit).catch(() => null), 6000);
      mix = mezclarPadron(mix, oficial);
    }
    if (mix.factura_tipo) facturaTipo = mix.factura_tipo.toLowerCase();
  }
  return mapIvaACbte(facturaTipo, emisorEsMonotributo(cfg));
}

/** Gasonor es RI: Factura C solo si el emisor es monotributista. Al cliente mono se le hace B. */
export function tipoCbteEmisor(tipo: string, emisorMono: boolean) {
  const t = String(tipo || "").toLowerCase();
  if (emisorMono) {
    if (t.startsWith("nota_credito")) return "nota_credito_c";
    if (t.startsWith("nota_debito")) return "nota_debito_c";
    return "factura_c";
  }
  if (t === "factura_c") return "factura_b";
  if (t === "nota_credito_c") return "nota_credito_b";
  if (t === "nota_debito_c") return "nota_debito_b";
  return t;
}

/**
 * Tabla RG 5616: 1 RI, 4 exento, 5 CF, 6 monotributo.
 * En Factura A el receptor tiene que ser RI. En B, el id tiene que coincidir con el CUIT.
 */
function condicionIvaReceptor(cbte: number, facturaTipo: string) {
  const t = String(facturaTipo || "").toLowerCase();
  const clase = claseCbte(cbte);
  if (clase === "A") return 1;
  if (t === "ri" || t === "a") return clase === "C" ? 1 : 5;
  if (t === "c" || t.includes("mono")) return 6;
  if (t === "exento") return 4;
  return 5;
}

function limpiarMsgsAfip(msgs: string[]) {
  const utiles = msgs.filter((m) => !/5616|webservice\.asp|ws-factura-electronica/i.test(m));
  const lista = (utiles.length ? utiles : msgs).map((m) => m.replace(/\s+/g, " ").trim()).filter(Boolean);
  return lista.slice(0, 3).join(" ") || "AFIP no autorizó el comprobante.";
}

function fallbackCondIva(cond: number, cbte: number, msgs: string[]) {
  const t = msgs.join(" ").toUpperCase();
  const clase = claseCbte(cbte);
  if (t.includes("CONDICION IVA") || t.includes("FEPARAMGETCONDICIONIVA")) {
    if (clase === "A") return cond === 1 ? 0 : 1;
    if (cond !== 5) return 5;
  }
  if (cond === 6 && t.includes("MONOTRIBUTO")) return 5;
  if (cond === 4 && (t.includes("EXENTO") || t.includes("EXENT"))) return 5;
  return 0;
}

export async function emitirAfip(opts: {
  tipo: string;
  cliente: { cuit?: string | null; nombre?: string; factura_tipo?: string | null };
  fecha: string;
  total: number;
  pto?: number;
  ivaGrupos?: Array<{ total: number; alicuota: number }>;
  asoc?: { tipo_afip?: string | number; punto_venta?: string | number; numero?: string | number; fecha?: string } | null;
}) {
  const cfg = await cfgFromDb();
  const ptoPedido = Number(opts.pto || 0);
  if (ptoPedido > 0) cfg.pto = ptoPedido;
  const emisorMono = emisorEsMonotributo(cfg);
  const doc = String(opts.cliente?.cuit || "").replace(/\D/g, "");
  const pedido = String(opts.tipo || "").toLowerCase();
  const esNcNd = pedido.startsWith("nota_credito") || pedido.startsWith("nota_debito");
  const [, ivaRec] = await Promise.all([
    resolverPtoVta(cfg, ptoPedido > 0),
    resolverIvaReceptor(cfg, doc, String(opts.cliente?.factura_tipo || "")),
  ]);
  if (!esNcNd && ivaRec.tipo === "factura_a" && doc.length !== 11) {
    throw new AfipError("El cliente es responsable inscripto: hace falta el CUIT para emitir factura A.");
  }
  const tipo = esNcNd ? tipoCbteEmisor(pedido, emisorMono) : ivaRec.tipo;
  const cbte = CBTE[tipo];
  if (!cbte) throw new AfipError("Para facturar en blanco elegí factura/NC/ND A, B o C.");
  if (cbte === 1 && doc.length !== 11) throw new AfipError("La factura A necesita el CUIT del cliente.");
  const docTipo = doc.length === 11 ? 80 : 99;
  const docNro = docTipo === 80 ? doc : "0";
  const clase = claseCbte(cbte);
  let condIva = clase === "A" ? 1 : ivaRec.cond === 1 ? 5 : ivaRec.cond;
  const alic = await alicuotaIva();
  const esC = [11, 12, 13].includes(cbte);
  const grupos = !esC && opts.ivaGrupos?.length
    ? desgloseIva(opts.ivaGrupos)
    : (() => {
      const imp = importes(opts.total, cbte, alic);
      return [{ alicuota: esC ? 0 : alic, neto: imp.neto, iva: imp.iva, total: imp.total }];
    })();
  const impTotal = Math.round(grupos.reduce((s, g) => s + g.total, 0) * 100) / 100;
  const impNeto = Math.round(grupos.reduce((s, g) => s + g.neto, 0) * 100) / 100;
  const impIva = Math.round(grupos.reduce((s, g) => s + g.iva, 0) * 100) / 100;
  if (impTotal <= 0) throw new AfipError("El total de la factura tiene que ser mayor a cero.");
  const nro = (await ultimo(cfg, cbte)) + 1;
  let fch = String(opts.fecha || "").slice(0, 10).replace(/-/g, "");
  if (fch.length !== 8) {
    const d = arNow();
    const p = (n: number) => String(n).padStart(2, "0");
    fch = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  }
  let ivaXml = "";
  if (!esC && impIva > 0) {
    let alicXml = "";
    for (const g of grupos) {
      const id = await ivaId(g.alicuota, alic);
      alicXml +=
        `<ar:AlicIva><ar:Id>${id}</ar:Id>` +
        `<ar:BaseImp>${g.neto.toFixed(2)}</ar:BaseImp>` +
        `<ar:Importe>${g.iva.toFixed(2)}</ar:Importe>` +
        "</ar:AlicIva>";
    }
    ivaXml = `<ar:Iva>${alicXml}</ar:Iva>`;
  }
  let asocXml = "";
  if (opts.asoc && Number(opts.asoc.numero) > 0) {
    const asocTipo = Number(opts.asoc.tipo_afip || 0);
    const asocPto = Number(opts.asoc.punto_venta || cfg.pto);
    const asocNro = Number(opts.asoc.numero);
    if (asocTipo && asocPto && asocNro) {
      asocXml =
        "<ar:CbtesAsoc><ar:CbteAsoc>" +
        `<ar:Tipo>${asocTipo}</ar:Tipo>` +
        `<ar:PtoVta>${asocPto}</ar:PtoVta>` +
        `<ar:Nro>${asocNro}</ar:Nro>` +
        `<ar:Cuit>${cfg.cuit}</ar:Cuit>` +
        "</ar:CbteAsoc></ar:CbtesAsoc>";
    }
  } else if ([2, 3, 7, 8, 12, 13].includes(cbte)) {
    throw new AfipError("La nota de crédito/débito tiene que asociarse a la factura original.");
  }
  const armarDet = (cond: number) =>
    "<ar:FeCAEReq><ar:FeCabReq>" +
    "<ar:CantReg>1</ar:CantReg>" +
    `<ar:PtoVta>${cfg.pto}</ar:PtoVta>` +
    `<ar:CbteTipo>${cbte}</ar:CbteTipo>` +
    "</ar:FeCabReq><ar:FeDetReq><ar:FECAEDetRequest>" +
    "<ar:Concepto>1</ar:Concepto>" +
    `<ar:DocTipo>${docTipo}</ar:DocTipo>` +
    `<ar:DocNro>${docNro}</ar:DocNro>` +
    `<ar:CbteDesde>${nro}</ar:CbteDesde>` +
    `<ar:CbteHasta>${nro}</ar:CbteHasta>` +
    `<ar:CbteFch>${fch}</ar:CbteFch>` +
    `<ar:ImpTotal>${impTotal.toFixed(2)}</ar:ImpTotal>` +
    "<ar:ImpTotConc>0</ar:ImpTotConc>" +
    `<ar:ImpNeto>${impNeto.toFixed(2)}</ar:ImpNeto>` +
    "<ar:ImpOpEx>0</ar:ImpOpEx>" +
    `<ar:ImpIVA>${impIva.toFixed(2)}</ar:ImpIVA>` +
    "<ar:ImpTrib>0</ar:ImpTrib>" +
    "<ar:MonId>PES</ar:MonId>" +
    "<ar:MonCotiz>1</ar:MonCotiz>" +
    `<ar:CondicionIVAReceptorId>${cond}</ar:CondicionIVAReceptorId>` +
    `${asocXml}` +
    `${ivaXml}` +
    "</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>";

  let root = await wsfe(cfg, armarDet(condIva), "FECAESolicitar");
  let resultado = uno(root, "Resultado");
  let cae = uno(root, "CAE");
  let vto = uno(root, "CAEFchVto");
  let msgs = texts(root, "Msg");
  if (resultado !== "A" || !cae) {
    const otro = fallbackCondIva(condIva, cbte, msgs);
    if (otro) {
      condIva = otro;
      root = await wsfe(cfg, armarDet(condIva), "FECAESolicitar");
      resultado = uno(root, "Resultado");
      cae = uno(root, "CAE");
      vto = uno(root, "CAEFchVto");
      msgs = texts(root, "Msg");
    }
  }
  if (resultado !== "A" || !cae) {
    throw new AfipError(limpiarMsgsAfip(msgs));
  }
  if (/^\d{8}$/.test(vto)) vto = `${vto.slice(0, 4)}-${vto.slice(4, 6)}-${vto.slice(6, 8)}`;
  return {
    cae,
    cae_vto: vto,
    numero: nro,
    numero_txt: `${String(cfg.pto).padStart(5, "0")}-${String(nro).padStart(8, "0")}`,
    punto_venta: String(cfg.pto),
    tipo_afip: String(cbte),
    tipo,
    factura_tipo: ivaRec.factura_tipo,
    neto: impNeto,
    iva: impIva,
    alicuota: grupos.length === 1 ? grupos[0].alicuota : alic,
    iva_detalle: esC ? [] : grupos,
  };
}

function decodeXml(xml: string) {
  return xml.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
}

function bloques(xml: string, name: string) {
  return texts(xml, name);
}

function ivaDesdePadron(xml: string): { factura_tipo: string; condicion_iva: string } {
  const impuestos = bloques(xml, "impuesto");
  let ivaActivo = false;
  let ivaExento = false;
  for (const imp of impuestos) {
    const id = uno(imp, "idImpuesto") || uno(imp, "id");
    const desc = (uno(imp, "descripcionImpuesto") || uno(imp, "descripcion") || "").toUpperCase();
    const estado = (uno(imp, "estado") || "").toUpperCase();
    const activo = !estado || estado === "ACTIVO" || estado === "AC";
    if (!activo) continue;
    if (id === "30" || desc.includes("IVA") && !desc.includes("EXENT")) ivaActivo = true;
    if (id === "32" || desc.includes("EXENT")) ivaExento = true;
  }
  const mono = decodeXml(uno(xml, "datosMonotributo") || "");
  const hayMono = Boolean(mono && (uno(mono, "categoriaMonotributo") || uno(mono, "id") || /monotribut/i.test(mono)));
  if (hayMono && !ivaActivo) return { factura_tipo: "c", condicion_iva: "Monotributo" };
  if (ivaActivo) return { factura_tipo: "ri", condicion_iva: "IVA Responsable Inscripto" };
  if (ivaExento) return { factura_tipo: "exento", condicion_iva: "IVA Exento" };
  return { factura_tipo: "b", condicion_iva: "Consumidor final / no inscripto" };
}

function facturaDesdeIvaPublico(iva: string, mono: string) {
  const i = String(iva || "").toUpperCase();
  const m = String(mono || "").trim().toUpperCase();
  const hayMono = Boolean(m && m !== "NI" && m !== "N" && m !== "0" && m !== "--");
  if (i === "AC" || i === "S" || i === "ACTIVO") {
    return { factura_tipo: "ri", condicion_iva: "IVA Responsable Inscripto" };
  }
  if (hayMono) {
    return { factura_tipo: "c", condicion_iva: m.length === 1 ? `Monotributo categoría ${m}` : "Monotributo" };
  }
  if (i === "EX" || i === "XN" || i.includes("EXENT")) {
    return { factura_tipo: "exento", condicion_iva: "IVA Exento" };
  }
  return { factura_tipo: "", condicion_iva: "" };
}

function ivaDesdeHtmlPublico(html: string) {
  const t = decodeHtml(String(html || "").replace(/<[^>]+>/g, " "));
  if (/monotributo.{0,80}(activ|categor[ií]a\s*[A-K])/i.test(t) && !/\biva\b.{0,25}activ/i.test(t)) {
    return facturaDesdeIvaPublico("", "SI");
  }
  if (/\biva\b.{0,50}(activ|responsable inscripto)/i.test(t) || /responsable inscripto/i.test(t)) {
    return facturaDesdeIvaPublico("AC", "");
  }
  if (/\biva\b.{0,50}exent/i.test(t)) {
    return facturaDesdeIvaPublico("EX", "");
  }
  return { factura_tipo: "", condicion_iva: "" };
}

function conTope<T>(p: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => {
      clearTimeout(t);
      resolve(v);
    }).catch(() => {
      clearTimeout(t);
      resolve(null);
    });
  });
}

function cuitValido(cuit: string) {
  if (!/^\d{11}$/.test(cuit)) return false;
  const m = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let acc = 0;
  for (let i = 0; i < 10; i++) acc += Number(cuit[i]) * m[i];
  let dv = 11 - (acc % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(cuit[10]);
}

function decodeHtml(s: string) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&aacute;/gi, "á")
    .replace(/&eacute;/gi, "é")
    .replace(/&iacute;/gi, "í")
    .replace(/&oacute;/gi, "ó")
    .replace(/&uacute;/gi, "ú")
    .replace(/&ntilde;/gi, "ñ")
    .replace(/&Aacute;/g, "Á")
    .replace(/&Eacute;/g, "É")
    .replace(/&Iacute;/g, "Í")
    .replace(/&Oacute;/g, "Ó")
    .replace(/&Uacute;/g, "Ú")
    .replace(/&Ntilde;/g, "Ñ")
    .replace(/\s+/g, " ")
    .trim();
}

function slugNombre(nombre: string) {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function tituloDomicilio(s: string) {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => {
      if (i && ["de", "del", "la", "las", "los", "y", "el", "en"].includes(w)) return w;
      return w[0].toUpperCase() + w.slice(1);
    })
    .join(" ");
}

async function fetchHtml(url: string, ms = 12000) {
  return httpsGet(url, ms);
}

function datosDesdeCuitOnlineHtml(html: string, cuit: string) {
  const title = decodeHtml(html.match(/<title>([^<]+)/i)?.[1] || "");
  const desc = decodeHtml(html.match(/<meta\s+name=["']description["']\s+content=["']([^"]*)["']/i)?.[1] || "");
  const constancia = decodeHtml(html.match(/Constancia de Inscripci[oó]n de ([^"]+)"/i)?.[1] || "");
  const tit = title.match(/^(.+?)\s*\(\d{2}-\d{8}-\d\)\s*,\s*(.+?)\s*\(([^)]+)\)/);
  let nombre = (tit?.[1] || constancia || "").replace(/\s+/g, " ").trim();
  if (!nombre) {
    nombre = decodeHtml(desc.match(/CuitOnline\.\s*(.+?)\s*-\s*\d{11}/i)?.[1] || "");
  }
  if (/cuit\s*online/i.test(nombre) || /^search/i.test(nombre)) nombre = "";
  let localidad = (tit?.[2] || "").trim();
  let provincia = (tit?.[3] || "").trim();
  const locMeta = desc.match(/Localidad:\s*(.+)$/i)?.[1]?.trim();
  if (locMeta) localidad = locMeta;
  let direccion = "";
  const nombreUp = nombre.toUpperCase();
  const domHtml = decodeHtml(
    html.match(/Domicilio(?:\s*fiscal)?\s*:?\s*<\/[^>]+>\s*([^<]{4,80})/i)?.[1]
      || html.match(/Domicilio(?:\s*fiscal)?\s*:?\s*([^<]{4,80})/i)?.[1]
      || "",
  );
  if (domHtml) direccion = tituloDomicilio(domHtml);
  if (/Localidad\s*:/i.test(desc)) {
    for (const p of desc.split("·").map((x) => x.trim()).filter(Boolean)) {
      if (/^CUIT\s*:/i.test(p) || /^Persona\s/i.test(p) || /^Localidad\s*:/i.test(p)) continue;
      if (p.toUpperCase() === nombreUp || /cuit\s*online/i.test(p)) continue;
      if (p.length >= 4 && p.length <= 80 && /\d/.test(p)) {
        if (!direccion) direccion = tituloDomicilio(p);
        break;
      }
    }
  }
  const ivaH = ivaDesdeHtmlPublico(html);
  return {
    cuit,
    nombre,
    direccion,
    localidad,
    provincia,
    codigo_postal: "",
    factura_tipo: ivaH.factura_tipo,
    condicion_iva: ivaH.condicion_iva,
  };
}

async function consultarCuitOnline(cuit: string) {
  const [search, print] = await Promise.all([
    fetchHtml(`https://www.cuitonline.com/search.php?q=${cuit}`, 4500),
    fetchHtml(`https://www.cuitonline.com/constancia/print/${cuit}`, 4500),
  ]);
  const base = search ? datosDesdeCuitOnlineHtml(search, cuit) : null;
  const fromPrint = print ? datosDesdeCuitOnlineHtml(print, cuit) : null;
  const href = (search || "").match(new RegExp(`/detalle/${cuit}/[^"'\\s>]+\\.html`, "i"))?.[0] || "";
  const slug = base?.nombre ? slugNombre(base.nombre) : "";
  let extra = null as ReturnType<typeof datosDesdeCuitOnlineHtml> | null;
  if (href) {
    const detalle = await fetchHtml(`https://www.cuitonline.com${href}`, 4500);
    extra = detalle ? datosDesdeCuitOnlineHtml(detalle, cuit) : null;
  } else if (slug && !(fromPrint?.direccion || base?.direccion)) {
    const detalle = await fetchHtml(`https://www.cuitonline.com/detalle/${cuit}/${slug}.html`, 4500);
    extra = detalle ? datosDesdeCuitOnlineHtml(detalle, cuit) : null;
  }
  const datos = mezclarPadron(base, extra, fromPrint);
  if (!datos.nombre && !datos.direccion) return null;
  return datos;
}

function parsearLineaPadron(line: string) {
  if (line.length < 47) return null;
  const denominacion = line.slice(11, 41).replace(/\s+/g, " ").trim();
  const impIva = line.slice(43, 45).trim().toUpperCase();
  const mono = line.slice(45, 47);
  return { denominacion, imp_iva: impIva, monotributo: mono };
}

let padronPathCache = "";

async function resolverArchivoPadron() {
  if (padronPathCache) return padronPathCache;
  const candidatos = [join(process.cwd(), "data", "padron-arca.txt")];
  try {
    const dir = join(process.cwd(), "data", "utlfile", "padr");
    for (const f of await readdir(dir)) {
      if (f.startsWith("SELE-SAL-CONSTA")) candidatos.push(join(dir, f));
    }
  } catch {
    /* sin archivo local */
  }
  for (const p of candidatos) {
    try {
      const s = await stat(p);
      if (s.isFile() && s.size > 1000) {
        padronPathCache = p;
        return p;
      }
    } catch {
      /* siguiente */
    }
  }
  return "";
}

async function buscarPadronEnArchivo(cuit: string) {
  const path = await resolverArchivoPadron();
  if (!path) return null;
  const fd = await open(path, "r");
  try {
    const st = await fd.stat();
    const head = Buffer.alloc(96);
    await fd.read(head, 0, 96, 0);
    const nl = head.indexOf(0x0a);
    const rec = nl >= 50 ? nl + 1 : 52;
    const n = Math.floor(st.size / rec);
    const buf = Buffer.alloc(rec);
    let lo = 0;
    let hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      await fd.read(buf, 0, rec, mid * rec);
      const key = buf.subarray(0, 11).toString("ascii");
      if (key === cuit) return parsearLineaPadron(buf.toString("latin1"));
      if (key < cuit) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  } catch {
    return null;
  } finally {
    await fd.close();
  }
}

async function consultarPadronArca(cuit: string) {
  try {
    const cached = await one(
      "SELECT denominacion, imp_iva, monotributo FROM padron_arca WHERE cuit=?",
      [cuit],
    );
    if (cached) {
      const { factura_tipo, condicion_iva } = facturaDesdeIvaPublico(
        String(cached.imp_iva || ""),
        String(cached.monotributo || ""),
      );
      return {
        cuit,
        nombre: String(cached.denominacion || "").trim(),
        direccion: "",
        localidad: "",
        provincia: "",
        codigo_postal: "",
        factura_tipo,
        condicion_iva,
      };
    }
  } catch {
    /* tabla todavía no existe */
  }
  const row = await buscarPadronEnArchivo(cuit);
  if (!row) return null;
  try {
    await run(
      "INSERT OR REPLACE INTO padron_arca (cuit, imp_iva, monotributo, denominacion, actualizado) VALUES (?,?,?,?,?)",
      [cuit, row.imp_iva, row.monotributo, row.denominacion, new Date().toISOString()],
    );
  } catch {
    /* cache opcional */
  }
  const { factura_tipo, condicion_iva } = facturaDesdeIvaPublico(row.imp_iva, row.monotributo);
  return {
    cuit,
    nombre: row.denominacion,
    direccion: "",
    localidad: "",
    provincia: "",
    codigo_postal: "",
    factura_tipo,
    condicion_iva,
  };
}

async function consultarPadronPublico(cuit: string) {
  const raw = await httpsGet(`https://arcadb.fastapicloud.dev/v1/records/${cuit}`, 8000);
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as Record<string, unknown>;
    const nombre = String(row.denominacion || row.nombre || "").replace(/\s+/g, " ").trim();
    if (!nombre && !row.iva && !row.monotributo) return null;
    const { factura_tipo, condicion_iva } = facturaDesdeIvaPublico(
      String(row.iva || ""),
      String(row.monotributo || row.categoria || ""),
    );
    return {
      cuit: String(row.cuit || cuit).replace(/\D/g, "") || cuit,
      nombre,
      direccion: String(row.domicilio || row.direccion || "").trim(),
      localidad: String(row.localidad || "").trim(),
      provincia: String(row.provincia || "").trim(),
      codigo_postal: String(row.codigo_postal || row.cp || "").trim(),
      factura_tipo,
      condicion_iva,
    };
  } catch {
    return null;
  }
}

async function consultarPadronLocal(cuit: string) {
  const row = await one(
    `SELECT nombre, direccion, localidad, provincia, factura_tipo, cuit
     FROM clientes
     WHERE REPLACE(REPLACE(IFNULL(cuit,''),'-',''),' ','')=?
     ORDER BY activo DESC, id DESC LIMIT 1`,
    [cuit],
  );
  if (!row) return null;
  return {
    cuit,
    nombre: String(row.nombre || "").trim(),
    direccion: String(row.direccion || "").trim(),
    localidad: String(row.localidad || "").trim(),
    provincia: String(row.provincia || "").trim(),
    codigo_postal: "",
    factura_tipo: String(row.factura_tipo || "").trim(),
    condicion_iva: "",
  };
}

function tieneCertificado(cfg: AfipCfg) {
  return Boolean(
    cfg.cuit
      && /BEGIN [A-Z ]*CERTIFICATE/i.test(cfg.cert)
      && /BEGIN [A-Z ]*PRIVATE KEY/i.test(cfg.key),
  );
}

function mezclarPadron(
  ...partes: Array<{
    cuit?: string;
    nombre?: string;
    direccion?: string;
    localidad?: string;
    provincia?: string;
    codigo_postal?: string;
    factura_tipo?: string;
    condicion_iva?: string;
  } | null>
) {
  const out = {
    cuit: "",
    nombre: "",
    direccion: "",
    localidad: "",
    provincia: "",
    codigo_postal: "",
    factura_tipo: "",
    condicion_iva: "",
  };
  for (const p of partes) {
    if (!p) continue;
    for (const k of Object.keys(out) as (keyof typeof out)[]) {
      const v = String(p[k] || "").trim();
      if (!v) continue;
      if (k === "factura_tipo" && out.factura_tipo) {
        const rank = (x: string) => ({ ri: 4, a: 4, exento: 3, c: 2, b: 1 }[x.toLowerCase()] || 0);
        if (rank(v) < rank(out.factura_tipo)) continue;
      }
      out[k] = v;
    }
  }
  return out;
}

async function consultarPadronSoa(cuit: string) {
  const raw = await httpsGet(`https://soa.afip.gob.ar/sr-padron/v2/persona/${cuit}`, 4500);
  if (!raw) return null;
  try {
    const row = JSON.parse(raw) as Record<string, unknown>;
    const data = (row.data || row.persona || row) as Record<string, unknown>;
    const nombre = String(data.nombre || data.razonSocial || [data.apellido, data.nombre].filter(Boolean).join(" ") || "")
      .replace(/\s+/g, " ")
      .trim();
    const dom = (Array.isArray(data.domicilio) ? data.domicilio[0] : data.domicilioFiscal || data.domicilio || {}) as Record<string, unknown>;
    const direccion = String(dom.direccion || dom.calle || data.domicilioFiscal || "").trim();
    const localidad = String(dom.localidad || data.localidad || "").trim();
    const provincia = String(dom.descripcionProvincia || dom.provincia || data.provincia || "").trim();
    const iva = String(data.impuestoIVA || data.iva || "").trim();
    const { factura_tipo, condicion_iva } = facturaDesdeIvaPublico(iva, String(data.monotributo || ""));
    if (!nombre && !direccion) return null;
    return {
      cuit,
      nombre,
      direccion,
      localidad,
      provincia,
      codigo_postal: String(dom.codPostal || dom.codigoPostal || "").trim(),
      factura_tipo,
      condicion_iva,
    };
  } catch {
    return null;
  }
}

export async function consultarPadronCuit(cuitIn: string) {
  const cuit = String(cuitIn || "").replace(/\D/g, "");
  if (cuit.length !== 11) throw new AfipError("El CUIT tiene que tener 11 números.");
  if (!cuitValido(cuit)) {
    throw new AfipError("Ese CUIT no es válido: el dígito verificador no cierra. Revisá el número.");
  }
  const [local, online, publico, arca, soa] = await Promise.all([
    consultarPadronLocal(cuit),
    consultarCuitOnline(cuit),
    consultarPadronPublico(cuit),
    consultarPadronArca(cuit),
    consultarPadronSoa(cuit),
  ]);
  let datos = mezclarPadron(local, arca, online, publico, soa);
  datos.cuit = cuit;
  if (!datos.nombre || !datos.direccion) {
    let avisoOficial = "";
    const cfg = await cfgFromDb();
    if (tieneCertificado(cfg)) {
      const oficial = await conTope(
        consultarPadronOficial(cfg, cuit).catch((e) => {
          avisoOficial = e instanceof Error ? e.message : "";
          return null;
        }),
        12000,
      );
      datos = mezclarPadron(oficial, datos);
      datos.cuit = cuit;
    }
    if (!datos.nombre && !datos.direccion) {
      throw new AfipError(
        avisoOficial
          ? `AFIP no trajo datos (${avisoOficial}). Completá nombre y dirección a mano.`
          : "No hay datos para ese CUIT. Completá nombre y dirección a mano.",
      );
    }
  }
  return {
    ...datos,
    aviso: !datos.direccion
      ? "Trajo el nombre. Completá el domicilio de facturación si no figura."
      : "",
  };
}

async function consultarPadronOficial(cfg: AfipCfg, cuit: string) {
  const { token, sign } = await login(cfg, "ws_sr_constancia_inscripcion").catch(() => login(cfg, "ws_sr_padron_a5"));
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:a5="http://a5.soap.ws.server.puc.sr/">' +
    "<soapenv:Header/><soapenv:Body><a5:getPersona>" +
    `<token>${xmlEsc(token)}</token>` +
    `<sign>${xmlEsc(sign)}</sign>` +
    `<cuitRepresentada>${xmlEsc(cfg.cuit)}</cuitRepresentada>` +
    `<idPersona>${xmlEsc(cuit)}</idPersona>` +
    "</a5:getPersona></soapenv:Body></soapenv:Envelope>";
  const xml = decodeXml(await postSoap(URLS[cfg.ambiente].padron, body, ""));
  const fault = uno(xml, "faultstring") || uno(xml, "errorConstancia") || uno(xml, "mensaje");
  const errorPadron = texts(xml, "error").concat(texts(xml, "mensaje")).filter(Boolean);
  const gen = uno(xml, "datosGenerales") || xml;
  const dom = uno(gen, "domicilioFiscal") || uno(xml, "domicilioFiscal") || gen;
  if (fault && !uno(gen, "idPersona") && !uno(gen, "razonSocial") && !uno(gen, "apellido")) {
    throw new AfipError(
      /rela|autoriz|permiso|no autorizado|denied/i.test(fault)
        ? "El certificado no tiene habilitado el padrón A5. En AFIP (clave fiscal) agregá el servicio ws_sr_padron_a5 al Administrador de relaciones."
        : `AFIP: ${fault}`,
    );
  }
  const razon = uno(gen, "razonSocial");
  const apellido = uno(gen, "apellido");
  const nombrePila = uno(gen, "nombre");
  const nombre = (razon || `${apellido} ${nombrePila}`.trim()).replace(/\s+/g, " ").trim();
  const direccion = uno(dom, "direccion");
  const localidad = uno(dom, "localidad");
  const provincia = uno(dom, "descripcionProvincia") || uno(dom, "descripcionProvinciaDomicilio");
  const cp = uno(dom, "codPostal");
  const { factura_tipo, condicion_iva } = ivaDesdePadron(xml);
  if (!nombre && !direccion) {
    const msg = errorPadron[0] || fault || "AFIP no devolvió datos para ese CUIT.";
    throw new AfipError(msg);
  }
  return {
    cuit,
    nombre,
    direccion,
    localidad,
    provincia,
    codigo_postal: cp,
    factura_tipo,
    condicion_iva,
  };
}
