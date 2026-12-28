import { Hono } from "hono";
import { userDecryptionAnswer } from "../accounts/account-data";
import { profileAnswer } from "../accounts/accounts.routes";
import { signedIn } from "../auth/sessions";
import { folderAnswer } from "./folder-answer";
import { listFolders } from "./folders";
import globalDomains from "./global-domains.json";
import { recordAnswer } from "./record-answer";
import { listRecords } from "./records";

// The answers follow Vaultwarden 1.38.0 (src/api/core/ciphers.rs, src/api/core/mod.rs), and
// global-domains.json is its src/static/global_domains.json,
// https://github.com/dani-garcia/vaultwarden, licensed under AGPL-3.0.

/** Sites that share their logins. The lists are the same for everyone: nobody can change theirs. */
const domainsAnswer = {
  equivalentDomains: [],
  globalEquivalentDomains: globalDomains,
  object: "domains",
};

/** Everything a client keeps for work without a network, in one answer. */
export const sync = new Hono<{ Bindings: Env }>();

sync.get("/sync", signedIn, async (c) => {
  const { user } = c.var.session;
  const [folders, records] = await Promise.all([
    listFolders(c.env.DB, user),
    listRecords(c.env.DB, user),
  ]);
  return c.json({
    profile: profileAnswer(user),
    folders: folders.map(folderAnswer),
    ciphers: records.map(recordAnswer),
    // Organizations and Sends are not supported.
    collections: [],
    policies: [],
    policiesNew: [],
    sends: [],
    // Clients that do not fill forms in ask to leave them out.
    domains: c.req.query("excludeDomains") === "true" ? null : domainsAnswer,
    userDecryption: userDecryptionAnswer(user.masterPasswordUnlock),
    object: "sync",
  });
});

sync.get("/settings/domains", signedIn, (c) => c.json(domainsAnswer));
