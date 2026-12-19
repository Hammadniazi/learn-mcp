// Connects a script to the database named in a git-ignored file. The string
// is never read from the command line, where it would stay in the terminal's
// history.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";
import { Client } from "pg";

export const root = path.join(import.meta.dirname, "..");

export async function connect(envFile = ".dev.vars"): Promise<Client> {
  const connectionString = parseEnv(await readFile(path.join(root, envFile), "utf8")).DATABASE_URL;
  if (!connectionString) throw new Error(`${envFile} has no DATABASE_URL. See .dev.vars.example.`);
  const client = new Client({ connectionString });
  client.on("error", (err) => console.error("Postgres connection dropped:", err.message));
  await client.connect();
  return client;
}
