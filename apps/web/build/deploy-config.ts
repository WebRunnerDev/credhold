import { readFile, writeFile } from "node:fs/promises";

interface Database {
  binding: string;
  database_name?: string;
  database_id?: string;
}

interface WranglerConfig {
  name?: string;
  d1_databases: Database[];
  [key: string]: unknown;
}

/**
 * The Wrangler config that deploys the finished build to one environment. The Cloudflare Vite
 * plugin fixes the environment at build time, and Wrangler ignores `--env` on its output, so the
 * settings of the environment are laid over that output instead: any top-level Wrangler key
 * replaces the built one, and databases are matched by binding.
 */
export function deployConfig(built: WranglerConfig, settings: WranglerConfig): WranglerConfig {
  // The built name would stay, and the deployment would land on another environment's Worker.
  if (!settings.name) throw new Error("The environment has no Worker name");

  const databases = built.d1_databases.map((database) => {
    const own = settings.d1_databases.find(({ binding }) => binding === database.binding);
    // Wrangler would create a new empty database for a binding that has no id.
    if (!own?.database_id) {
      throw new Error(`${settings.name}: the D1 binding ${database.binding} has no database_id`);
    }
    return { ...database, ...own };
  });
  return { ...built, ...settings, d1_databases: databases };
}

if (import.meta.main) {
  const environment = process.argv[2];
  if (!environment) throw new Error("Usage: bun run deploy:config <environment>");

  const web = new URL("../", import.meta.url);
  const read = async (path: string): Promise<WranglerConfig> =>
    JSON.parse(await readFile(new URL(path, web), "utf8"));
  const config = deployConfig(
    await read("dist/server/wrangler.json"),
    await read(`environments/${environment}.json`),
  );
  // Next to the built config, because the paths in it are relative to its folder.
  await writeFile(
    new URL(`dist/server/wrangler.${environment}.json`, web),
    JSON.stringify(config, null, 2),
  );
}
