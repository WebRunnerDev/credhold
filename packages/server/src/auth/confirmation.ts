import type { Context } from "hono";
import { z } from "zod";
import { readBody } from "../http/body";
import { clientAddress } from "../http/client-address";
import type { Confirmation } from "./passwords";

const confirmationRequest = z.object({ masterPasswordHash: z.string() });

/**
 * The master password that the user confirms an action with. Clients can send a one-time code in its
 * place, but only for an account without a master password, and there are none here.
 */
export async function readConfirmation(c: Context): Promise<Confirmation> {
  const { masterPasswordHash } = await readBody(c, confirmationRequest);
  return { clientHash: masterPasswordHash, address: clientAddress(c) };
}
