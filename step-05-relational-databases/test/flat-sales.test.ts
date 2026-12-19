// The flat spreadsheet, as migration 0001 loads it. These tests pin down the
// problems that the next migrations must solve.
import { describe, expect, it } from "vitest";
import { withDb } from "../src/db";

const rows = async (sql: string) => (await withDb((db) => db.query(sql))).rows;

describe("staging.flat_sales", () => {
  it("covers twelve months of sales", async () => {
    expect(await rows("SELECT count(DISTINCT date_trunc('month', order_date))::int AS months FROM staging.flat_sales")).toEqual([{ months: 12 }]);
  });

  it("has exactly one customer with two different cities (update anomaly)", async () => {
    expect(
      await rows(`SELECT customer_name, array_agg(DISTINCT customer_city ORDER BY customer_city) AS cities
                  FROM staging.flat_sales GROUP BY customer_name HAVING count(DISTINCT customer_city) > 1`),
    ).toEqual([{ customer_name: "Bilal Traders", cities: ["Islamabad", "Lahore"] }]);
  });

  it("refuses a product that has no order yet (insert anomaly)", async () => {
    await expect(
      rows("INSERT INTO staging.flat_sales (org_id, sheet_row, product_name, category, unit_price) VALUES ('org_demo', 9999, 'Green Tea 250g', 'Beverages', '700')"),
    ).rejects.toThrow("order_no");
  });

  it("knows one product from a single order only (delete anomaly)", async () => {
    expect(await rows("SELECT count(*)::int AS lines FROM staging.flat_sales WHERE category = 'Kitchen Tools'")).toEqual([{ lines: 1 }]);
  });

  it("has cells with several products, prices and quantities in step (not 1NF)", async () => {
    const messy = await rows("SELECT product_name, category, unit_price, quantity FROM staging.flat_sales WHERE product_name LIKE '%;%'");
    expect(messy).toHaveLength(5);
    for (const row of messy) {
      const counts = Object.values(row).map((cell) => String(cell).split("; ").length);
      expect(new Set(counts).size).toBe(1);
    }
  });
});
