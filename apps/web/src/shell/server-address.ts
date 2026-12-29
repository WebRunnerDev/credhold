import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";

/** The address that a client has to be told, the same in the page from the server and in the browser. */
export const serverAddress = createIsomorphicFn()
  .server(() => getRequestUrl().origin)
  .client(() => location.origin);
