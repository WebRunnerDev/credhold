import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Device, devices, type User, users } from "../db/schema";

/** Whether the user with this email has signed in on the device. */
export async function isKnownDevice(
  db: D1Database,
  email: string,
  identifier: string,
): Promise<boolean> {
  const known = await drizzle(db)
    .select({ identifier: devices.identifier })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(and(eq(users.email, email), eq(devices.identifier, identifier)))
    .get();
  return known !== undefined;
}

export const listDevices = (db: D1Database, user: User): Promise<Device[]> =>
  drizzle(db).select().from(devices).where(eq(devices.userId, user.id)).all();
