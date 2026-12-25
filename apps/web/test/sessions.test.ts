import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revokeAllSessions, revokeSession } from "../src/server/sessions";
import { messageOf, register } from "./accounts";
import { sendAndSettle } from "./send";
import { askForTokens, callApi, claimsOf, DEVICE, refresh, signIn, type Tokens } from "./sign-in";

const START = Date.parse("2027-01-10T12:00:00Z");
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const PHONE = "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11";

const moveTo = (time: number) => vi.setSystemTime(time);

/** The cheapest request that needs a session. */
const statusWith = async (sessionToken: string) =>
  (await callApi("/api/devices", sessionToken)).status;

const expectSessionEnded = async (response: Response) => {
  expect(response.status).toBe(400);
  // Clients sign out on this code and on no other.
  expect(await response.json()).toMatchObject({ error: "invalid_grant", object: "error" });
};

const refreshed = async (token: string): Promise<Tokens> => {
  const response = await refresh(token);
  expect(response.status).toBe(200);
  return response.json();
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await register();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a session token", () => {
  it("works for two hours", async () => {
    const { access_token } = await signIn();

    moveTo(START + 2 * HOUR - 1000);
    expect(await statusWith(access_token)).toBe(200);
    moveTo(START + 2 * HOUR);
    expect(await statusWith(access_token)).toBe(401);
  });

  it("works when the machine that made it was a moment ahead", async () => {
    const { access_token } = await signIn();

    moveTo(START - 2000);
    expect(await statusWith(access_token)).toBe(200);
  });

  it("is needed, in the shape of errors that clients read", async () => {
    const response = await sendAndSettle("/api/devices");

    expect(response.status).toBe(401);
    expect(await messageOf(response)).toBe("Unauthorized");
  });

  it("is refused when anything in it was changed or it is signed with another secret", async () => {
    const { access_token } = await signIn();
    const [header = "", , signature = ""] = access_token.split(".");
    const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");
    const later = encode({ ...claimsOf(access_token), exp: START / 1000 + 9 * 3600 });
    const payload = access_token.split(".")[1];

    for (const forged of [
      `${header}.${later}.${signature}`,
      `${encode({ typ: "JWT", alg: "none" })}.${payload}.`,
      `${header}.${payload}.`,
      "nonsense",
    ]) {
      expect(await statusWith(forged)).toBe(401);
    }
    const elsewhere = await sendAndSettle(
      "/api/devices",
      { headers: { Authorization: `Bearer ${access_token}` } },
      { AUTH_SECRET: "another-secret-of-a-sufficient-length" },
    );
    expect(elsewhere.status).toBe(401);
  });
});

describe("a refresh token", () => {
  it("is exchanged for a new session token of the same session", async () => {
    const first = await signIn();
    moveTo(START + 3 * HOUR);

    const second = await refreshed(first.refresh_token);

    expect(second).toEqual({
      access_token: expect.any(String),
      refresh_token: first.refresh_token,
      expires_in: 7200,
      token_type: "Bearer",
      scope: "api offline_access",
    });
    const { nbf, exp, ...claims } = claimsOf(second.access_token);
    expect(claimsOf(first.access_token)).toMatchObject(claims);
    expect([nbf, exp]).toEqual([START / 1000 + 3 * 3600, START / 1000 + 5 * 3600]);
    expect(await statusWith(second.access_token)).toBe(200);
  });

  it("is read from a form with field names in PascalCase", async () => {
    const { refresh_token } = await signIn();

    const response = await askForTokens({
      GrantType: "refresh_token",
      ClientId: "cli",
      RefreshToken: refresh_token,
    });

    expect(response.status).toBe(200);
    const { access_token } = await response.json<Tokens>();
    expect(claimsOf(access_token).client_id).toBe("cli");
    expect(await statusWith(access_token)).toBe(200);
  });

  it.each([
    ["a computer", "25", 30],
    ["an unknown kind of device", "nonsense", 30],
    ["an Android phone", "0", 90],
    ["an iPhone", "1", 90],
    ["an iPhone that gives its name", "iOS", 90],
    ["an Android phone from the Amazon store", "15", 90],
  ])("of %s works for days counted from its last use", async (_, deviceType, days) => {
    const { refresh_token } = await signIn({ deviceType });

    moveTo(START + days * DAY - 1);
    await refreshed(refresh_token);
    moveTo(START + 2 * days * DAY - 2);
    await refreshed(refresh_token);
    moveTo(START + 3 * days * DAY - 2);
    await expectSessionEnded(await refresh(refresh_token));
  });

  it("is refused when the server never gave it", async () => {
    await signIn();

    await expectSessionEnded(await refresh("nonsense"));
  });

  it("is not in the database in a form that could be used", async () => {
    const { refresh_token } = await signIn();

    const rows = JSON.stringify((await env.DB.prepare("SELECT * FROM devices").all()).results);
    expect(rows).toContain(DEVICE);
    expect(rows).not.toContain(refresh_token);
    const { refresh_token_hash } = JSON.parse(rows)[0];
    await expectSessionEnded(await refresh(refresh_token_hash));
  });
});

const expectOver = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(401);
  await expectSessionEnded(await refresh(refresh_token));
};

const expectAlive = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(200);
  await refreshed(refresh_token);
};

describe("a session is over", () => {
  it("on one device once it is revoked, and goes on on the others", async () => {
    const computer = await signIn();
    const phone = await signIn({ deviceIdentifier: PHONE, deviceType: "0" });

    await revokeSession(env.DB, {
      userId: claimsOf(computer.access_token).sub,
      identifier: DEVICE,
    });

    await expectOver(computer);
    await expectAlive(phone);
    await expectAlive(await signIn());
    // The tokens from before stay refused after the device signs in again.
    await expectOver(computer);
  });

  it("on every device once all are revoked", async () => {
    const computer = await signIn();
    const phone = await signIn({ deviceIdentifier: PHONE, deviceType: "0" });

    await revokeAllSessions(env.DB, claimsOf(computer.access_token).sub);

    await expectOver(computer);
    await expectOver(phone);
    await expectAlive(await signIn());
  });

  it("once the security stamp changes, even if its device is still there", async () => {
    const tokens = await signIn();

    // What a password change does while a sign-in with the old password is under way.
    await env.DB.exec("UPDATE users SET security_stamp = 'changed'");

    await expectOver(tokens);
  });

  it("when the same device signs in again", async () => {
    const before = await signIn();
    const after = await signIn();

    await expectOver(before);
    await expectAlive(after);
  });
});

it("works for an account from before security stamps", async () => {
  await env.DB.exec("UPDATE users SET security_stamp = ''");

  await expectAlive(await signIn());
});
