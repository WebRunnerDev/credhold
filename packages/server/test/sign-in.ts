import { expect } from "vitest";
import { CLIENT_HASH, EMAIL } from "./accounts";
import { sendAndSettle } from "./send";

export const DEVICE = "b86d5dbd-52a3-4b84-9a3f-2f7d2c2f4d11";

export const askForTokens = (fields: Record<string, string>, headers?: Record<string, string>) =>
  sendAndSettle("/identity/connect/token", {
    method: "POST",
    headers,
    body: new URLSearchParams(fields),
  });

/** The form of bitwarden/clients, libs/common/src/auth/models/request/identity-token. */
export const passwordForm = {
  scope: "api offline_access",
  client_id: "cli",
  deviceType: "25",
  deviceIdentifier: DEVICE,
  deviceName: "linux",
  grant_type: "password",
  username: EMAIL,
  password: CLIENT_HASH,
};

export interface Tokens {
  access_token: string;
  refresh_token: string;
  [field: string]: unknown;
}

export const signIn = async (change: Partial<typeof passwordForm> = {}): Promise<Tokens> => {
  const response = await askForTokens({ ...passwordForm, ...change });
  expect(response.status).toBe(200);
  return response.json();
};

/** Reads the claims the way the clients do, without checking the signature. */
export const claimsOf = (sessionToken: string) =>
  JSON.parse(Buffer.from(sessionToken.split(".")[1] ?? "", "base64url").toString());

export const refresh = (refresh_token: string) =>
  askForTokens({ grant_type: "refresh_token", client_id: "cli", refresh_token });

export const callApi = (
  path: string,
  sessionToken: string,
  body?: object,
  method = body ? "POST" : "GET",
) =>
  sendAndSettle(path, {
    method,
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: body && JSON.stringify(body),
  });
