import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMAIL, messageOf, register } from "./accounts";
import { sendAndSettle } from "./send";
import { callApi, DEVICE, refresh, signIn } from "./sign-in";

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
