import { configDefaults, defineConfig } from "vitest/config";

// Tests of the build itself: they run Vite, so they need Node.js instead of the Workers runtime.
export default defineConfig({
  test: {
    name: "web-build",
    include: configDefaults.include.map((pattern) => `build/${pattern}`),
    maxWorkers: 2,
    testTimeout: 30_000,
  },
});
