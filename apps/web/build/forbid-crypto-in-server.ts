import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const CRYPTO_PACKAGE = fileURLToPath(new URL("../../../packages/crypto/", import.meta.url));

// Not startsWith: the Cloudflare plugin wraps the path of a WASM file in its own markers.
const isCrypto = (id: string) => id.includes(CRYPTO_PACKAGE) || /(^|\/)@bitwarden\//.test(id);

/**
 * Fails the build when the Worker's module graph reaches the crypto package or the Bitwarden SDK,
 * however long the import chain: the server decrypts nothing (ADR 0001). Pages are rendered in the
 * Worker too, so a page has to load the crypto package inside `createClientOnlyFn`.
 */
export function forbidCryptoInServer(): Plugin {
  return {
    name: "credhold:forbid-crypto-in-server",
    apply: "build",
    applyToEnvironment: (environment) => environment.name === "ssr",
    buildEnd(error) {
      if (error) return;
      const id = [...this.getModuleIds()].find(isCrypto);
      if (!id) return;

      const chain = [id];
      for (const module of chain) {
        const info = this.getModuleInfo(module);
        const importer = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])].find(
          (candidate) => !chain.includes(candidate),
        );
        if (importer) chain.push(importer);
      }
      this.error(
        `Server code must not import the crypto package (ADR 0001). Import chain:\n${chain
          .reverse()
          .map((module) => `  ${module}`)
          .join("\n")}\nIf a page needs it, load it inside createClientOnlyFn.`,
      );
    },
  };
}
