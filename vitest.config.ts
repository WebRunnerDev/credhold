import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "apps/web/vitest{,.*}.config.ts",
      {
        // Bun imports a WASM file as its path (`with { type: "file" }`); Node.js would run it.
        plugins: [
          {
            name: "wasm-file-path",
            enforce: "pre",
            load: (id) => (id.endsWith(".wasm") ? `export default ${JSON.stringify(id)}` : null),
          },
        ],
        // Every other workspace, so that a test is never skipped for want of a config file.
        test: {
          name: "workspaces",
          exclude: [...configDefaults.exclude, "apps/web/**"],
          maxWorkers: 2,
          server: { deps: { inline: [/\.wasm$/] } },
        },
      },
    ],
  },
});
