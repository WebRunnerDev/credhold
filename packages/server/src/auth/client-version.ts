import type { AccountKeys } from "../accounts/account-data";
import { ProtocolError } from "../http/protocol-error";

const MIN_V2_CLIENT = [2026, 10, 1];
const MIN_V2_DESKTOP_CLIENT = [2026, 10, 2];

/** Windows, macOS, Linux and UWP, in the DeviceType enum of the clients. */
const DESKTOPS = new Set([6, 7, 8, 16]);

const isOlder = (version: number[], than: number[]) => {
  const differing = than.findIndex((part, index) => version[index] !== part);
  return differing >= 0 && Number(version[differing]) < Number(than[differing]);
};

/**
 * Refuses a client that cannot open the keys of a v2 account: it would fail only after the sign-in.
 * A client that does not tell its version is let in, unlike in Vaultwarden: our own web and CLI and
 * other tools need not send the header of the official clients.
 */
export function checkClientVersion(
  keys: AccountKeys,
  deviceType: number,
  header: string | undefined,
) {
  if (keys.securityState?.securityVersion !== 2) return;
  const [, ...version] = header?.match(/^(\d+)\.(\d+)\.(\d+)/) ?? [];
  const minimum = DESKTOPS.has(deviceType) ? MIN_V2_DESKTOP_CLIENT : MIN_V2_CLIENT;
  if (version.length && isOlder(version.map(Number), minimum)) {
    throw new ProtocolError(
      "Please update your app to continue using Bitwarden",
      400,
      "invalid_client_version",
    );
  }
}
