// npm run db:migrate                          -> the database in .dev.vars (the dev branch)
// npm run db:migrate -- .dev.vars.step-05     -> the database in that file
//
// The connection string is read from a git-ignored file, never from the
// command line, where it would stay in the terminal's history.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";
import { Client } from "pg";
import { applyMigrations } from "./apply-migrations.ts";

const root = path.join(import.meta.dirname, "..");
const envFile = process.argv[2] ?? ".dev.vars";
const connectionString = parseEnv(await readFile(path.join(root, envFile), "utf8")).DATABASE_URL;
if (!connectionString) throw new Error(`${envFile} has no DATABASE_URL. See .dev.vars.example.`);

const client = new Client({ connectionString });
client.on("error", (err) => console.error("Postgres connection dropped:", err.message));
await client.connect();
try {
  const applied = await applyMigrations(client, path.join(root, "db/migrations"));
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Nothing to apply. The database is up to date.");
} finally {
  await client.end();
}
