import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { AUTH_SECRET: "a-secret-that-only-the-tests-know" } },
    }),
    // The Worker entry imports Start's server entry, which only this plugin can resolve.
    tanstackStart(),
  ],
  test: {
    name: "web",
    // These need Node.js: vitest.build.config.ts and vitest.e2e.config.ts run them.
    exclude: [...configDefaults.exclude, "build/**", "e2e/**"],
    // Vitest ignores this limit in the root config; every project has to set it.
    maxWorkers: 2,
    setupFiles: ["../../packages/server/test/apply-migrations.ts"],
    provide: {
      d1Migrations: await readD1Migrations(
        `${import.meta.dirname}/../../packages/server/migrations`,
      ),
    },
  },
}));
