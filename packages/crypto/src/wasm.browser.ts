import url from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.wasm?url";

/** Downloads the WASM as a separate file, whose name Vite hashes. */
export async function instantiateWasm(imports: WebAssembly.Imports) {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url), imports);
  return instance;
}
