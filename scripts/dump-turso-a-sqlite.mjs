import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env");
if (existsSync(envPath)) {
  const raw = readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}

const remoteUrl = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || "";
const authToken = process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN || "";
if (!remoteUrl || remoteUrl.startsWith("file:")) {
  console.error("No hay una base remota (Turso) en .env para copiar.");
  process.exit(1);
}
if (!authToken) {
  console.error("Falta TURSO_AUTH_TOKEN para leer la base remota una última vez.");
  process.exit(1);
}

const outDir = resolve(root, "data");
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, process.argv[2] || "gasonor-dump.db");
const remote = createClient({ url: remoteUrl, authToken });
const local = createClient({ url: "file:" + outFile.replace(/\\/g, "/") });

const master = await remote.execute(
  "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
);
const tables = master.rows.map((r) => ({ name: String(r.name), sql: String(r.sql || "") }));
console.log("Tablas:", tables.map((t) => t.name).join(", "));

await local.execute("PRAGMA foreign_keys=OFF");
for (const t of tables) {
  if (!t.sql) continue;
  await local.execute(`DROP TABLE IF EXISTS "${t.name}"`);
  await local.execute(t.sql);
}

for (const t of tables) {
  const countRow = await remote.execute(`SELECT COUNT(*) AS n FROM "${t.name}"`);
  const total = Number(countRow.rows[0]?.n || 0);
  if (!total) {
    console.log(`  ${t.name}: 0`);
    continue;
  }
  const sample = await remote.execute(`SELECT * FROM "${t.name}" LIMIT 1`);
  const cols = sample.columns;
  const placeholders = cols.map(() => "?").join(",");
  const insert = `INSERT INTO "${t.name}" (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${placeholders})`;
  const page = 200;
  for (let offset = 0; offset < total; offset += page) {
    const chunk = await remote.execute(`SELECT * FROM "${t.name}" LIMIT ${page} OFFSET ${offset}`);
    await local.batch(
      chunk.rows.map((row) => ({
        sql: insert,
        args: cols.map((c) => (row[c] === undefined ? null : row[c])),
      })),
      "write",
    );
    process.stdout.write(`  ${t.name}: ${Math.min(offset + page, total)}/${total}\r`);
  }
  console.log(`  ${t.name}: ${total} filas`);
}
await local.execute("PRAGMA foreign_keys=ON");
console.log("Listo → data/gasonor.db");
