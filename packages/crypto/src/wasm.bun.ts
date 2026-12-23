import { readFile } from "node:fs/promises";
import path from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.wasm" with { type: "file" };

/** Reads the WASM from disk, or from inside the executable when Bun has compiled the CLI. */
export async function instantiateWasm(imports: WebAssembly.Imports) {
  // In two steps: one call with the bytes has another result type in the Workers types of apps/web.
  const module = await WebAssembly.compile(await readFile(path));
  return WebAssembly.instantiate(module, imports);
}
