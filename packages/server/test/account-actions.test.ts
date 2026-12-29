import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { CLIENT_HASH, messageOf, register, v2Registration } from "./accounts";
import { callApi, refresh, signIn, type Tokens } from "./sign-in";

beforeEach(async () => {
  await env.DB.exec("DELETE FROM users");
});

const BOB = "bob@example.com";
const PHONE = { deviceIdentifier: "0c2f5e0e-6f0b-4f0e-8a53-5d8f1f0a7a11", deviceType: "0" };
const confirmed = { masterPasswordHash: CLIENT_HASH };

const statusWith = async (sessionToken: string) =>
  (await callApi("/api/devices", sessionToken)).status;

const expectOver = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(401);
  const refreshed = await refresh(refresh_token);
  expect(refreshed.status).toBe(400);
  expect(await refreshed.json()).toMatchObject({ error: "invalid_grant" });
};

const expectAlive = async ({ access_token, refresh_token }: Tokens) => {
  expect(await statusWith(access_token)).toBe(200);
  expect((await refresh(refresh_token)).status).toBe(200);
};

const registerBob = () => register((token) => v2Registration(token, BOB));

describe("signing out everywhere", () => {
  const signOutEverywhere = (sessionToken: string, body: object = confirmed) =>
    callApi("/api/accounts/security-stamp", sessionToken, body);

  it("ends every session of the user, and none of another", async () => {
    await register();
    await registerBob();
    const [own, phone, bobs] = [
      await signIn(),
      await signIn(PHONE),
      await signIn({ username: BOB }),
    ];

    expect((await signOutEverywhere(own.access_token)).status).toBe(200);

    await expectOver(own);
    await expectOver(phone);
    await expectAlive(bobs);
    await expectAlive(await signIn());
  });

  it("gives the account another security stamp", async () => {
    await register();
    const stampOf = async (sessionToken: string) =>
      (
        await (
          await callApi("/api/accounts/profile", sessionToken)
        ).json<{ securityStamp: string }>()
      ).securityStamp;
    const { access_token } = await signIn();
    const before = await stampOf(access_token);

    await signOutEverywhere(access_token);

    expect(await stampOf((await signIn()).access_token)).not.toBe(before);
  });

  it.each([
    ["a wrong password", { masterPasswordHash: "d3Jvbmc=" }, "Invalid password"],
    ["a one-time code, which the server never sends,", { otp: "123456" }, "masterPasswordHash"],
  ])("is refused with %s, and no session ends", async (_, body, message) => {
    await register();
    const [own, phone] = [await signIn(), await signIn(PHONE)];

    const response = await signOutEverywhere(own.access_token, body);

    expect(response.status).toBe(400);
    expect(await messageOf(response)).toContain(message);
    await expectAlive(own);
    await expectAlive(phone);
  });
});
