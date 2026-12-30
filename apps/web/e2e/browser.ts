import { BrowserStore, SESSION_KEY } from "../src/session/browser-store";
import { VaultAccess } from "../src/session/vault-access";
import { newClient } from "./server";

/** What an attempt waits for before its first request, in this order. */
export type LoadingStep = "client" | "encryption" | "session";

/** Holds back one step of the loading until `release`. */
export function hold(step: LoadingStep) {
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  return {
    reached: reached.promise,
    release: released.resolve,
    before:
      <T>(ownStep: LoadingStep, work: () => Promise<T>) =>
      async () => {
        if (ownStep === step) {
          reached.resolve();
          await released.promise;
        }
        return work();
      },
  };
}

/** The storage of a browser, which tells the other tabs of a change, and the tabs over it. */
export class Browser {
  readonly content = new Map<string, string>();
  readonly #serverUrl: string;
  readonly #tabs: { access: VaultAccess; channel: EventTarget }[] = [];

  constructor(serverUrl: string) {
    this.#serverUrl = serverUrl;
  }

  open({
    serverUrl = this.#serverUrl,
    loading,
  }: {
    serverUrl?: string;
    loading?: ReturnType<typeof hold>;
  } = {}): VaultAccess {
    const others = () => this.#tabs.filter(({ channel }) => channel !== own);
    const changed = (key: string) => {
      if (key === SESSION_KEY) for (const { access } of others()) void access.followStore();
    };
    const storage = {
      getItem: (key: string) => this.content.get(key) ?? null,
      setItem: (key: string, value: string) => {
        this.content.set(key, value);
        changed(key);
      },
      removeItem: (key: string) => {
        this.content.delete(key);
        changed(key);
      },
    };
    const own = new EventTarget();
    const store = new BrowserStore(() => storage);
    const makeClient = async () => {
      const client = newClient(serverUrl, { store, deviceId: store.deviceIdentifier() });
      if (loading) {
        client.prepare = loading.before("encryption", client.prepare.bind(client));
        store.load = loading.before("session", store.load.bind(store));
      }
      return client;
    };
    const access = new VaultAccess({
      store,
      tabs: {
        addEventListener: own.addEventListener.bind(own),
        postMessage: (data: unknown) => {
          for (const { channel } of others()) {
            channel.dispatchEvent(new MessageEvent("message", { data }));
          }
        },
      },
      loadClient: loading ? loading.before("client", makeClient) : makeClient,
    });
    this.#tabs.push({ access, channel: own });
    return access;
  }
}
