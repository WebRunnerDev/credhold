/// <reference path="./sdk-files.d.ts" />
// Imported by file, not through the package's entries: tools disagree on which entry to take, and the
// Node.js one reads the WASM from its own folder, which a compiled CLI does not have.
import * as sdk from "@bitwarden/sdk-internal/bitwarden_wasm_internal_bg.js";
import { instantiateWasm } from "#wasm";
import { fetchForSdk } from "./captured-request";

export type Sdk = typeof sdk;
export type Client = sdk.PasswordManagerClient;

let loading: Promise<Sdk> | undefined;

/** Loads the WASM on the first call; a failed load is retried on the next call. */
export function loadSdk(): Promise<Sdk> {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load() {
  const instance = await instantiateWasm({
    "./bitwarden_wasm_internal_bg.js": withoutNetwork(sdk as unknown as WebAssembly.ModuleImports),
  });
  sdk.__wbg_set_wasm(instance.exports);
  sdk.init_sdk(sdk.LogLevel.Error);
  return sdk;
}

/** Hands the SDK our `fetch`, so that no call of it reaches the network. */
function withoutNetwork(glue: WebAssembly.ModuleImports): WebAssembly.ModuleImports {
  const imports = { ...glue };
  const names = Object.keys(glue).filter((name) => name.startsWith("__wbg_fetch_"));
  if (names.length === 0) throw new Error("The SDK no longer imports fetch under a known name");
  for (const name of names) {
    const callFetch = glue[name] as (...args: unknown[]) => unknown;
    // The glue looks up the global `fetch` and returns before anything else can run, so nobody else
    // sees the replacement.
    imports[name] = (...args: unknown[]) => {
      const original = globalThis.fetch;
      globalThis.fetch = fetchForSdk as typeof fetch;
      try {
        return callFetch(...args);
      } finally {
        globalThis.fetch = original;
      }
    };
  }
  return imports;
}
