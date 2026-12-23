/// <reference path="./sdk-files.d.ts" />
// Imported by file, not through the package's entries: tools disagree on which entry to take, and the
// Node.js one reads the WASM from its own folder, which a compiled CLI does not have.
import * as sdk from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js";
import { instantiateWasm } from "#wasm";

let loading: Promise<typeof sdk> | undefined;

/** Loads the WASM on the first call; a failed load is retried on the next call. */
export function loadSdk(): Promise<typeof sdk> {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load() {
  const instance = await instantiateWasm({
    "./bitwarden_wasm_internal_bg.js": sdk as unknown as WebAssembly.ModuleImports,
  });
  sdk.__wbg_set_wasm(instance.exports);
  sdk.init_sdk(sdk.LogLevel.Error);
  return sdk;
}
