// The Worker's own connection code, run in the Workers runtime against a
// real (local, throwaway) Postgres.
import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

describe("withDb", () => {
  it("connects from the Worker and runs a parameterized query", async () => {
    const result = await withDb((db) => db.query<{ answer: number }>("SELECT $1::int + 1 AS answer", [41]));
    expect(result.rows).toEqual([{ answer: 42 }]);
  });

  it("passes a SQL error on and still closes the connection", async () => {
    let ended = false;
    await expect(
      withDb(async (db) => {
        db.on("end", () => (ended = true));
        await db.query("SELECT * FROM no_such_table");
      }),
    ).rejects.toThrow("no_such_table");
    expect(ended).toBe(true);
  });

  it("survives the server dropping the connection", async () => {
    // Without the error listener, this would be an unhandled error.
    await expect(withDb((db) => db.query("SELECT pg_terminate_backend(pg_backend_pid())"))).rejects.toThrow();
    const after = await withDb((db) => db.query<{ ok: number }>("SELECT 1 AS ok"));
    expect(after.rows).toEqual([{ ok: 1 }]);
  });
});
