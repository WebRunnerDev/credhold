import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_HASH, messageOf, register, v2Registration } from "./accounts";
import {
  codeFor,
  disable,
  enable,
  getAuthenticator,
  getRecoveryCode,
  START,
  STEP,
  turnOn,
  wrongCode,
} from "./authenticator";
import { callApi, signIn } from "./sign-in";

let token: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  await env.DB.exec("DELETE FROM users");
  await register();
  token = (await signIn()).access_token;
});

afterEach(() => {
  vi.useRealTimers();
});

const providers = async () => (await callApi("/api/two-factor", token)).json();
const isOn = async () => {
  const profile = await (await callApi("/api/accounts/profile", token)).json<object>();
  const vault = await (await callApi("/api/sync", token)).json<{ profile: object }>();
  expect(vault.profile).toEqual(profile);
  return (profile as { twoFactorEnabled: boolean }).twoFactorEnabled;
};
const revisionDate = async () =>
  (await callApi("/api/accounts/revision-date", token)).json<number>();

describe("the secret", () => {
  it("is offered while TOTP is off, a new one each time, and changes nothing", async () => {
    const first = await getAuthenticator(token);
    const second = await getAuthenticator(token);

    expect(first).toEqual({
      authenticator: { enabled: false, key: expect.stringMatching(/^[A-Z2-7]{32}$/) },
      userVerificationToken: expect.any(String),
      object: "twoFactorAuthenticator",
    });
    expect(second.authenticator.key).not.toBe(first.authenticator.key);
    expect(await isOn()).toBe(false);
  });

  it("is that of the authenticator once TOTP is on", async () => {
    const key = await turnOn(token);

    expect((await getAuthenticator(token)).authenticator).toEqual({ enabled: true, key });
  });

  it.each(["get-authenticator", "get-recover"])(
    "is not given by %s without the master password",
    async (path) => {
      for (const body of [{ masterPasswordHash: "d3Jvbmc=" }, { otp: "123456" }, {}]) {
        const response = await callApi(`/api/two-factor/${path}`, token, body);

        expect(response.status).toBe(400);
        expect(await messageOf(response)).toBeTruthy();
      }
    },
  );

  it("and the recovery code lie in the database only encrypted", async () => {
    const key = await turnOn(token);
    const recoveryCode = await getRecoveryCode(token);

    const { results } = await env.DB.prepare("SELECT * FROM users").all();

    expect(JSON.stringify(results)).not.toContain(key);
    expect(JSON.stringify(results)).not.toContain(recoveryCode);
  });
});

describe("turning TOTP on", () => {
  it("takes the secret with a code of it, and every client learns of it", async () => {
    expect(await providers()).toEqual({ data: [], object: "list", continuationToken: null });
    const setup = await getAuthenticator(token);
    vi.setSystemTime(START + STEP);

    const response = await enable(token, setup);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      authenticator: { enabled: true, key: setup.authenticator.key },
      object: "twoFactorAuthenticatorUpdate",
    });
    expect(await providers()).toEqual({
      data: [{ enabled: true, type: 0, object: "twoFactorProvider" }],
      object: "list",
      continuationToken: null,
    });
    expect(await isOn()).toBe(true);
    expect(await revisionDate()).toBe(START + STEP);
  });

  it("is refused with a wrong code", async () => {
    const setup = await getAuthenticator(token);

    const response = await enable(token, setup, wrongCode(setup.authenticator.key));

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("Invalid TOTP code");
    expect(await isOn()).toBe(false);
  });

  it("is refused with a secret that the server did not offer to this user just now", async () => {
    const setup = await getAuthenticator(token);
    const another = await getAuthenticator(token);
    const BOB = "bob@example.com";
    await register((verification) => v2Registration(verification, BOB));
    const bobs = await getAuthenticator((await signIn({ username: BOB })).access_token);

    const refused = [
      { ...setup, authenticator: another.authenticator },
      { ...setup, userVerificationToken: "nonsense" },
      { ...setup, userVerificationToken: token },
      bobs,
    ];
    for (const wrong of refused) {
      const response = await enable(token, wrong);
      expect(response.status).toBe(400);
      expect(await messageOf(response)).toBe("User verification failed");
    }
    vi.setSystemTime(START + 31 * 60_000);
    expect((await enable(token, setup)).status).toBe(400);

    expect(await isOn()).toBe(false);
  });

  it("does not replace an authenticator that another window has just set up", async () => {
    const [first, second] = [await getAuthenticator(token), await getAuthenticator(token)];
    expect((await enable(token, first)).status).toBe(200);

    const response = await enable(token, second);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toBe("TOTP is already turned on");
    expect((await getAuthenticator(token)).authenticator.key).toBe(first.authenticator.key);
  });
});

describe("turning TOTP off", () => {
  it("needs the secret and the token that came with it", async () => {
    await turnOn(token);
    const { authenticator, userVerificationToken } = await getAuthenticator(token);
    const { key } = authenticator;
    const send = (body: object) => callApi("/api/two-factor/authenticator", token, body, "DELETE");

    expect((await send({ key, userVerificationToken: "nonsense" })).status).toBe(400);
    expect((await send({ key: "A".repeat(32), userVerificationToken })).status).toBe(400);
    expect((await send({ masterPasswordHash: CLIENT_HASH, type: 0 })).status).toBe(400);
    expect(await isOn()).toBe(true);

    vi.setSystemTime(START + STEP);
    expect((await send({ key, userVerificationToken })).status).toBe(200);
    expect(await isOn()).toBe(false);
    expect(await providers()).toMatchObject({ data: [] });
    expect(await revisionDate()).toBe(START + STEP);
  });

  it("is not done with a token of the authenticator before the current one", async () => {
    const old = await getAuthenticator(token);
    await enable(token, old);
    await disable(token);
    vi.setSystemTime(START + STEP);
    const key = await turnOn(token);

    const body = { key: old.authenticator.key, userVerificationToken: old.userVerificationToken };
    const response = await callApi("/api/two-factor/authenticator", token, body, "DELETE");

    expect(response.status).toBe(400);
    expect((await getAuthenticator(token)).authenticator).toEqual({ enabled: true, key });
  });
});

describe("the recovery code", () => {
  it("is there once TOTP has been turned on, and outlives its turning off", async () => {
    expect(await getRecoveryCode(token)).toBeNull();

    await turnOn(token);
    const code = await getRecoveryCode(token);
    expect(code).toMatch(/^[A-Z2-7]{32}$/);

    await disable(token);
    expect(await getRecoveryCode(token)).toBe(code);
    vi.setSystemTime(START + STEP);
    await turnOn(token);
    expect(await getRecoveryCode(token)).toBe(code);
  });
});

it("a failure to read the secret does not tell it, nor the code, in the console", async () => {
  const key = await turnOn(token);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    await env.DB.exec("UPDATE users SET totp_secret = 'AAAA'");
    const response = await callApi("/api/two-factor/get-authenticator", token, {
      masterPasswordHash: CLIENT_HASH,
    });

    expect(response.status).toBe(500);
    expect(await messageOf(response)).toBe("Internal server error");
    const logged = log.mock.calls.flat().map(String).join();
    expect(logged).toContain("AUTH_SECRET");
    expect(logged).not.toContain(key);
    expect(logged).not.toContain(codeFor(key));
  } finally {
    log.mockRestore();
  }
});
