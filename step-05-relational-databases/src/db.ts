// The one place this Worker connects to Neon, its business database.
import { env } from "cloudflare:workers";
import { Client } from "pg";

/**
 * Opens a connection, runs `work`, and always closes the connection.
 *
 * Why one connection per call and no shared client: a Worker can't use a
 * socket in one request that another request opened. Step 6 adds Hyperdrive,
 * which keeps connections warm so that opening one is cheap.
 */
export async function withDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({
    connectionString: env.DATABASE_URL,
    // Neon's free compute sleeps when idle and needs a moment to wake up.
    connectionTimeoutMillis: 10_000,
  });
  // If the connection drops, pg emits "error". With no listener, that would
  // crash the request as an unhandled error, so we log it instead. We log
  // only the message: never the client, which holds the password.
  db.on("error", (err) => console.error("Neon connection dropped:", err.message));
  try {
    await db.connect();
    return await work(db);
  } finally {
    // A failure to close must not hide the result or the real error.
    await db.end().catch((err: Error) => console.error("Closing the Neon connection failed:", err.message));
  }
}

/**
 * For tools that only read. Postgres itself refuses any write in here, so a
 * mistake in our SQL can't change data, and a slow query is stopped.
 */
export async function readDb<T>(work: (db: Client) => Promise<T>): Promise<T> {
  return withDb(async (db) => {
    await db.query("BEGIN READ ONLY");
    await db.query("SET LOCAL statement_timeout = '10s'");
    const result = await work(db);
    await db.query("COMMIT");
    return result; // after an error, closing the connection undoes the transaction
  });
}
