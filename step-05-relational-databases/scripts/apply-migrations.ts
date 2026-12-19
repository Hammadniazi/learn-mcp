// Applies the numbered SQL files in a folder, in order, once each.
// Used by `npm run db:migrate` and by the tests, so both build the same schema.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Client } from "pg";

const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/; // e.g. 0001_flat_sales.sql

/** Returns the names of the files it applied this time. */
export async function applyMigrations(client: Client, folder: string): Promise<string[]> {
  // One row per file that has run. The file name is the primary key, so the
  // database itself refuses to record the same migration twice.
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

  const sqlFiles = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  const badName = sqlFiles.find((name) => !MIGRATION_FILE.test(name));
  if (badName) throw new Error(`"${badName}" isn't a valid migration name. Use four digits, like 0001_flat_sales.sql.`);

  const applied: string[] = [];
  for (const name of sqlFiles) {
    const sql = await readFile(path.join(folder, name), "utf8");
    // The file and its record succeed or fail together, so a broken file
    // leaves nothing half done. Files must not contain BEGIN or COMMIT.
    await client.query("BEGIN");
    try {
      // If two people migrate at once, the second waits here, then sees the
      // first one's record and skips the file.
      await client.query("LOCK TABLE public.schema_migrations IN EXCLUSIVE MODE");
      const done = await client.query("SELECT 1 FROM public.schema_migrations WHERE name = $1", [name]);
      if (done.rowCount === 0) {
        await client.query(sql);
        await client.query("INSERT INTO public.schema_migrations (name) VALUES ($1)", [name]);
        applied.push(name);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(`Migration ${name} failed and was rolled back.`, { cause: err });
    }
  }
  return applied;
}
