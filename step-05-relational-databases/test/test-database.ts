// Runs once, in Node, around the whole test run: makes an empty database on a
// local Postgres, applies our real migrations, and drops it at the end.
// Tests never touch Neon. Real Postgres, not a mock: a mock accepts wrong SQL.
import path from "node:path";
import { Client } from "pg";
import { applyMigrations } from "../scripts/apply-migrations.ts";

async function connect(connectionString: string): Promise<Client> {
  const client = new Client({ connectionString });
  client.on("error", (err) => console.error("Test Postgres connection dropped:", err.message));
  await client.connect();
  return client;
}

export async function setup() {
  // Both are set in vitest.config.ts. The name is new for every run.
  const testUrl = process.env.TEST_DATABASE_URL!;
  const serverUrl = process.env.TEST_POSTGRES_SERVER!;
  const name = new URL(testUrl).pathname.slice(1);

  const server = await connect(serverUrl);
  await server.query(`CREATE DATABASE "${name}"`);
  const drop = async () => {
    await server.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.end();
  };
  try {
    const db = await connect(testUrl);
    try {
      await applyMigrations(db, path.join(import.meta.dirname, "../db/migrations"));
    } finally {
      await db.end();
    }
  } catch (err) {
    await drop();
    throw err;
  }
  return drop;
}
