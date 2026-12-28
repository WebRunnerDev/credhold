/**
 * What makes the clients of a user download the vault again: they skip a sync while the revision
 * date is not later than their last one. Every write to something that sync returns must set this on
 * the user, in the same statement or in the same `batch` as the write itself:
 *
 *     database.update(users).set(revised()).where(eq(users.id, userId))
 */
export const revised = () => ({ revisedAt: new Date() });
