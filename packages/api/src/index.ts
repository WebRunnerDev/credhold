import { z } from "zod";

/** Response of `GET /credhold/v1/health`. */
export const healthSchema = z.object({
  /** Id that Cloudflare gave to the deployed Worker version that answered. */
  versionId: z.string(),
  /** When the nightly jobs last ran; null on a server where they have not run yet. */
  lastNightlyRunAt: z.iso.datetime().nullable(),
});

export type Health = z.infer<typeof healthSchema>;
