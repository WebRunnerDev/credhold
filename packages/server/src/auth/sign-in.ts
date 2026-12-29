import type { Device } from "../db/schema";
import { checkApiKey } from "./api-key";
import { limitGuesses } from "./attempt-limit";
import { checkClientVersion } from "./client-version";
import { checkPassword } from "./passwords";
import { checkSecondFactor, type SecondFactor } from "./second-factor";
import { type ClientInfo, openSession } from "./sessions";

interface Signing {
  device: Pick<Device, "identifier" | "name" | "type">;
  client: ClientInfo;
  /** The header in which the official clients tell their version. */
  clientVersion: string | undefined;
}

interface SignIn extends Signing {
  email: string;
  /** What the client sends as the password. */
  clientHash: string;
  secondFactor: SecondFactor;
  /** Where the request came from. */
  address: string;
}

/** Signs in with the master password. Returns null if the client has to ask the user for a code. */
export const signIn = (env: Env, request: SignIn) =>
  limitGuesses(env, request, () => tryToSignIn(env, request));

async function tryToSignIn(
  env: Env,
  { email, clientHash, secondFactor, device, client, clientVersion }: SignIn,
) {
  const user = await checkPassword(env.DB, email, clientHash);
  // Only now, so that a stranger does not learn which accounts are v2.
  checkClientVersion(user.accountKeys, device.type, clientVersion);
  const passed = await checkSecondFactor(env, user, device.identifier, secondFactor);
  if (!passed) return null;
  const tokens = await openSession(env, user, device, client, passed);
  return { user, tokens, rememberToken: passed.rememberToken };
}

/**
 * Signs in with the API key, and without a code: the key is for scripts, which have nobody to ask. The
 * official server does not ask either.
 */
export async function signInWithApiKey(
  env: Env,
  { apiKey, device, client, clientVersion }: Signing & { apiKey: string },
) {
  const user = await checkApiKey(env.DB, client.clientId, apiKey);
  checkClientVersion(user.accountKeys, device.type, clientVersion);
  return { user, tokens: await openSession(env, user, device, client, { withApiKey: true }) };
}
