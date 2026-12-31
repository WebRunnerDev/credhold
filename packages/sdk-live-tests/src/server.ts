import { type Kdf, KdfType, type Registration } from "@credhold/crypto";
import type { importRequest } from "./account";
import { waitOutLimit } from "./attempt-limit";

/** The first version of the official clients that servers let into a v2 account. */
export const CLIENT_VERSION = "2026.10.1";

/** The number of the device type `SDK`, which the suite signs in as. */
const SDK_DEVICE_TYPE = "21";

const headers = {
  Accept: "application/json",
  "Bitwarden-Client-Name": "web",
  "Bitwarden-Client-Version": CLIENT_VERSION,
  "Device-Type": SDK_DEVICE_TYPE,
};

/** The server answered a request with an error. */
export class RefusedError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** The fewest PBKDF2 iterations that servers let a new account have. */
const MIN_PBKDF2_ITERATIONS = 600_000;

/**
 * Only the text tells this refusal from the others with status 400, such as a rate limit or an email
 * that is taken or not on the allowlist. Credhold and Vaultwarden both name the iterations.
 */
export function isWeakKdfRefusal(error: unknown, kdf: Kdf): error is RefusedError {
  const weak = kdf.kdfType === KdfType.Pbkdf2 && kdf.iterations < MIN_PBKDF2_ITERATIONS;
  return (
    weak &&
    error instanceof RefusedError &&
    error.status === 400 &&
    /iterations/i.test(error.message)
  );
}

/** One short line of what a server answered, safe to print in a log and a table. */
export function oneLine(text: string): string {
  return text.replace(/[^\p{L}\p{N}\p{P}\p{S} ]|\|/gu, " ").slice(0, 300);
}

/** The message of an error in the protocol, or the start of whatever came instead. */
function errorText(body: string): string {
  try {
    const { errorModel, ErrorModel, message, error_description } = JSON.parse(body);
    const text = errorModel?.message ?? ErrorModel?.Message ?? message ?? error_description;
    if (typeof text === "string") return oneLine(text);
  } catch {
    // Not JSON.
  }
  return oneLine(body);
}

async function send(url: string, init: RequestInit): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000), ...init });
  const body = await response.text();
  if (!response.ok) {
    const { pathname } = new URL(url);
    throw new RefusedError(
      `${pathname} answered ${response.status}: ${errorText(body)}`,
      response.status,
    );
  }
  return body;
}

const postJson = (url: string, body: unknown, token?: string) =>
  send(url, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });

/** The ordinary registration of the web client, without a confirmation by mail. */
export async function register(server: string, registration: Registration): Promise<void> {
  const accounts = `${server}/identity/accounts/register`;
  const { email, accountKeys, ...rest } = registration;
  const answer = await waitOutLimit(() =>
    postJson(`${accounts}/send-verification-email`, {
      email,
      name: "SDK live tests",
      receiveMarketingEmails: false,
    }),
  );
  if (!answer) throw new RefusedError("The server confirms registration by mail");
  const { wrappedPrivateKey, publicKey } = accountKeys.publicKeyEncryptionKeyPair;
  const request = {
    ...rest,
    email,
    emailVerificationToken: JSON.parse(answer),
    // Clients send the keys of a v1 account under the older name.
    ...(accountKeys.signatureKeyPair
      ? {
          accountKeys: {
            ...accountKeys,
            userKeyEncryptedAccountPrivateKey: wrappedPrivateKey,
            accountPublicKey: publicKey,
          },
        }
      : { userAsymmetricKeys: { encryptedPrivateKey: wrappedPrivateKey, publicKey } }),
  };
  await waitOutLimit(() => postJson(`${accounts}/finish`, request));
}

/**
 * Signs in to the new account, imports the vault, and checks how many records, folders and records in
 * a folder have arrived. It does not compare their fields.
 */
export async function importVault(
  server: string,
  { email, masterPasswordAuthentication }: Registration,
  vault: ReturnType<typeof importRequest>,
): Promise<void> {
  const signedIn = await send(`${server}/identity/connect/token`, {
    method: "POST",
    headers,
    body: new URLSearchParams({
      grant_type: "password",
      username: email,
      password: masterPasswordAuthentication.masterPasswordAuthenticationHash,
      scope: "api offline_access",
      client_id: "web",
      deviceType: SDK_DEVICE_TYPE,
      deviceIdentifier: crypto.randomUUID(),
      deviceName: "SDK live tests",
    }),
  });
  const token: string = JSON.parse(signedIn).access_token;
  await postJson(`${server}/api/ciphers/import`, vault, token);

  const synced = JSON.parse(
    await send(`${server}/api/sync?excludeDomains=true`, {
      headers: { ...headers, Authorization: `Bearer ${token}` },
    }),
  );
  // The live tests look at the vault only after the import, so they would not notice a loss in it.
  const inFolder = synced.ciphers.filter(({ folderId }: { folderId?: string | null }) => folderId);
  const arrived = [synced.ciphers.length, synced.folders.length, inFolder.length];
  const sent = [vault.ciphers.length, vault.folders.length, vault.folderRelationships.length];
  if (arrived.join() !== sent.join()) {
    throw new Error(
      `Imported ${sent[0]} records, ${sent[1]} folders and ${sent[2]} records in a folder, got ${arrived[0]}, ${arrived[1]} and ${arrived[2]}`,
    );
  }
}
