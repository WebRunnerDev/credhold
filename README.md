# Credhold

A password and secrets server for Cloudflare Workers, compatible with Bitwarden clients, with its
own web vault and a CLI for developers and AI agents.

**Status: early.** What works today: one Worker that serves the shell of the web, in Russian and
English, and answers the server paths; a database; a log of the paths that clients asked for and the
server does not have; and the checks below. By the Bitwarden protocol the server does registration,
sign-in with the master password or the API key, sessions, TOTP, sync, records (create, read,
change, import, archive, trash, delete for good) and folders, and with the account: the profile, a
change of the email, the master password or the KDF, a rotation of the keys, signing out on one
device or on all, showing and replacing the API key, and deletion. Of all this the web has
registration, sign-in, unlock and lock, the list of records with search and a view of each one, and a
form that creates and edits logins and notes, with a password generator.

## Layout

| Path | What it is |
| --- | --- |
| `apps/web` | The Worker: web vault pages (TanStack Start) and, from `packages/server`, the server, one deployment |
| `apps/cli` | The `credhold` CLI (placeholder) |
| `packages/server` | The server (Hono), its database schema and migrations; [where new code goes](AGENTS.md#server-code) |
| `packages/design` | The values of `DESIGN.md` as a Tailwind theme, the fonts, and the check that code keeps to them |
| `packages/api` | Schemas and types of the Credhold API |
| `packages/crypto` | The only place allowed to use the vault encryption SDK; it creates and opens accounts, encrypts records and folders, and makes and scores passwords |
| `packages/sdk-live-tests` | Runs the live tests of the Bitwarden SDK against a server by its address, see [below](#tests-of-the-bitwarden-sdk) |

Domain terms are in [`CONTEXT.md`](CONTEXT.md), design decisions in [`docs/adr`](docs/adr) (both in
Russian).

## Development

You need [Bun](https://bun.sh) 1.5 and Node.js 22.19 or later. Everything runs locally, no
Cloudflare account is needed.

```sh
bun install
echo "AUTH_SECRET=$(openssl rand -base64 32)" >> apps/web/.dev.vars   # once, see "The server secret"
bun run --cwd apps/web db:migrate:local   # create the local database
bun run dev                               # http://localhost:5173
```

Run these before pushing:

```sh
bun run typecheck
bun run lint        # also checks formatting and what may import the server; lint:fix applies the fixes
bun run design:check  # fails on a color, size, font or effect that DESIGN.md does not have
bun run test        # two workers by default
bun run build       # also fails if server code imports packages/crypto
```

CI runs the same five commands in every pull request, then a dry run of the deployment.

After changing `DESIGN.md`, run `bun run design:theme` and commit the new
`packages/design/src/theme.css`. Never edit that file by hand. The page `/design` shows the controls
in both modes. A value that has to stay outside `DESIGN.md` needs a comment with the reason on the
line before it: `// design-check-ignore-next-line size-value: the width of the QR code`. The check
uses a copy of the tool of the
[zero-slop-design](https://github.com/zero-slop-design/zero-slop-design-plugin) plugin, version 0.2.1, in
`tools/zero-slop-design`. Replace the copy when the plugin changes.

To try the production bundle locally, run `bun run build`, then `bun run --cwd apps/web preview`.

After changing `packages/server/src/db/schema.ts`, run `bun run --cwd packages/server db:generate`
and commit the new migration. Migrations only ever add; never edit one that is already merged.

## The server secret

`AUTH_SECRET` is a random string of at least 32 characters. The keys that sign session tokens and
encrypt TOTP secrets, recovery codes and API keys come from it, and the one that hides who is in the
table of counted attempts. There is no default: without it, or with a shorter one, the server refuses
every sign-in and registration with an internal error and names `AUTH_SECRET` in the console. It is a
Worker secret and not a row in the database, so that a stolen backup is not enough to forge a token
or to make TOTP codes. Keep a copy of it outside Cloudflare, apart from the backups: without it
nobody can sign in with a TOTP code. Locally it is in `apps/web/.dev.vars`. On staging, set it once,
before the first deployment that needs it:

```sh
cd apps/web
openssl rand -base64 32 | bun run wrangler secret put AUTH_SECRET --name credhold-staging
```

A new value makes every session token invalid, but it does not end the sessions: a refresh token does
not depend on the secret, so whoever has one, a thief included, still gets a new session token for it.
To end every session of every account, replace the security stamps and remove the devices. Session
tokens and refresh tokens then stop working at once, and everyone has to sign in again. API keys stay
good, as they do when a user signs out everywhere or changes the master password; to make them stop
working too, add `api_key = NULL, api_key_hash = NULL` to the update. On staging:

```sh
cd apps/web
bun run deploy:config staging   # after a build
bun run wrangler d1 execute DB --remote --config dist/server/wrangler.staging.json \
  --command "UPDATE users SET security_stamp = lower(hex(randomblob(16))); DELETE FROM devices"
```

If the secret itself has leaked, set a new one first, then end the sessions.

A new value also makes the stored TOTP secrets unreadable, so an account with TOTP can no longer sign
in with a code: the server answers with an internal error and names `AUTH_SECRET` in the console. Such
a user signs in with the recovery code, which still works and turns TOTP off, and then turns it on
again.

The recovery codes of accounts without TOTP become unreadable too, and the server answers with an
internal error when such a user asks for theirs, even after turning TOTP on again. So always clear
them right after changing the secret; the user gets a new one on turning TOTP on. On staging:

```sh
cd apps/web
bun run deploy:config staging   # after a build
bun run wrangler d1 execute DB --remote --config dist/server/wrangler.staging.json \
  --command "UPDATE users SET recovery_code = NULL, recovery_code_hash = NULL WHERE totp_secret IS NULL"
```

API keys still sign in after the change, but the server answers with an internal error when a user asks
to see theirs, until the user replaces it with a new one.

For a user with TOTP who has no recovery code at hand, turn TOTP off by hand:

```sh
cd apps/web
bun run deploy:config staging   # after a build
bun run wrangler d1 execute DB --remote --config dist/server/wrangler.staging.json \
  --command "UPDATE users SET totp_secret = NULL, recovery_code = NULL, recovery_code_hash = NULL WHERE email = 'alice@example.com'"
```

## Registration

The variable `REGISTRATION` says who may register: `open` means anyone, and anything else, or no
variable at all, means only the addresses in the D1 table `email_allowlist`. A server sets it under
`vars` in its file in `apps/web/environments`; locally, put `REGISTRATION=open` into
`apps/web/.dev.vars`. The list has no page yet, so addresses are added by hand, in lowercase. On
staging:

```sh
cd apps/web
bun run deploy:config staging   # after a build
bun run wrangler d1 execute DB --remote --config dist/server/wrangler.staging.json \
  --command "INSERT INTO email_allowlist (email) VALUES ('alice@example.com')"
```

The page is `/register`. It takes a master password of at least 12 characters with a zxcvbn score of 3
or 4, which the browser works out by itself: the server never sees the password and cannot check it.

No email is sent: the first step of registration returns the token at once.

A change of the email follows the same rule for the new address. The official web vault asks for a code
from an email that never comes: any code will do. The old address stays on the allowlist.

## Limit on attempts

Wrong passwords, TOTP codes and recovery codes are counted by address and by email, at sign-in and
wherever a signed-in user confirms the master password. Two variables set the limit, under `vars` as
`REGISTRATION` is; the defaults are those of Vaultwarden:

| Variable | Default | What it is |
| --- | --- | --- |
| `RATE_LIMIT_BURST` | 10 | How many attempts may come at once |
| `RATE_LIMIT_SECONDS` | 60 | How long it takes to get one of them back |

- An address that has used up its attempts is refused, whatever the email.
- An email that has used up its attempts is never locked: each address may then be wrong about it once
  per period, so its owner still signs in from an address that has not been.
- Registration has the same limit by address, counted apart, and there every request to its first and
  last step counts.

Signing in with an API key is not limited: the key is 160 random bits, which cannot be guessed, and a
script with an old key would use up the attempts of its owner's address.

An IPv6 address counts as its /64 network. The address comes from the header `CF-Connecting-IP`, so do
not turn on the "Remove visitor IP headers" transform: all users would share one limit. The D1 table
`attempts` holds only keyed hashes of addresses and emails, and the nightly job deletes old rows.

## Trash

The nightly job deletes for good the records that have been in the trash for 30 days, as bitwarden.com
does and as the official apps tell the user.

## Unknown path log

A request for a server path that does not exist is recorded in the D1 table `unknown_paths`: path,
method, client name and version, and when it was last seen, to the hour. This is how we learn what a
new release of an official client needs. Bodies, query strings and other headers are never recorded,
and everything in a path that is not a plain lowercase word (ids, emails, site names) becomes `*`.
The table holds at most 1000 rows: when it is full, a new request replaces the least recently seen
one. To read it on staging:

```sh
cd apps/web
bun run deploy:config staging   # after a build
bun run wrangler d1 execute DB --remote --config dist/server/wrangler.staging.json \
  --command "SELECT * FROM unknown_paths ORDER BY last_seen_at DESC"
```

## Tests of the Bitwarden SDK

The [`SDK live tests`](.github/workflows/sdk-live-tests.yml) workflow runs the tests that the Bitwarden
SDK has for real servers (`*.live.test.ts` in `e2e/wasm` of
[sdk-internal](https://github.com/bitwarden/sdk-internal)). Start it by hand with the address of a
server, or with `vaultwarden` to test one that it starts itself. Another workflow can call it, and an
empty address fails the run.

- The tests come from the commit that the SDK pinned in `packages/crypto` was built from. The run fails
  if the two differ.
- The accounts are the test vectors of the same commit, with a master password. Each one is registered
  under a new email, and its vault is imported. Attachments and Sends are not: an import has none.
- **The accounts stay on the server, and their passwords are public.** Never give it the address of a
  server with real data.
- The emails are `sdk-tests-<tag>-<vector>@example.com`. The tag is random unless `account_tag` sets
  it, which lets you add the emails to an allowlist first.
- **A tag works once per server**: the accounts stay, so their emails are taken, and a second run or a
  re-run of a failed job with the same tag fails. A calling workflow can pass
  `${{ github.run_id }}-${{ github.run_attempt }}`, which is new each time.
- The server must take registrations without a confirmation by mail, and 15 sign-ins in half a minute.
- The run makes 12 requests to register, more than the default [limit](#limit-on-attempts) lets through
  at once. When Credhold refuses one, the runner waits as long as the server says, so against a server
  with that limit a run takes a few minutes longer.

To run it without the workflow, start it with `SERVER_URL` and with `SDK_CHECKOUT`, the full path of a
checkout of `sdk-internal` at that commit: `bun run --cwd packages/sdk-live-tests start`.

## Checks of staging

After every deployment to staging, [`staging-checks.yml`](.github/workflows/staging-checks.yml) checks
it from outside, as a part of the same run of `Deploy`. A failed check fails that run, and the log of
its job says what went wrong. The new version stays deployed. The next deployment waits for the checks
to end.

- **`bw-cli`**: the Credhold client registers an account, and the official `bw` CLI signs in, syncs,
  creates a folder and a record, edits the record, deletes both and signs out. After each write the
  Credhold client looks at whether the server really has it. The version of `bw` and the digest of its
  release are in the workflow.
- **`web-browser`**: a real Chromium takes our web through its main path. A visitor registers, signs in,
  locks and unlocks the vault and creates a login, which has to be there after a reload and an unlock.
  The check also fails if the home page or the licenses page requests the WASM of the encryption, signed
  out or signed in, or if the vault page does not. It keeps no trace, video or screenshot, which would
  hold the master password. `playwright-core` in `apps/web/package.json` decides the version of Chromium.
- **`sdk-live-tests`**: the [tests of the Bitwarden SDK](#tests-of-the-bitwarden-sdk).

The emails of the test accounts are `<check>-staging-<run id>-<attempt>-<name>@example.com`. The
workflow puts them on the email allowlist before the checks, and afterwards removes them with their
accounts, also when a check has failed. Before it adds new ones it removes what a cancelled run may have
left. Other emails are never touched, and neither is another environment: the database is always that of
`environments/staging.json`.

To repeat failed checks, choose "Re-run all jobs", which also deploys that commit again. "Re-run failed
jobs" fails: the test accounts are off the allowlist by then.

A new check that needs an account adds the beginning of its emails to `CHECKS` in
[`test-accounts.ts`](apps/web/staging-checks/test-accounts.ts) and its emails to the command `allow`
there, and its job to the `needs` of `remove-accounts`.

To run the `bw` check against another server, give it the full path of the program. `bw` takes only an
`https` address, and the email `bw-tests-<tag>-cli@example.com` must be allowed to register. The account
stays there:

```sh
SERVER_URL=https://vault.example.com BW=/path/to/bw ACCOUNT_TAG=mine \
  bun apps/web/staging-checks/bw-cli.ts
```

The browser check takes any address, and the email `web-tests-<tag>-browser@example.com`. It needs its
Chromium once: `bun run playwright-core install --no-shell chromium` in `apps/web`.

```sh
SERVER_URL=https://vault.example.com ACCOUNT_TAG=mine \
  bun apps/web/staging-checks/web-browser.ts
```

## Deployment

Every merge into `main` is built once and deployed to the environments listed in
[`deploy.yml`](.github/workflows/deploy.yml), today only `staging`: migrations first, then the new
Worker version, then a check that this version answers `/credhold/v1/health`. A failed step stops the
rest, so a failed migration leaves the old version running. Staging is then
[checked with real clients](#checks-of-staging); no other environment is.

An environment is a file in `apps/web/environments`: Wrangler settings laid over the build, with at
least the Worker name and its D1 databases. To add one, create its database, add the file, set
`AUTH_SECRET` for its Worker name (see [The server secret](#the-server-secret)) and put the name of the
file in the list in `deploy.yml`. The health check passes without the secret, but every sign-in then
fails. The workflow needs the repository secrets `CLOUDFLARE_API_TOKEN` (Workers and D1 rights) and
`CLOUDFLARE_ACCOUNT_ID`.

## License

[AGPL-3.0-only](LICENSE)
