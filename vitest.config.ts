import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "apps/web/vitest{,.*}.config.ts",
      {
        // Every other workspace, so that a test is never skipped for want of a config file.
        test: {
          name: "workspaces",
          exclude: [...configDefaults.exclude, "apps/web/**"],
          maxWorkers: 2,
        },
      },
    ],
  },
});
