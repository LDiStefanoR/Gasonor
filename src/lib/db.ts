import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createClient, type Client, type InValue } from "@libsql/client";

let client: Client | null = null;

function env(name: string) {
  return String(import.meta.env[name] || process.env[name] || "").trim();
}

/** SQLite en disco por defecto. Turso solo si se configura explícitamente. */
export function dbUrl() {
  return env("DATABASE_URL") || "file:data/gasonor.db";
}

function isFileUrl(url: string) {
  return url.startsWith("file:") || url.startsWith("/") || /^[A-Za-z]:[\\/]/.test(url);
}

export function getClient(): Client {
  if (client) return client;
  const url = dbUrl();
  if (isFileUrl(url)) {
    const file = url.startsWith("file:") ? url.slice("file:".length) : url;
    const abs = resolve(file);
    mkdirSync(dirname(abs), { recursive: true });
    client = createClient({ url: "file:" + abs.replace(/\\/g, "/") });
    return client;
  }
  const authToken = env("TURSO_AUTH_TOKEN") || env("LIBSQL_AUTH_TOKEN");
  client = authToken ? createClient({ url, authToken }) : createClient({ url });
  return client;
}

export type Row = Record<string, unknown>;

export async function all(sql: string, args: InValue[] = []): Promise<Row[]> {
  const rs = await getClient().execute({ sql, args });
  return rs.rows.map((r) => ({ ...r })) as Row[];
}

export async function one(sql: string, args: InValue[] = []): Promise<Row | null> {
  const rows = await all(sql, args);
  return rows[0] ?? null;
}

export async function run(sql: string, args: InValue[] = []) {
  return getClient().execute({ sql, args });
}

export async function count(sql: string, args: InValue[] = []): Promise<number> {
  const row = await one(sql, args);
  const v = row ? Object.values(row)[0] : 0;
  return Number(v || 0);
}
