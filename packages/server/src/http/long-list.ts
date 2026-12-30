import { z } from "zod";

/**
 * A list whose length is checked before its items: reading many tiny ones would take far more memory
 * than the body itself. `what` names the request in the message.
 */
export const listOf = <Schema extends z.ZodType>(item: Schema, max: number, what: string) =>
  z.array(z.unknown()).max(max, `${what} may have at most ${max} of them`).pipe(z.array(item));
