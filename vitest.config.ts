import { configDefaults, defineConfig } from "vitest/config";
import { wasmFilePath } from "./packages/crypto/test/wasm-file-path";

export default defineConfig({
  test: {
    projects: [
      "apps/web/vitest{,.*}.config.ts",
      {
        plugins: [wasmFilePath()],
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
