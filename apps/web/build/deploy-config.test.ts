import { expect, it } from "vitest";
import { deployConfig } from "./deploy-config";

const built = {
  name: "credhold",
  main: "index.js",
  triggers: { crons: ["0 3 * * *"] },
  d1_databases: [
    { binding: "DB", database_name: "credhold", migrations_dir: "../../migrations" },
    { binding: "LOG", database_name: "log", migrations_dir: "../../log" },
  ],
};

it("lays the settings of an environment over the build and keeps the rest", () => {
  const settings = {
    name: "credhold-demo",
    vars: { OPEN_SIGN_UP: "true" },
    d1_databases: [
      { binding: "LOG", database_name: "demo-log", database_id: "id-log" },
      { binding: "DB", database_name: "demo", database_id: "id-db" },
    ],
  };

  expect(deployConfig(built, settings)).toEqual({
    name: "credhold-demo",
    main: "index.js",
    triggers: { crons: ["0 3 * * *"] },
    vars: { OPEN_SIGN_UP: "true" },
    d1_databases: [
      {
        binding: "DB",
        database_name: "demo",
        database_id: "id-db",
        migrations_dir: "../../migrations",
      },
      {
        binding: "LOG",
        database_name: "demo-log",
        database_id: "id-log",
        migrations_dir: "../../log",
      },
    ],
  });
});

it("refuses settings without a Worker name", () => {
  const settings = {
    d1_databases: [
      { binding: "DB", database_id: "id-db" },
      { binding: "LOG", database_id: "id-log" },
    ],
  };

  expect(() => deployConfig(built, settings)).toThrow("The environment has no Worker name");
});

it.each([
  ["is missing from the settings", []],
  ["has no id in the settings", [{ binding: "LOG", database_name: "demo-log" }]],
])("refuses a database that %s", (_, log) => {
  const settings = {
    name: "credhold-demo",
    d1_databases: [{ binding: "DB", database_name: "demo", database_id: "id-db" }, ...log],
  };

  expect(() => deployConfig(built, settings)).toThrow(
    "credhold-demo: the D1 binding LOG has no database_id",
  );
});
