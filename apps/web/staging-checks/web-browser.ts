// Takes our web through its main path in a real browser, on the server at SERVER_URL: registration,
// unlock, a new login, and the same login after a reload. It also looks at which pages request the
// WASM of the encryption. How to use it: "Checks of staging" in the README.
import assert from "node:assert/strict";
import { RecordType } from "@credhold/crypto";
import {
  type BrowserContext,
  chromium,
  errors,
  type Locator,
  type Page,
  type Response,
} from "playwright-core";
import { parseServerAddress } from "../../../packages/sdk-live-tests/src/address";
import { waitOutLimit } from "../../../packages/sdk-live-tests/src/attempt-limit";
import * as text from "../src/i18n/en";
import { newSecret, runCheck, step } from "./check";
import { webEmail } from "./test-accounts";

/** The pages that anyone may read without an account. They must not cost a visitor 9 MB. */
const SHELL_PAGES = ["/", "/licenses"];
const RECORD = { name: "Mail", username: "alice" };

/**
 * How long a page of the shell is watched after its network has fallen silent. Silence alone proves
 * little: it is half a second without requests, and a page may ask for the WASM later than that.
 */
const WATCH_AFTER_SILENCE_MS = 2000;

const hasWasmName = (url: string) => new URL(url).pathname.endsWith(".wasm");
const isWasm = (response: Response) =>
  hasWasmName(response.url()) || Boolean(response.headers()["content-type"]?.includes("wasm"));

/** Opens an address and returns the WASM files that the page there requested. */
type WasmRequestedBy = (url: string) => Promise<string[]>;

function watchWasm(context: BrowserContext, page: Page): WasmRequestedBy {
  const requested = new Set<string>();
  // Of the context, which also sees the requests of a service worker.
  context.on("request", (request) => {
    if (hasWasmName(request.url())) requested.add(request.url());
  });
  context.on("response", (response) => {
    if (isWasm(response)) requested.add(response.url());
  });
  return async (url) => {
    requested.clear();
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(WATCH_AFTER_SILENCE_MS);
    return [...requested];
  };
}

/** Reloads the vault page and waits for its WASM, however long after the load it asks for it. */
async function reloadVault(page: Page) {
  // It never rejects: if the reload fails, nobody waits for it any more.
  const failure = page.waitForResponse(isWasm).then(
    () => null,
    (error: unknown) => error,
  );
  await page.reload();
  const error = await failure;
  if (error instanceof errors.TimeoutError) throw new Error("The vault page requested no WASM");
  if (error) throw error;
}

/** Waits for what the page shows after a success. Fails at once if it shows a failure instead. */
async function shown(page: Page, expected: Locator) {
  const alert = page.getByRole("alert");
  await expected.or(alert).first().waitFor();
  if (!(await expected.isVisible())) throw new Error(`The page says: ${await alert.innerText()}`);
}

async function register(page: Page, email: string, masterPassword: string) {
  const { registration } = text;
  await page.getByLabel(registration.email, { exact: true }).fill(email);
  await page.getByLabel(registration.masterPassword, { exact: true }).fill(masterPassword);
  await page.getByLabel(registration.repeatedPassword, { exact: true }).fill(masterPassword);
  await page.getByLabel(registration.confirmWarning).check();

  const refusals: Response[] = [];
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/identity/accounts/register/") && !response.ok())
      refusals.push(response);
  });
  const submit = async () => {
    // After a refusal the form still has what was entered, and this sends it again.
    await page.getByRole("button", { name: registration.create, exact: true }).click();
    try {
      await shown(page, page.getByRole("heading", { name: registration.created.title }));
    } catch (error) {
      // The page does not say how long to wait. The server does.
      const answer = await refusals.pop()?.text();
      const said = error instanceof Error ? error.message : `${error}`;
      throw new Error(answer ? `${said} The server's answer: ${answer}` : said);
    }
  };
  await waitOutLimit(submit, 2);
}

