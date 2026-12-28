import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { jobRuns } from "../db/schema";

const JOB = "nightly";

/** Runs the nightly jobs. There are none yet, so it only records that the schedule fired. */
export async function runNightlyJobs(db: D1Database, startedAt: Date): Promise<void> {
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
