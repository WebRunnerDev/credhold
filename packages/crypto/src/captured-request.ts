// Some SDK functions compute what we need and send it to the server in one step, with no variant that
// only returns it. Every SDK client gets a made-up server address, and we take what it sends there.

const captures = new Map<string, (body: string) => void>();

/** An address that never resolves (RFC 2606), should a request escape after all. */
export const madeUpServer = () => `https://${crypto.randomUUID()}.invalid`;

/** The `fetch` of the SDK: hands the request to `captureRequest` and answers it with success. */
export async function fetchForSdk(request: Request): Promise<Response> {
  const capture = captures.get(new URL(request.url).origin);
  if (!capture) throw new Error("The SDK tried to send a request, but this package makes none");
  capture(await request.text());
  const response = Response.json({});
  // The SDK parses the address of the response, and a constructed one has none.
  Object.defineProperty(response, "url", { value: request.url });
  return response;
}

/** Runs a call of the SDK client with this made-up server and returns the body it wanted to send. */
export async function captureRequest(server: string, call: () => Promise<unknown>) {
  if (captures.has(server)) throw new Error("The previous call is still running");
  let body: string | undefined;
  captures.set(server, (sent) => {
    body = sent;
  });
  try {
    await call();
  } catch (error) {
    // Once the request is out, a failure only means that our empty answer was not enough.
    if (body === undefined) throw error;
  } finally {
    captures.delete(server);
  }
  if (body === undefined) throw new Error("The SDK sent no request");
  return body;
}
