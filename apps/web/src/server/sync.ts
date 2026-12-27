import { Hono } from "hono";
import { userDecryptionAnswer } from "./account-data";
import { profileAnswer } from "./accounts";
import globalDomains from "./global-domains.json";
import { signedIn } from "./sessions";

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

sync.get("/sync", signedIn, (c) => {
  const { user } = c.var.session;
  return c.json({
    profile: profileAnswer(user),
    // There is nothing to store these in yet.
    folders: [],
    ciphers: [],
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
