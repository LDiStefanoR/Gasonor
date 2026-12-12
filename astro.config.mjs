// @ts-check
import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Plugin local de leads (solo si existe n8n/ en esta PC). En Vercel no se sube. */
async function maybeLeadsPlugin() {
  const root = dirname(fileURLToPath(import.meta.url));
  const file = join(root, "n8n", "leads-api.mjs");
  if (!existsSync(file)) return null;
  const mod = await import(pathToFileURL(file).href);
  return typeof mod.leadsApiPlugin === "function" ? mod.leadsApiPlugin() : null;
}

const leadsPlugin = await maybeLeadsPlugin();

export default defineConfig({
  output: "static",
  adapter: vercel(),
  server: {
    host: true,
    port: 4321,
  },
  vite: {
    plugins: [tailwindcss(), basicSsl(), ...(leadsPlugin ? [leadsPlugin] : [])],
    server: {
      host: true,
    },
  },
});
