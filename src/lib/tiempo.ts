/** Zona horaria de la planta (Argentina, sin DST). */
export const TZ_AR = "America/Argentina/Buenos_Aires";

function partesAr(d: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ_AR,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (tipo: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === tipo)?.value || "00";
  let hour = g("hour");
  if (hour === "24") hour = "00";
  return {
    year: g("year"),
    month: g("month"),
    day: g("day"),
    hour,
    minute: g("minute"),
    second: g("second"),
  };
}

/** Fecha y hora local Argentina: `YYYY-MM-DD HH:MM:SS`. */
export function ahora(d: Date = new Date()): string {
  const p = partesAr(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** Solo fecha Argentina: `YYYY-MM-DD`. */
export function hoy(d: Date = new Date()): string {
  return ahora(d).slice(0, 10);
}

/** Solo hora Argentina: `HH:MM`. */
export function horaCorta(d: Date = new Date()): string {
  return ahora(d).slice(11, 16);
}
