// Takes the official `bw` CLI through the life of an account on the server at SERVER_URL. The
// Credhold client registers the account, and afterwards looks at whether what `bw` wrote is really
// there. How to use it: "Checks of staging" in the README.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordType } from "@credhold/crypto";
import { parseServerAddress } from "../../../packages/sdk-live-tests/src/address";
import { waitOutLimit } from "../../../packages/sdk-live-tests/src/attempt-limit";
import type { SavedSession } from "../src/vault-client/session";
import { VaultClient } from "../src/vault-client/vault-client";
import { bwEmail } from "./test-accounts";

const UNKNOWN_BROWSER = 14;

/** Never printed, whatever fails. */
const secrets: string[] = [];
const newSecret = () => {
  const secret = randomBytes(24).toString("base64url");
  secrets.push(secret);
  return secret;
};
const withoutSecrets = (text: string) =>
  secrets.reduce((clean, secret) => clean.replaceAll(secret, "***"), text);

function newVaultClient(serverUrl: string): VaultClient {
  let saved: SavedSession | null = null;
  return new VaultClient({
    serverUrl,
    device: { identifier: randomUUID(), name: "Staging check", type: UNKNOWN_BROWSER },
    store: {
      load: async () => saved,
      save: async (session) => {
        saved = session;
      },
      clear: async () => {
        saved = null;
      },
    },
  });
}

/** Runs `bw` with a data folder of its own, and fails with what it said if it fails. */
function newBw(program: string, dataFolder: string) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BITWARDENCLI_APPDATA_DIR: dataFolder,
    BW_NOINTERACTION: "true",
  };
  const run = (args: string[], input?: object): string => {
    const { status, signal, error, stdout, stderr } = spawnSync(program, args, {
      env,
      encoding: "utf8",
      timeout: 60_000,
      // As `bw encode` does. Not an argument, which every process on the machine could read.
      input: input && Buffer.from(JSON.stringify(input)).toString("base64"),
    });
    if (error || status !== 0) {
      // What `bw login` prints to stdout is the session key, which is not among the secrets yet.
      const printed = args[0] === "login" ? [stderr] : [stderr, stdout];
      // After a timeout there is an error and output, for a missing program an error alone.
      const said = printed.filter(Boolean).join("\n") || "it printed nothing to show";
      const end = error?.message ?? status ?? signal;
      throw new Error(`bw ${args.join(" ")} ended with ${end}: ${said}`);
    }
    return stdout.trim();
  };
  return {
    run,
    // biome-ignore lint/suspicious/noExplicitAny: the assertions check what is in it.
    json: (args: string[], input?: object): any => JSON.parse(run(args, input)),
    signIn(email: string, masterPassword: string) {
      env.BW_PASSWORD = masterPassword;
      const session = run(["login", email, "--passwordenv", "BW_PASSWORD", "--raw"]);
      delete env.BW_PASSWORD;
      assert.ok(session, "bw login gave no session key");
      secrets.push(session);
      env.BW_SESSION = session;
    },
  };
}

async function step<Result>(name: string, work: () => Result | Promise<Result>): Promise<Result> {
  const start = performance.now();
  try {
    const result = await work();
    console.log(`ok      ${name} (${((performance.now() - start) / 1000).toFixed(1)} s)`);
    return result;
  } catch (error) {
    console.log(`FAILED  ${name}`);
    throw error;
  }
}

async function scenario(server: string, email: string, bw: ReturnType<typeof newBw>) {
  const masterPassword = newSecret();
  const password = newSecret();
  const newPassword = newSecret();
  const vault = newVaultClient(server);

  await step("the vault client registers an account", async () => {
    await waitOutLimit(() => vault.register({ email, masterPassword }), 2);
    await vault.signIn({ email, masterPassword });
  });
  await step("bw signs in", () => {
    bw.run(["config", "server", server]);
    bw.signIn(email, masterPassword);
    const { status, userEmail } = bw.json(["status"]);
    assert.deepEqual({ status, userEmail }, { status: "unlocked", userEmail: email });
    assert.deepEqual(bw.json(["list", "items"]), []);
  });
  await step("bw syncs a record that another client has made", async () => {
    await vault.saveRecord({
      ...{ type: RecordType.Login, name: "From the web", favorite: false, reprompt: 0 },
      login: { username: "web", password },
    });
    // Without --force it compares the time of the server with that of this machine.
    bw.run(["sync", "--force"]);
    const [record, ...more] = bw.json(["list", "items"]);
    assert.equal(more.length, 0);
    assert.equal(record.name, "From the web");
    assert.equal(record.login.password, password);
  });

  const folderId: string = await step("bw creates a folder", async () => {
    const { id } = bw.json(["create", "folder"], { name: "Work" });
    const { folders } = await vault.sync();
    assert.deepEqual(
      folders.map((folder) => [folder.id, folder.name]),
      [[id, "Work"]],
    );
    return id;
  });
  const find = async (id: string) =>
    (await vault.sync()).records.find((record) => record.id === id);

  const id: string = await step("bw creates a record in the folder", async () => {
    const created = bw.json(["create", "item"], {
      ...{ type: RecordType.Login, name: "Mail", notes: "first", folderId },
      login: { username: "alice", password, uris: [{ uri: "https://mail.example.com" }] },
    });
    const record = await find(created.id);
    assert.equal(record?.name, "Mail");
    assert.equal(record.folderId, folderId);
    assert.equal(record.login?.username, "alice");
    assert.equal(record.login.password, password);
    return created.id;
  });
  await step("bw edits the record", async () => {
    const before = bw.json(["get", "item", id]);
    const login = { ...before.login, password: newPassword };
    bw.run(["edit", "item", id], { ...before, name: "Mail, edited", login });
    const record = await find(id);
    assert.equal(record?.name, "Mail, edited");
    assert.equal(record.notes, "first");
    assert.equal(record.login?.password, newPassword);
    bw.run(["sync", "--force"]);
    assert.equal(bw.run(["get", "password", id]), newPassword);
  });
  await step("bw moves the record to the trash", async () => {
    bw.run(["delete", "item", id]);
    assert.ok((await find(id))?.deletedDate, "The record is not in the trash");
  });
  await step("bw deletes the record for good", async () => {
    bw.run(["delete", "item", id, "--permanent"]);
    assert.equal(await find(id), undefined);
  });
  await step("bw deletes the folder", async () => {
    bw.run(["delete", "folder", folderId]);
    assert.deepEqual((await vault.sync()).folders, []);
  });
  await step("bw signs out", () => {
    bw.run(["logout"]);
    assert.equal(bw.json(["status"]).status, "unauthenticated");
  });
}

const dataFolder = mkdtempSync(join(tmpdir(), "bw-cli-"));
try {
  const server = parseServerAddress(process.env.SERVER_URL);
  const { BW, ACCOUNT_TAG } = process.env;
  if (!BW || !ACCOUNT_TAG)
    throw new Error("BW (the path of the program) and ACCOUNT_TAG are needed");
  const bw = newBw(BW, dataFolder);
  console.log(`bw ${bw.run(["--version"])} against ${server}`);
  await scenario(server, bwEmail(ACCOUNT_TAG), bw);
} catch (error) {
  // Not the error itself, whose fields would be printed as they are.
  console.error(
    withoutSecrets(error instanceof Error ? (error.stack ?? error.message) : `${error}`),
  );
  process.exitCode = 1;
} finally {
  rmSync(dataFolder, { recursive: true, force: true });
}
