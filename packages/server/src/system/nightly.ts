import { eq, lte } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { attempts, jobRuns } from "../db/schema";
import { deleteExpiredTrash } from "../vault/trash-expiry";

const JOB = "nightly";

/** Runs the nightly jobs, and records that they ran. */
export async function runNightlyJobs(db: D1Database, startedAt: Date): Promise<void> {
  await drizzle(db).delete(attempts).where(lte(attempts.forgottenAt, startedAt));
  await deleteExpiredTrash(db, startedAt);
  await drizzle(db)
    .insert(jobRuns)
    .values({ job: JOB, lastRunAt: startedAt })
    .onConflictDoUpdate({ target: jobRuns.job, set: { lastRunAt: startedAt } });
}

export async function lastNightlyRun(db: D1Database): Promise<Date | null> {
  const row = await drizzle(db)
    .select({ lastRunAt: jobRuns.lastRunAt })
    .from(jobRuns)
    .where(eq(jobRuns.job, JOB))
    .get();
  return row?.lastRunAt ?? null;
}
