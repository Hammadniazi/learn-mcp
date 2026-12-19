// Each normal form must fix its problem without losing or changing a sale.
import { describe, expect, it } from "vitest";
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
