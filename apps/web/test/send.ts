import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import worker from "../src/worker";

const request = (path: string, init?: RequestInit) =>
  new Request(`https://vault.example.com${path}`, init);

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
