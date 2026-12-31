import { afterAll, beforeAll, inject } from "vitest";
import { createTestHarness } from "wrangler";
import type { SavedSession, SessionStore } from "../src/vault-client/session";
import { VaultClient } from "../src/vault-client/vault-client";

/** Runs the built Worker with a new, empty database for the tests of the file. */
export function startServer(vars: Record<string, string> = {}) {
  const harness = createTestHarness({
    workers: [
      {
        configPath: inject("builtWorkerConfig"),
        // All the tests come from one address, and each registers an account.
        vars: { REGISTRATION: "allowlist", RATE_LIMIT_BURST: "1000", ...vars },
        secrets: { AUTH_SECRET: "a-secret-that-only-the-tests-know" },
      },
    ],
  });
  let url = "";

  beforeAll(async () => {
    url = (await harness.listen()).url.origin;
    await harness.getWorker<Env>().applyD1Migrations("DB");
  });
  afterAll(() => harness.close());

  return {
    url: () => url,
    /** What the server admin does; there is no request for it yet. */
    async allow(email: string) {
      const { DB } = await harness.getWorker<Env>().getEnv();
      await DB.prepare("INSERT INTO email_allowlist VALUES (?)").bind(email).run();
    },
    /** Runs SQL, one statement a line, as the workflows do with Wrangler. */
    async runSql(sql: string) {
      const { DB } = await harness.getWorker<Env>().getEnv();
      await DB.exec(sql);
    },
    /** How many rows each table has, by its name. */
    async countRows(): Promise<Record<string, number>> {
      const { DB } = await harness.getWorker<Env>().getEnv();
      const tables = await DB.prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'",
      ).all<{ name: string }>();
      const counts = tables.results.map(async ({ name }) => {
        const count = await DB.prepare(`SELECT count(*) AS n FROM "${name}"`).first<number>("n");
        return [name, count ?? 0] as const;
      });
      return Object.fromEntries(await Promise.all(counts));
    },
    /** Makes the server ask for a code at sign-in. Which one does not matter: nobody enters it. */
    async turnTotpOn(email: string) {
      const { DB } = await harness.getWorker<Env>().getEnv();
      await DB.prepare("UPDATE users SET totp_secret = 'sealed' WHERE email = ?").bind(email).run();
    },
  };
}

/** Keeps what the client saves, as the browser's storage would between two visits. */
export class MemoryStore implements SessionStore {
  saved: SavedSession | null = null;
  async load() {
    return this.saved;
  }
  async save(session: SavedSession) {
    this.saved = session;
  }
  async clear() {
    this.saved = null;
  }
}

const UNKNOWN_BROWSER = 14;

/** A client on a device of its own, unless told which. */
export const newClient = (
  serverUrl: string,
  {
    store = new MemoryStore(),
    deviceId = crypto.randomUUID(),
  }: { store?: SessionStore; deviceId?: string } = {},
) =>
  new VaultClient({
    serverUrl,
    store,
    device: { identifier: deviceId, name: "Test browser", type: UNKNOWN_BROWSER },
  });
