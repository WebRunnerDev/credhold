import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      // The settings of the Worker that the server is deployed in, without the pages.
      main: "./test/worker.ts",
      wrangler: { configPath: "../../apps/web/wrangler.jsonc" },
      miniflare: { bindings: { AUTH_SECRET: "a-secret-that-only-the-tests-know" } },
    }),
  ],
  test: {
    name: "server",
    // Vitest ignores this limit in the root config; every project has to set it.
    maxWorkers: 2,
    setupFiles: ["./test/apply-migrations.ts"],
    provide: { d1Migrations: await readD1Migrations(`${import.meta.dirname}/migrations`) },
  },
}));
