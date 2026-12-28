import { vi } from "vitest";

/**
 * Holds back the next request for this path, or the server's answer to it, until `release`. The
 * request and the answer stay the real ones. Needs `vi.unstubAllGlobals` after the test.
 */
export function holdNext(path: string, what: "request" | "answer") {
  const send = globalThis.fetch;
  const reached = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let isTaken = false;
  const wait = () => {
    reached.resolve();
    return released.promise;
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (isTaken || new URL(url).pathname !== path) return send(url, init);
    isTaken = true;
    if (what === "request") await wait();
    const response = await send(url, init);
    if (what === "answer") await wait();
    return response;
  });
  return { reached: reached.promise, release: released.resolve };
}

/**
 * Starts a call while an earlier one is held back. If it does not wait for the earlier one, which
 * its first request gives away, lets it run to its end, so that it is sure to overtake.
 */
export async function startSecond<T>(call: () => Promise<T>, serverUrl: string) {
  const send = globalThis.fetch;
  let hasSent = false;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    hasSent = true;
    return send(url, init);
  });
  const result = call();
  // A round trip to the server takes longer than the way of a call to its first request.
  await send(serverUrl);
  if (hasSent) await result.catch(() => {});
  return { result };
}
