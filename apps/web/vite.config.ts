import { cloudflare } from "@cloudflare/vite-plugin";
import { SERVER_PREFIXES } from "@credhold/server/prefixes";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { forbidCryptoInServer } from "./build/forbid-crypto-in-server";

export default defineConfig({
  plugins: [
    cloudflare({
      viteEnvironment: { name: "ssr" },
      config: {
        assets: {
          // Files are served before the Worker by default. Without this, a file or folder that
          // happens to be named like a server path would answer instead of the server.
          run_worker_first: SERVER_PREFIXES.flatMap((prefix) => [prefix, `${prefix}/*`]),
        },
      },
    }),
    tanstackStart(),
    react(),
    tailwindcss(),
    forbidCryptoInServer(),
  ],
  // Vite's own CORS middleware answers every preflight before the Worker sees it.
  server: { cors: false },
  preview: { cors: false },
});
