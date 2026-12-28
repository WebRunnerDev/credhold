/**
 * A Vite plugin for tests in Node.js, which would run an imported WASM file. Bun, for which this
 * package is written, imports it as its path (`with { type: "file" }`).
 */
export const wasmFilePath = () => ({
  name: "wasm-file-path",
  enforce: "pre" as const,
  load: (id: string) => (id.endsWith(".wasm") ? `export default ${JSON.stringify(id)}` : null),
});
