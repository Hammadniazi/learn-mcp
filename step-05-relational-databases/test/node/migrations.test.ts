// The migration runner, tested with small made-up migration files in a
// database of its own, so it can't disturb the other tests.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";
import { applyMigrations } from "../../scripts/apply-migrations";

const name = `learn_mcp_step_05_runner_${randomUUID().slice(0, 8)}`;
const testUrl = new URL(process.env.TEST_POSTGRES_SERVER!);
testUrl.pathname = `/${name}`;

let server: Client;
let db: Client;
let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "migrations-"));
  server = new Client({ connectionString: process.env.TEST_POSTGRES_SERVER });
  await server.connect();
  await server.query(`CREATE DATABASE "${name}"`);
  db = new Client({ connectionString: testUrl.href });
  await db.connect();
});

afterEach(async () => {
  await db.end();
  await server.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await server.end();
  await rm(folder, { recursive: true });
});

const write = (file: string, sql: string) => writeFile(path.join(folder, file), sql);

it("applies files in number order, and each one only once", async () => {
  await write("0002_add_row.sql", "INSERT INTO shop VALUES (1);");
  await write("0001_create_shop.sql", "CREATE TABLE shop (id int PRIMARY KEY);");
  expect(await applyMigrations(db, folder)).toEqual(["0001_create_shop.sql", "0002_add_row.sql"]);
  expect(await applyMigrations(db, folder)).toEqual([]);
  expect((await db.query("SELECT id FROM shop")).rows).toEqual([{ id: 1 }]);
});

it("rolls back a broken file completely, then applies it once it is fixed", async () => {
  await write("0001_shop.sql", "CREATE TABLE shop (id int); INSERT INTO nowhere VALUES (1);");
  await expect(applyMigrations(db, folder)).rejects.toThrow("0001_shop.sql failed");
  expect((await db.query("SELECT to_regclass('public.shop') AS shop")).rows).toEqual([{ shop: null }]);
  expect((await db.query("SELECT name FROM public.schema_migrations")).rows).toEqual([]);

  await write("0001_shop.sql", "CREATE TABLE shop (id int);");
  expect(await applyMigrations(db, folder)).toEqual(["0001_shop.sql"]);
});

it("refuses a file without a four-digit number", async () => {
  await write("shop.sql", "SELECT 1;");
  await expect(applyMigrations(db, folder)).rejects.toThrow("valid migration name");
});
