import type { Device } from "../db/schema";
import { limitGuesses } from "./attempt-limit";
import { checkClientVersion } from "./client-version";
import { checkPassword } from "./passwords";
import { checkSecondFactor, type SecondFactor } from "./second-factor";
import { type ClientInfo, openSession } from "./sessions";

interface SignIn {
  email: string;
  /** What the client sends as the password. */
  clientHash: string;
  secondFactor: SecondFactor;
  device: Pick<Device, "identifier" | "name" | "type">;
  client: ClientInfo;
  /** The header in which the official clients tell their version. */
  clientVersion: string | undefined;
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
  const tokens = await openSession(env, user, device, client, passed.remembering);
  return { user, tokens, rememberToken: passed.rememberToken };
}
