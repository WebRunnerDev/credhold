import { createClientOnlyFn } from "@tanstack/react-start";
import { VaultClientError } from "../vault-client/errors";
import type { VaultClient, VaultClientOptions } from "../vault-client/vault-client";

// Registration does not sign in, so there is no session to keep and no device to name.
const NO_SESSION: Pick<VaultClientOptions, "store" | "device"> = {
  store: { load: async () => null, save: async () => {}, clear: async () => {} },
  device: { identifier: "", name: "", type: 14 },
};

let loading: Promise<VaultClient> | undefined;

const load = createClientOnlyFn(async () => {
  try {
    const { VaultClient } = await import("../vault-client/vault-client");
    const client = new VaultClient({ serverUrl: location.origin, ...NO_SESSION });
    await client.prepare();
    return client;
  } catch (cause) {
    if (cause instanceof VaultClientError) throw cause;
    throw new VaultClientError("crypto-not-loaded", "The vault client did not load", { cause });
  }
});

/** The vault client with its encryption loaded. A failed load is tried again on the next call. */
export function loadRegistrationClient(): Promise<VaultClient> {
  loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
