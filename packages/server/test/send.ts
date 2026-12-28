import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import worker from "./worker";

let requests = 0;

/**
 * From an address of its own unless told which, so that the limit on attempts only shows in the tests
 * that are about it.
 */
const request = (path: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  requests += 1;
  const address = `10.${requests >> 16}.${(requests >> 8) & 255}.${requests & 255}`;
  if (!headers.has("CF-Connecting-IP")) headers.set("CF-Connecting-IP", address);
  return new Request(`https://vault.example.com${path}`, { ...init, headers });
};

/** Sends a request to the Worker's HTTP entry, the way a client reaches a deployed server. */
export const send = (path: string, init?: RequestInit) =>
  exports.default.fetch(request(path, init));

/**
 * The same, but returns once the work that outlives the answer is done, and can change the settings
 * of the environment for this request.
 */
export const sendAndSettle = async (
  path: string,
  init?: RequestInit,
  settings: Partial<Env> = {},
) => {
  const ctx = createExecutionContext();
  const incoming = request(path, init) as Parameters<typeof worker.fetch>[0];
  const response = await worker.fetch(incoming, { ...env, ...settings }, ctx);
  await waitOnExecutionContext(ctx);
  return response;
};
