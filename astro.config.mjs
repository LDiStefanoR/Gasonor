// @ts-check
import { defineConfig } from "astro/config";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { leadsApiPlugin } from "./n8n/leads-api.mjs";

export default defineConfig({
  output: "static",
  adapter: vercel(),
  server: {
    host: true,
    port: 4321,
  },
  vite: {
    plugins: [tailwindcss(), basicSsl(), leadsApiPlugin()],
    server: {
      host: true,
    },
  },
});
