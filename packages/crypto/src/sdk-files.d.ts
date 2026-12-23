// Types the SDK does not ship for the files we import. Its bitwarden_wasm_internal_bg.wasm.d.ts
// describes the raw exports of the WASM, but our imports of that file yield its path or URL.
declare module "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js" {
  export * from "@bitwarden/sdk-internal";
  export function __wbg_set_wasm(exports: WebAssembly.Exports): void;
}

declare module "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.wasm" {
  const path: string;
  export default path;
}

declare module "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.wasm?url" {
  const url: string;
  export default url;
}
