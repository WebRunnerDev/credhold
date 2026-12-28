import { configDefaults, defineConfig } from "vitest/config";
import { wasmFilePath } from "../../packages/crypto/test/wasm-file-path";

// Tests of the Credhold client with real encryption against the real Worker. The client runs in
// Node.js, and the Worker, as Vite builds it for a deployment, in a process of the Workers runtime.
export default defineConfig({
  plugins: [wasmFilePath()],
  test: {
    name: "web-e2e",
    include: configDefaults.include.map((pattern) => `e2e/${pattern}`),
    globalSetup: ["./e2e/build-worker.ts"],
    maxWorkers: 2,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    server: { deps: { inline: [/\.wasm$/] } },
  },
});
