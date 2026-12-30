import { createClientOnlyFn } from "@tanstack/react-start";
import { useSyncExternalStore } from "react";
import { VaultClientError } from "../vault-client/errors";
import type { AccessState } from "./access-state";
import { describeBrowser } from "./browser-name";
import { BrowserStore, SESSION_KEY } from "./browser-store";
import { VaultAccess } from "./vault-access";

const loadClient = createClientOnlyFn(async (store: BrowserStore) => {
  const { VaultClient } = await import("../vault-client/vault-client").catch((cause) => {
    throw new VaultClientError("crypto-not-loaded", "The vault client did not load", { cause });
  });
  const device = {
    identifier: store.deviceIdentifier(),
    ...describeBrowser(navigator.userAgent),
  };
  return new VaultClient({ serverUrl: location.origin, store, device });
});

let access: VaultAccess | undefined;

/** The access of this tab to the vault. Only in the browser: the server must not share one. */
export function getAccess(): VaultAccess {
  if (access) return access;
  const store = new BrowserStore();
  const created = new VaultAccess({
    store,
    tabs: new BroadcastChannel("credhold"),
    loadClient: () => loadClient(store),
  });
  window.addEventListener("storage", ({ key }) => {
    // Without a key all of the storage was cleared.
    if (key === SESSION_KEY || key === null) void created.followStore();
  });
  window.addEventListener("pagehide", () => created.leave());
  // A page that comes back as it was has missed what the other tabs did.
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) void created.followStore();
  });
  access = created;
  return created;
}

const STARTING = { status: "starting" } as const;

/** What the page has to show. "starting" until the browser can tell, as in the page of the server. */
export const useAccess = (): AccessState | typeof STARTING =>
  useSyncExternalStore<AccessState | typeof STARTING>(
    (listener) => getAccess().subscribe(listener),
    () => getAccess().getState(),
    () => STARTING,
  );
