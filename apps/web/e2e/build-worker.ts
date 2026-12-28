import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBuilder } from "vite";
import type { TestProject } from "vitest/node";

/** Builds the Worker once for all the tests, apart from the build in dist/. */
export default async function setup(project: TestProject) {
  const { root } = project.config;
  const outDir = await mkdtemp(join(tmpdir(), "credhold-e2e-"));

  // Every build points Wrangler at its output in this file. Left so, the commands that a developer
  // runs next would look for a folder that is gone.
  const redirect = join(root, ".wrangler/deploy/config.json");
  const before = await readFile(redirect).catch(() => null);
  try {
    const builder = await createBuilder({
      root,
      // Vitest sets NODE_ENV to "test", and the mode would follow it.
      mode: "production",
      logLevel: "error",
      build: { outDir, emptyOutDir: true },
    });
    await builder.buildApp();
  } finally {
    await (before ? writeFile(redirect, before) : rm(redirect, { force: true }));
  }

  project.provide("builtWorkerConfig", join(outDir, "server/wrangler.json"));
  return () => rm(outDir, { recursive: true });
}
