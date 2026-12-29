import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = join(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const parts = String(pkg.version || "1.0.0").split(".").map((n) => Number(n) || 0);
let maj = parts[0] || 1;
let min = parts[1] || 0;
min += 1;
if (min > 9) {
  maj += 1;
  min = 0;
}
pkg.version = `${maj}.${min}.0`;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
const label = `Beta ${maj}.${min}`;
writeFileSync(
  join(root, "public", "interno", "version.json"),
  JSON.stringify({ version: `${maj}.${min}`, label }, null, 2) + "\n",
);
writeFileSync(
  join(root, "src", "lib", "version.ts"),
  `export const APP_VERSION = "${maj}.${min}";
export const APP_VERSION_LABEL = "${label}";

export function versionApp() {
  return { version: APP_VERSION, label: APP_VERSION_LABEL };
}
`,
);
const novPath = join(root, "src", "lib", "novedades.json");
const novedades = JSON.parse(readFileSync(novPath, "utf8"));
const ver = `${maj}.${min}`;
if (!novedades.some((n) => n.version === ver)) {
  let cambios = [];
  try {
    cambios = execSync("git log origin/main..HEAD --format=%s", { cwd: root, encoding: "utf8" })
      .split("\n").map((s) => s.trim()).filter((s) => s && !/^Beta \d+\.\d+$/.test(s));
  } catch { /* sin git */ }
  novedades.unshift({
    version: ver,
    fecha: new Date().toISOString().slice(0, 10),
    titulo: "Actualización del sistema",
    cambios: cambios.length ? cambios : ["Mejoras y correcciones generales."],
  });
  writeFileSync(novPath, JSON.stringify(novedades, null, 2) + "\n");
}
process.stdout.write(label + "\n");
