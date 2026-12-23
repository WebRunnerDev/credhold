import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { describe, expect, it } from "vitest";

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const importOf = (path: string) => `import ${JSON.stringify(repo(path))};`;

const CRYPTO = "packages/crypto/src/index.ts";
const FORBIDDEN = /Server code must not import the crypto package/;

/** Builds the Worker with the real Vite config, with the given code on top of the given files. */
async function buildWorkerWith(additions: Record<string, string>) {
  const pending = new Map(Object.entries(additions).map(([file, code]) => [repo(file), code]));
  const unused = new Set(pending.keys());
  const builder = await createBuilder({
    root: repo("apps/web"),
    logLevel: "silent",
    build: { write: false },
    plugins: [
      {
        name: "test:add-code",
        enforce: "pre",
        // Neither the SDK nor a WASM file exists yet; these stand in for the paths they will have.
        resolveId(source) {
          if (source.startsWith("@bitwarden/")) return repo(`node_modules/${source}/index.js`);
          if (source.endsWith("/planted.wasm")) return source;
        },
        // On load, so that Start compiles the added code like the rest of the file.
        async load(id) {
          const file = id.split("?")[0] ?? id;
          if (file.includes("/node_modules/@bitwarden/")) return "export {};";
          const code = pending.get(file);
          if (code === undefined) return;
          unused.delete(file);
          return `${code}\n${await readFile(file, "utf8")}`;
        },
      },
    ],
  });
  const worker = builder.environments.ssr;
  if (!worker) throw new Error("The Vite config has no Worker environment");
  await builder.build(worker);
  if (unused.size > 0) throw new Error(`Not part of the Worker: ${[...unused].join(", ")}`);
}

describe("crypto package in the Worker build", () => {
  it.each([
    ["the server API", "apps/web/src/server/app.ts"],
    ["the Worker entry", "apps/web/src/worker.ts"],
    ["a page", "apps/web/src/routes/index.tsx"],
  ])("fails when %s imports it", async (_, file) => {
    await expect(buildWorkerWith({ [file]: importOf(CRYPTO) })).rejects.toThrow(FORBIDDEN);
  });

  it("fails when the server imports it through another package, and names that package", async () => {
    const build = buildWorkerWith({
      "apps/web/src/server/app.ts": importOf("packages/api/src/index.ts"),
      "packages/api/src/index.ts": importOf(CRYPTO),
    });

    await expect(build).rejects.toThrow(FORBIDDEN);
    await expect(build).rejects.toThrow(repo("packages/api/src/index.ts"));
  });

  it("fails when the server imports the Bitwarden SDK directly", async () => {
    const file = "apps/web/src/server/app.ts";

    await expect(buildWorkerWith({ [file]: 'import "@bitwarden/sdk-internal";' })).rejects.toThrow(
      FORBIDDEN,
    );
  });

  it("fails when the server imports a WASM file of the crypto package", async () => {
    const code = importOf("packages/crypto/src/planted.wasm");

    await expect(buildWorkerWith({ "apps/web/src/server/app.ts": code })).rejects.toThrow(
      FORBIDDEN,
    );
  });

  it("fails on a dynamic import", async () => {
    const code = `export const load = () => import(${JSON.stringify(repo(CRYPTO))});`;

    await expect(buildWorkerWith({ "apps/web/src/server/app.ts": code })).rejects.toThrow(
      FORBIDDEN,
    );
  });

  it("passes when a page loads it only in the browser", async () => {
    const code = `
      import { createClientOnlyFn } from "@tanstack/react-start";
      export const load = createClientOnlyFn(() => import(${JSON.stringify(repo(CRYPTO))}));`;

    await buildWorkerWith({ "apps/web/src/routes/index.tsx": code });
  });
});
