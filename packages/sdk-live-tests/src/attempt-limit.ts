import { setTimeout as sleep } from "node:timers/promises";

/**
 * Enough for a few refusals in a row. It bounds one call, not a run: a run makes many calls and goes on
 * after one that failed, so if the server never lets it in, its job can time out first.
 */
const MAX_WAITS = 5;

/**
 * Does the work, again if need be, until the server's limit on attempts lets it through. Credhold
 * counts every registration against the address it comes from, and a run needs more of them than may
 * come at once ("Limit on attempts" in the README). Only for work that is safe to repeat.
 *
 * `requests` is how many limited requests the work makes. The server gives back one attempt per
 * period, so after a shorter wait the first request would use up what the next one needs, every time.
 */
export async function waitOutLimit<Result>(
  work: () => Promise<Result>,
  requests = 1,
): Promise<Result> {
  for (let waits = 0; ; waits++) {
    try {
      return await work();
    } catch (error) {
      const told = /Too many attempts\. Try again in (\d+) seconds/.exec(String(error));
      if (!told || waits === MAX_WAITS) throw error;
      const seconds = Number(told[1]) * requests;
      console.log(`The server limits attempts: waiting ${seconds} s`);
      await sleep(seconds * 1000);
    }
  }
}
