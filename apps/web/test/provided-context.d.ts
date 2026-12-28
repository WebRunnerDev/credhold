import type { D1Migration } from "cloudflare:test";

declare module "vitest" {
  interface ProvidedContext {
    d1Migrations: D1Migration[];
    /** The Wrangler config of the Worker that e2e/build-worker.ts has built. */
    builtWorkerConfig: string;
  }
}
