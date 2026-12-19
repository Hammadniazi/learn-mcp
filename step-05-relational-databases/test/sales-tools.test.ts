// The three sales tools, called over MCP with a real token, against a real
// Postgres. Alice's company has the demo sales. Bob's has one sale of its
// own. Carol's has nothing.
import { beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../scripts/seed-data";
import { readDb, withDb } from "../src/db";
import { QUESTION_NAMES } from "../src/questions";
import { callTool, makeUser, rpc, text, type TestUser } from "./helpers";

type Row = Record<string, string | number>;
const REVENUE = 1_481_870; // the spreadsheet's total, checked in normal-forms.test.ts

let alice: TestUser;
let bob: TestUser;
let carol: TestUser;

beforeAll(async () => {
  alice = await makeUser("Alice");
  bob = await makeUser("Bob");
  carol = await makeUser("Carol");
  await withDb(async (db) => {
    await seedCompany(db, alice.orgId);
    const ids = { customer: 1, category: 1, product: 1, order: 1 }; // the same IDs as Alice's rows
    await db.query("INSERT INTO customers VALUES ($1, $2, 'Bob Only Customer', 'only@bob.example', 'Skardu')", [bob.orgId, ids.customer]);
    await db.query("INSERT INTO categories VALUES ($1, $2, 'Bob Only Category')", [bob.orgId, ids.category]);
    await db.query("INSERT INTO products VALUES ($1, $2, $3, 'Bob Only Product', 7)", [bob.orgId, ids.product, ids.category]);
    await db.query("INSERT INTO orders VALUES ($1, $2, 'BOB-1', $3, '2026-11-05')", [bob.orgId, ids.order, ids.customer]);
    await db.query("INSERT INTO order_items VALUES ($1, $2, $3, 3, 7)", [bob.orgId, ids.order, ids.product]);
  });
});

const ask = async (user: TestUser, args: Record<string, unknown>) => {
  const reply = await callTool(user, "answer_business_question", args);
  expect(reply.result?.isError, text(reply)).toBeFalsy();
  return reply.result!.structuredContent as { rows: Row[]; more: boolean };
};
const total = (rows: Row[], column: string) => rows.reduce((sum, row) => sum + Number(row[column]), 0);

describe("answer_business_question", () => {
  it.each(["monthly_revenue", "top_products", "top_customers", "revenue_by_category", "revenue_by_city", "average_order_value"])(
    "%s adds up to the full revenue",
    async (question) => {
      const { rows, more } = await ask(alice, { question, limit: 50 });
      expect(more).toBe(false);
      expect(total(rows, "revenue")).toBe(REVENUE);
    },
  );

  it("answers for one month only", async () => {
    const year = await ask(alice, { question: "monthly_revenue" });
    const november = await ask(alice, { question: "top_customers", from: "2026-11-01", to: "2026-11-30", limit: 50 });
    expect(year.rows).toHaveLength(12);
    expect(total(november.rows, "revenue")).toBe(year.rows.find((r) => r.month === "2026-11")?.revenue);
  });

  it("finds quiet customers, price changes, large orders and pairs", async () => {
    const quiet = await ask(alice, { question: "quiet_customers", from: "2026-06-01", limit: 50 });
    expect(quiet.rows).toContainEqual({ customer: "Gilgit Guest House", city: "Gilgit", last_order: "2026-03-17" });
    const prices = await ask(alice, { question: "price_changes" });
    expect(prices.rows).toContainEqual({ product: "Sunflower Oil 1L", lowest_price: 620, highest_price: 690, price_today: 690 });
    const largest = await ask(alice, { question: "largest_orders", limit: 3 });
    expect(largest).toMatchObject({ more: true });
    expect(largest.rows.map((r) => r.total)).toEqual([...largest.rows.map((r) => r.total)].sort((a, b) => Number(b) - Number(a)));
    const pairs = await ask(alice, { question: "bought_together", limit: 1 });
    expect(Number(pairs.rows[0].orders)).toBeGreaterThan(1);
  });

  it.each([
    [{ question: "DROP TABLE customers" }],
    [{ question: "top_products", limit: 51 }],
    [{ question: "top_products", from: "2026-11-01'; DELETE FROM orders; --" }],
    [{ question: "top_products", from: "2026-12-01", to: "2026-11-01" }],
  ])("refuses bad input %j", async (args) => {
    const reply = await callTool(alice, "answer_business_question", args);
    expect(reply.error ?? reply.result?.isError).toBeTruthy();
  });
});

describe("one company can't see another company's sales", () => {
  it.each(QUESTION_NAMES)("%s", async (question) => {
    const bobs = JSON.stringify((await ask(bob, { question, limit: 50 })).rows);
    expect(bobs).not.toMatch(/Karachi|Bilal|Rice|SO-/);
    const alices = JSON.stringify((await ask(alice, { question, limit: 50 })).rows);
    expect(alices).not.toMatch(/Bob Only|BOB-1|Skardu/);
    expect((await ask(carol, { question, limit: 50 })).rows).toEqual([]);
  });

  it("gives Bob exactly his own sale", async () => {
    expect((await ask(bob, { question: "top_customers" })).rows).toEqual([{ customer: "Bob Only Customer", city: "Skardu", revenue: 21, orders: 1 }]);
  });

  it("ignores a company ID slipped into the arguments", async () => {
    const reply = await callTool(carol, "answer_business_question", { question: "top_customers", org_id: alice.orgId, orgId: alice.orgId });
    expect(JSON.stringify(reply)).not.toContain("Karachi");
  });

  it("counts and compares only the caller's rows", async () => {
    const schema = (await callTool(bob, "describe_schema", {})).result!.structuredContent as { tables: { table: string; rows: number }[] };
    expect(schema.tables.find((t) => t.table === "public.customers")?.rows).toBe(1);
    expect(text(await callTool(bob, "compare_designs", { question: "customer_cities" }))).not.toMatch(/Bilal|Gilgit/);
    expect((await callTool(carol, "compare_designs", { question: "customer_cities" })).result?.isError).toBe(true);
  });
});

describe("describe_schema", () => {
  it("shows the six tables with their keys, and nothing else", async () => {
    const { tables } = (await callTool(alice, "describe_schema", {})).result!.structuredContent as {
      tables: { table: string; rows: number; primaryKey: string; foreignKeys: string[] }[];
    };
    expect(tables.map((t) => [t.table, t.rows])).toEqual([
      ["public.customers", 12],
      ["public.categories", 5],
      ["public.products", 13],
      ["public.orders", 109],
      ["public.order_items", 229],
      ["staging.flat_sales", 224],
    ]);
    const orders = tables.find((t) => t.table === "public.orders");
    expect(orders?.primaryKey).toBe("PRIMARY KEY (org_id, order_id)");
    expect(orders?.foreignKeys).toEqual(["FOREIGN KEY (org_id, customer_id) REFERENCES customers(org_id, customer_id)"]);
  });
});

describe("compare_designs", () => {
  it("shows why one customer has two cities", async () => {
    const reply = await callTool(alice, "compare_designs", { question: "customer_cities" });
    expect(reply.result!.structuredContent).toMatchObject({
      differences: [{ label: "Bilal Traders", flat: "Islamabad and Lahore", normalized: "Islamabad" }],
      sameCount: 11,
    });
    expect(text(reply)).toContain("Islamabad on 6 rows, Lahore on 22 rows");
  });

  it("finds all four kinds of problem, and the revenue the sheet can't add up", async () => {
    const result = (await callTool(alice, "compare_designs", { question: "revenue_by_product" })).result!.structuredContent as {
      differences: { flat: number; normalized: number }[];
      anomalies: { kind: string }[];
    };
    expect(new Set(result.anomalies.map((a) => a.kind))).toEqual(new Set(["update", "insert", "delete", "several_values_in_one_cell"]));
    for (const d of result.differences) expect(d.flat).toBeLessThan(d.normalized);
  });
});

describe("read-only", () => {
  it("marks the three sales tools read-only, and none takes SQL or a company", async () => {
    const reply = (await rpc(alice, "tools/list", {})) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean }; inputSchema: { properties?: object } }[] };
    };
    expect(reply.result.tools.map((t) => t.name).sort()).toEqual([
      "answer_business_question",
      "compare_designs",
      "describe_schema",
      "list_company_members",
    ]);
    for (const tool of reply.result.tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(Object.keys(tool.inputSchema.properties ?? {}).join()).not.toMatch(/sql|query|org|company/i);
    }
  });

  it("Postgres itself refuses a write inside readDb", async () => {
    await expect(readDb((db) => db.query("DELETE FROM order_items"))).rejects.toThrow("read-only transaction");
  });
});
