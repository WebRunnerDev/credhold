/** A refusal whose message the client shows to the user. */
export class ProtocolError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 404 | 413 = 400,
    /** Clients act on it, not only show the message: "invalid_grant" signs them out. */
    readonly code = "",
  ) {
    super(message);
  }
}
