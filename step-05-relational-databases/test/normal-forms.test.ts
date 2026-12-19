// Each normal form must fix its problem without losing or changing a sale.
import { describe, expect, it } from "vitest";
import { seedCompany } from "../scripts/seed-data";
import { withDb } from "../src/db";

const rows = async (sql: string) => (await withDb((db) => db.query(sql))).rows;

describe("1NF: staging.sales_1nf", () => {
  it("has one product per row", async () => {
    expect(await rows("SELECT count(*)::int AS messy FROM staging.sales_1nf WHERE concat(product_name, category) LIKE '%;%'")).toEqual([{ messy: 0 }]);
  });

  it("splits sheet row 3 into two rows, each with its own price and quantity", async () => {
    expect(await rows("SELECT product_name, category, unit_price, quantity FROM staging.sales_1nf WHERE order_no = 'SO-1002' ORDER BY product_name")).toEqual(
      expect.arrayContaining([
        { product_name: "Basmati Rice 5kg", category: "Grocery", unit_price: "1850.00", quantity: 12 },
        { product_name: "Laundry Powder 2kg", category: "Household", unit_price: "890.00", quantity: 20 },
      ]),
    );
  });

  it("keeps every sale and the exact revenue", async () => {
    // Worked out from the spreadsheet in TypeScript, not with the migration's own SQL.
    const sheet = await rows("SELECT unit_price, quantity FROM staging.flat_sales");
    let lines = 0;
    let revenue = 0;
    for (const row of sheet) {
      const quantities = row.quantity.split("; ").map(Number);
      row.unit_price.split("; ").forEach((price: string, i: number) => {
        lines += 1;
        revenue += Number(price) * quantities[i];
      });
    }
    expect(await rows("SELECT count(*)::int AS lines, sum(unit_price * quantity)::float8 AS revenue FROM staging.sales_1nf")).toEqual([{ lines, revenue }]);
  });
});

describe("2NF: orders, products and order items", () => {
  it("joins back to exactly the 1NF rows, so nothing was lost or changed", async () => {
    const columns = "org_id, order_no, product_name, order_date, customer_name, customer_email, customer_city, category, unit_price, quantity";
    const rebuilt = `SELECT ${columns} FROM staging.order_items_2nf
                     JOIN staging.orders_2nf USING (org_id, order_no)
                     JOIN staging.products_2nf USING (org_id, product_name)`;
    const original = `SELECT ${columns} FROM staging.sales_1nf`;
    expect(await rows(`(${rebuilt}) EXCEPT (${original})`)).toEqual([]);
    expect(await rows(`(${original}) EXCEPT (${rebuilt})`)).toEqual([]);
  });

  it("stores each product's category once", async () => {
    expect(await rows("SELECT category FROM staging.products_2nf WHERE product_name = 'Basmati Rice 5kg'")).toEqual([{ category: "Grocery" }]);
  });

  it("accepts a product with no orders (the insert anomaly is gone)", async () => {
    const added = await withDb(async (db) => {
      await db.query("BEGIN");
      const result = await db.query("INSERT INTO staging.products_2nf VALUES ('org_demo', 'Green Tea 250g', 'Beverages')");
      await db.query("ROLLBACK");
      return result.rowCount;
    });
    expect(added).toBe(1);
  });

  it("refuses a line for another company's order", async () => {
    await expect(rows("INSERT INTO staging.order_items_2nf VALUES ('org_other', 'SO-1002', 'Basmati Rice 5kg', 1850, 1)")).rejects.toThrow("foreign key");
  });

  it("still repeats the customer's city, which 3NF must fix", async () => {
    expect(await rows("SELECT DISTINCT customer_city FROM staging.orders_2nf WHERE customer_name = 'Bilal Traders' ORDER BY 1")).toEqual([
      { customer_city: "Islamabad" },
      { customer_city: "Lahore" },
    ]);
  });
});

describe("3NF: the final tables", () => {
  it("joins back to every sale, with the same price and quantity", async () => {
    const rebuilt = `SELECT i.org_id, o.order_no, p.name, o.order_date, cu.name, cu.email, ca.name, i.unit_price, i.quantity
                     FROM order_items i
                     JOIN orders o USING (org_id, order_id)
                     JOIN customers cu USING (org_id, customer_id)
                     JOIN products p USING (org_id, product_id)
                     JOIN categories ca USING (org_id, category_id)
                     WHERE i.org_id = 'org_demo'`;
    const original = "SELECT org_id, order_no, product_name, order_date, customer_name, customer_email, category, unit_price, quantity FROM staging.sales_1nf";
    expect(await rows(`(${rebuilt}) EXCEPT (${original})`)).toEqual([]);
    expect(await rows(`(${original}) EXCEPT (${rebuilt})`)).toEqual([]);
  });

  it("gives every customer one city, the one on their newest order", async () => {
    expect(await rows("SELECT city FROM customers WHERE org_id = 'org_demo' AND name = 'Bilal Traders'")).toEqual([{ city: "Islamabad" }]);
  });

  it("keeps the old sale price when the catalog price has changed", async () => {
    expect(
      await rows(`SELECT p.unit_price AS today, min(i.unit_price) AS oldest FROM products p
                  JOIN order_items i USING (org_id, product_id)
                  WHERE p.org_id = 'org_demo' AND p.name = 'Sunflower Oil 1L' GROUP BY p.unit_price`),
    ).toEqual([{ today: "690.00", oldest: "620.00" }]);
  });

  it.each([
    ["an order for another company's customer", "INSERT INTO orders (org_id, order_no, customer_id, order_date) SELECT 'org_other', 'X-1', customer_id, now() FROM customers WHERE org_id = 'org_demo' LIMIT 1", "foreign key"],
    ["a second customer with the same email", "INSERT INTO customers (org_id, name, email, city) VALUES ('org_demo', 'Copy', 'bilal@bilaltraders.example', 'Lahore')", "unique"],
    ["a quantity of zero", "UPDATE order_items SET quantity = 0 WHERE org_id = 'org_demo'", "check constraint"],
    ["a customer without a city", "UPDATE customers SET city = NULL WHERE org_id = 'org_demo'", "not-null"],
  ])("refuses %s", async (_what, sql, reason) => {
    await expect(rows(sql)).rejects.toThrow(reason);
  });
});

describe("seedCompany", () => {
  it("copies the demo sales once, and leaves the demo company alone", async () => {
    const orgId = `org_${crypto.randomUUID()}`;
    const revenue = async (org: string) =>
      (await withDb((db) => db.query("SELECT count(*)::int AS lines, sum(unit_price * quantity) AS revenue FROM order_items WHERE org_id = $1", [org]))).rows;
    const demo = await revenue("org_demo");
    expect(await withDb((db) => seedCompany(db, orgId))).toBe(true);
    expect(await withDb((db) => seedCompany(db, orgId))).toBe(false);
    expect(await revenue(orgId)).toEqual(demo);
    expect(await revenue("org_demo")).toEqual(demo);
  });

  it("new rows still get a fresh ID after a copy", async () => {
    const orgId = `org_${crypto.randomUUID()}`;
    await withDb((db) => seedCompany(db, orgId));
    const added = await withDb((db) =>
      db.query("INSERT INTO customers (org_id, name, email, city) VALUES ($1, 'New Shop', 'new@shop.example', 'Swat') RETURNING customer_id", [orgId]),
    );
    expect(added.rowCount).toBe(1);
  });
});
