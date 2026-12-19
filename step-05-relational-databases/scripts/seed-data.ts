// Copies the demo company's sales into another company, so that company has
// data to explore. Used by `npm run db:seed` and by the tests.
import type { Client } from "pg";

const DEMO = "org_demo";

// Parents before children, because a foreign key needs its target to exist.
// The IDs stay the same: every key starts with org_id, so customer 3 of one
// company and customer 3 of another are different rows.
const COPIES = [
  `INSERT INTO staging.flat_sales (org_id, sheet_row, order_no, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity)
   SELECT $1, sheet_row, order_no, order_date, customer_name, customer_email, customer_city, product_name, category, unit_price, quantity
   FROM staging.flat_sales WHERE org_id = $2`,
  `INSERT INTO customers (org_id, customer_id, name, email, city)
   SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = $2`,
  `INSERT INTO categories (org_id, category_id, name)
   SELECT $1, category_id, name FROM categories WHERE org_id = $2`,
  `INSERT INTO products (org_id, product_id, category_id, name, unit_price)
   SELECT $1, product_id, category_id, name, unit_price FROM products WHERE org_id = $2`,
  `INSERT INTO orders (org_id, order_id, order_no, customer_id, order_date)
   SELECT $1, order_id, order_no, customer_id, order_date FROM orders WHERE org_id = $2`,
  `INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
   SELECT $1, order_id, product_id, quantity, unit_price FROM order_items WHERE org_id = $2`,
];

/** Returns false, and changes nothing, if the company already has data. */
export async function seedCompany(client: Client, orgId: string): Promise<boolean> {
  await client.query("BEGIN");
  try {
    const existing = await client.query(
      "SELECT 1 FROM customers WHERE org_id = $1 UNION ALL SELECT 1 FROM staging.flat_sales WHERE org_id = $1 LIMIT 1",
      [orgId],
    );
    if (existing.rowCount === 0) {
      for (const copy of COPIES) await client.query(copy, [orgId, DEMO]);
    }
    await client.query("COMMIT");
    return existing.rowCount === 0;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