async function scenario(server: string, email: string, context: BrowserContext) {
  const { access, records, recordForm, vault } = text;
  const masterPassword = newSecret();
  const password = newSecret();
  const page = await context.newPage();
  // Every page asks the network itself, whatever the pages before it have loaded.
  const session = await context.newCDPSession(page);
  await session.send("Network.setCacheDisabled", { cacheDisabled: true });
  const wasmRequestedBy = watchWasm(context, page);
  const vaultIsOpen = page.getByRole("heading", { name: vault.allRecords });
  const vaultIsLocked = page.getByRole("heading", { name: access.locked.title });
  const row = page.getByRole("listitem").filter({ hasText: RECORD.name });

  const unlock = async () => {
    await page.getByLabel(access.masterPassword, { exact: true }).fill(masterPassword);
    await page.getByRole("button", { name: access.locked.unlock, exact: true }).click();
    await shown(page, vaultIsOpen);
  };

  const checkShell = async (visitor: string) => {
    // The home page is the last, and the registration begins on it.
    for (const path of SHELL_PAGES.toReversed()) {
      await step(`the page ${path} requests no WASM, ${visitor}`, async () => {
        const wasm = await wasmRequestedBy(server + path);
        assert.deepEqual(wasm, [], `The page ${path} of the shell requested WASM, ${visitor}`);
      });
    }
  };

  await checkShell("signed out");
  await step("a visitor registers", async () => {
    await page.getByRole("link", { name: text.registration.create, exact: true }).click();
    await register(page, email, masterPassword);
  });
  await step("the user signs in", async () => {
    await page.getByRole("link", { name: access.signIn, exact: true }).click();
    await page.getByLabel(access.email, { exact: true }).fill(email);
    await page.getByLabel(access.masterPassword, { exact: true }).fill(masterPassword);
    await page.getByRole("button", { name: access.signIn, exact: true }).click();
    await shown(page, vaultIsOpen);
  });
  await step("the user locks the vault and unlocks it", async () => {
    await page.getByRole("button", { name: access.lock, exact: true }).click();
    await shown(page, vaultIsLocked);
    await unlock();
  });
  await step("the user creates a login", async () => {
    await page.getByRole("button", { name: recordForm.createFirst }).click();
    await page.getByRole("menuitem", { name: records.types[RecordType.Login] }).click();
    await page.getByLabel(recordForm.name, { exact: true }).fill(RECORD.name);
    await page.getByLabel(records.fields.username, { exact: true }).fill(RECORD.username);
    await page.getByLabel(records.fields.password, { exact: true }).fill(password);
    await page.getByRole("button", { name: recordForm.save, exact: true }).click();
    // Said only after the server has taken the record.
    await shown(page, page.getByText(recordForm.created));
    await shown(page, row);
  });
  await step("the vault page requests the WASM after a reload", async () => {
    await reloadVault(page);
    assert.equal(new URL(page.url()).pathname, "/vault");
    await shown(page, vaultIsLocked);
  });
  await step("the login is there after the unlock", async () => {
    await unlock();
    // The list appears together with the heading.
    assert.equal(await row.count(), 1, "The record is not in the list after the reload");
    await row.getByRole("button").click();
    const view = page.getByRole("region", { name: records.record, exact: true });
    await view.getByRole("button", { name: records.show(records.fields.password) }).click();
    await view.getByText(RECORD.username, { exact: true }).waitFor();
    await view.getByText(password, { exact: true }).waitFor();
  });
  await checkShell("signed in");
}

await runCheck(async () => {
  const server = parseServerAddress(process.env.SERVER_URL);
  const { ACCOUNT_TAG } = process.env;
  if (!ACCOUNT_TAG) throw new Error("ACCOUNT_TAG is needed");
  // The whole Chromium, as users have it, and not the smaller headless build.
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    console.log(`Chromium ${browser.version()} against ${server}`);
    // Wide enough for the navigation of the vault to be on the page.
    const context = await browser.newContext({
      locale: "en-US",
      viewport: { width: 1280, height: 800 },
    });
    await scenario(server, webEmail(ACCOUNT_TAG), context);
  } finally {
    await browser.close();
  }
});
