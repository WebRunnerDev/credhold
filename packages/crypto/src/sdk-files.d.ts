// The SDK ships types only for its main entry.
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
