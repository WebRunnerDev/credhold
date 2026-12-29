import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL, messageOf, register, v2Registration } from "./accounts";
import { sendAndSettle } from "./send";
import { callApi, DEVICE, refresh, signIn, type Tokens } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
  await register();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the known device check", () => {
  const ask = (email: string, identifier: string) =>
    sendAndSettle("/api/devices/knowndevice", {
      headers: { "X-Request-Email": email, "X-Device-Identifier": identifier },
    });
  const known = async (email: string, identifier = DEVICE) => {
    const response = await ask(email, identifier);
    expect(response.status).toBe(200);
    return response.json();
  };
  const unpadded = Buffer.from(EMAIL).toString("base64url");

  it("knows a device only after the user has signed in on it", async () => {
    expect(await known(unpadded)).toBe(false);

    await signIn();

    expect(await known(unpadded)).toBe(true);
    expect(await known(unpadded, "another-device")).toBe(false);
    expect(await known(Buffer.from("bob@example.com").toString("base64url"))).toBe(false);
  });

  it("reads the email with padding and as it was typed", async () => {
    await signIn();
    const typed = Buffer.from(" Alice@example.com").toString("base64url");

    expect(await known(`${unpadded}=`)).toBe(true);
    expect(await known(typed)).toBe(true);
  });

  it("is refused without its headers", async () => {
    const response = await sendAndSettle("/api/devices/knowndevice");

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBeTruthy();
  });
});

/** The database, where something else happens just before a request deletes rows. */
const withWorkBeforeDeletion = (work: () => Promise<void>) =>
  ({
    prepare: (query: string) => {
      const statement = env.DB.prepare(query);
      if (!/^delete/i.test(query)) return statement;
      return {
        bind: (...values: unknown[]) => ({
          raw: async () => {
            await work();
            return statement.bind(...values).raw();
          },
        }),
      };
    },
  }) as D1Database;

describe("signing a device out", () => {
  const OTHER = "6a0f5a0e-2f0b-4f0e-8a53-5d8f1f0a7a11";
  const signOut = (identifier: string, sessionToken: string) =>
    callApi(`/api/devices/${identifier}`, sessionToken, undefined, "DELETE");
  const isSignedIn = async ({ access_token, refresh_token }: Tokens) => {
    const statuses = [
      (await callApi("/api/devices", access_token)).status,
      (await refresh(refresh_token)).status,
    ];
    expect([
      [200, 200],
      [401, 400],
    ]).toContainEqual(statuses);
    return statuses[0] === 200;
  };

  it("ends its session at once, and no other", async () => {
    const own = await signIn();
    const other = await signIn({ deviceIdentifier: OTHER });

    const response = await signOut(DEVICE, own.access_token);

    expect(response.status).toBe(200);
    expect(await isSignedIn(own)).toBe(false);
    expect(await isSignedIn(other)).toBe(true);
  });

  it("leaves alone a session that has begun on the device while the request was under way", async () => {
    const before = await signIn();
    let after = before;
    const DB = withWorkBeforeDeletion(async () => {
      after = await signIn();
    });

    const response = await sendAndSettle(
      `/api/devices/${DEVICE}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${before.access_token}` } },
      { DB },
    );

    // The session that the request was about has ended, which is what it asked for.
    expect(response.status).toBe(200);
    expect(await isSignedIn(before)).toBe(false);
    expect(await isSignedIn(after)).toBe(true);
  });

  it("works from another device of the user", async () => {
    const own = await signIn();
    const other = await signIn({ deviceIdentifier: OTHER });

    expect((await signOut(OTHER, own.access_token)).status).toBe(200);

    expect(await isSignedIn(other)).toBe(false);
    expect(await isSignedIn(own)).toBe(true);
  });

  it("takes a device of another user for one that does not exist", async () => {
    const BOB = "bob@example.com";
    await register((token) => v2Registration(token, BOB));
    const alice = await signIn({ deviceIdentifier: OTHER });
    const bob = await signIn({ username: BOB });

    const answers = await Promise.all(
      [OTHER, "missing"].map(async (identifier) => {
        const response = await signOut(identifier, bob.access_token);
        return { status: response.status, message: await messageOf(response) };
      }),
    );

    expect(answers).toEqual(Array(2).fill({ status: 404, message: "Resource not found." }));
    expect(await isSignedIn(alice)).toBe(true);
  });
});

it("lists the devices of the user and of nobody else", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2027-01-10T12:00:00Z") });
  const { access_token, refresh_token } = await signIn();
  await env.DB.exec(
    "INSERT INTO users (id, email, name, master_password_hint, password_hash, password_salt, password_hash_algorithm, password_hash_iterations, master_password_unlock, account_keys, created_at, security_stamp, revised_at) SELECT 'bob', 'bob@example.com', name, master_password_hint, password_hash, password_salt, password_hash_algorithm, password_hash_iterations, master_password_unlock, account_keys, created_at, security_stamp, revised_at FROM users",
  );
  // The same machine, so the same identifier.
  await signIn({ username: "bob@example.com", deviceName: "of Bob" });
  vi.setSystemTime(Date.parse("2027-01-10T13:00:00Z"));
  await refresh(refresh_token);

  const response = await callApi("/api/devices", access_token);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    data: [
      {
        id: DEVICE,
        identifier: DEVICE,
        name: "linux",
        type: 25,
        creationDate: "2027-01-10T12:00:00.000Z",
        lastActivityDate: "2027-01-10T13:00:00.000Z",
        isTrusted: false,
        encryptedUserKey: null,
        encryptedPublicKey: null,
        devicePendingAuthRequest: null,
        object: "device",
      },
    ],
    continuationToken: null,
    object: "list",
  });
});
