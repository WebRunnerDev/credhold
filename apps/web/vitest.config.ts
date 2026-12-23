import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } }),
    // The Worker entry imports Start's server entry, which only this plugin can resolve.
    tanstackStart(),
  ],
  test: {
    name: "web",
    setupFiles: ["./test/apply-migrations.ts"],
    provide: { d1Migrations: await readD1Migrations(`${import.meta.dirname}/migrations`) },
  },
}));
