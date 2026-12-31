import { RecordType } from "@credhold/crypto";
import { expect, it } from "vitest";
import { emailFor } from "../../../packages/sdk-live-tests/src/account";
import { allowSql, bwEmail, removeSql } from "../staging-checks/test-accounts";
import { newClient, startServer } from "./server";

const server = startServer();
const masterPassword = "correct horse battery staple";

/** An account with something in every table that has rows of a user. */
async function fillAccount(email: string) {
  const client = newClient(server.url());
  await client.register({ email, masterPassword });
  await client.signIn({ email, masterPassword });
  await client.saveRecord({
    ...{ type: RecordType.Login, name: "Mail", login: {} },
    ...{ favorite: true, reprompt: 0 },
  });
  await server.runSql(
    `INSERT INTO folders SELECT 'of ' || id, id, '{"name":"2.x"}', 0 FROM users WHERE email = '${email}'`,
  );
}

const canSignIn = (email: string) =>
  newClient(server.url())
    .signIn({ email, masterPassword })
    .then(() => true)
    .catch(() => false);

it("lets the test accounts of a run in, then removes them with all that is theirs", async () => {
  // Somebody's own account, and one of a run of the SDK's tests that was started by hand.
  const others = ["alice@example.com", emailFor("mine", "v1-pbkdf2-password")];
  for (const email of others) {
    await server.allow(email);
    await fillAccount(email);
  }
  const before = await server.countRows();
  // Left by a run that was cancelled.
  const [leftover, ...current] = [
    bwEmail("staging-7-1"),
    bwEmail("staging-8-2"),
    emailFor("staging-8-2", "v2-argon2id-blob"),
  ];
  await server.runSql(allowSql([leftover]));
  await fillAccount(leftover);

  await server.runSql(allowSql(current));
  expect(await canSignIn(leftover)).toBe(false);
  for (const email of current) await fillAccount(email);
  const { attempts: _, ...filled } = await server.countRows();
  expect(filled).toMatchObject({ users: 4, devices: 4, records: 4, folders: 4 });
  expect(filled).toMatchObject({ record_preferences: 4, email_allowlist: 4 });

  await server.runSql(removeSql());
  // Counted attempts name nobody, and the nightly job deletes them.
  expect({ ...(await server.countRows()), attempts: 0 }).toEqual({ ...before, attempts: 0 });
  for (const email of others) expect(await canSignIn(email)).toBe(true);
  const again = newClient(server.url()).register({ email: leftover, masterPassword });
  await expect(again).rejects.toMatchObject({ code: "email-not-allowed" });
});

it("puts nothing on the allowlist that the removal would not find", () => {
  for (const email of ["alice@example.com", emailFor("mine", "v1"), bwEmail("staging-1-1'")]) {
    expect(() => allowSql([email])).toThrow("Not a test email");
  }
});
