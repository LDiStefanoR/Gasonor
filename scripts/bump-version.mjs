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
process.stdout.write(label + "\n");
