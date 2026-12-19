// Asks the old spreadsheet and the normalized tables the same question, and
// looks for the problems that make their answers differ.
import type { Client } from "pg";

// Some cells hold several values, like '620; 380', and can't be multiplied.
// The flat queries skip those rows, as a person adding up the sheet would
// have to. That is one reason the two answers differ.
const ONE_NUMBER = "unit_price ~ '^[0-9.]+$' AND quantity ~ '^[0-9]+$'";

// Each pair returns "label" and "value". $1 is always the company.
export const COMPARISONS = {
  customer_cities: {
    meaning: "The city of each customer",
    flat: `SELECT customer_name AS label, string_agg(DISTINCT customer_city, ' and ' ORDER BY customer_city) AS value
           FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_name`,
    normalized: "SELECT name AS label, city AS value FROM customers WHERE org_id = $1",
  },
  revenue_by_city: {
    meaning: "Revenue in each city (PKR)",
    flat: `SELECT customer_city AS label, sum(unit_price::numeric * quantity::int)::float8 AS value
           FROM staging.flat_sales WHERE org_id = $1 AND ${ONE_NUMBER} GROUP BY customer_city`,
    normalized: `SELECT cu.city AS label, sum(i.unit_price * i.quantity)::float8 AS value
                 FROM order_items AS i JOIN orders AS o USING (org_id, order_id) JOIN customers AS cu USING (org_id, customer_id)
                 WHERE i.org_id = $1 GROUP BY cu.city`,
  },
  revenue_by_product: {
    meaning: "Revenue of each product (PKR)",
    flat: `SELECT product_name AS label, sum(unit_price::numeric * quantity::int)::float8 AS value
           FROM staging.flat_sales WHERE org_id = $1 AND ${ONE_NUMBER} GROUP BY product_name`,
    normalized: `SELECT p.name AS label, sum(i.unit_price * i.quantity)::float8 AS value
                 FROM order_items AS i JOIN products AS p USING (org_id, product_id)
                 WHERE i.org_id = $1 GROUP BY p.name`,
  },
} satisfies Record<string, { meaning: string; flat: string; normalized: string }>;

export type ComparisonName = keyof typeof COMPARISONS;
export const COMPARISON_NAMES = Object.keys(COMPARISONS) as [ComparisonName, ...ComparisonName[]];

type Value = string | number | null;
export interface Comparison {
  differences: { label: string; flat: Value; normalized: Value }[];
  sameCount: number;
  anomalies: { kind: "update" | "insert" | "delete" | "several_values_in_one_cell"; finding: string }[];
}

export async function compareDesigns(db: Client, orgId: string, question: ComparisonName): Promise<Comparison> {
  type Answer = { label: string; value: string | number };
  const flat = new Map((await db.query<Answer>(COMPARISONS[question].flat, [orgId])).rows.map((r) => [r.label, r.value]));
  const normalized = new Map((await db.query<Answer>(COMPARISONS[question].normalized, [orgId])).rows.map((r) => [r.label, r.value]));

  const labels = [...new Set([...normalized.keys(), ...flat.keys()])].sort();
  const differences = labels
    .map((label) => ({ label, flat: flat.get(label) ?? null, normalized: normalized.get(label) ?? null }))
    .filter((row) => row.flat !== row.normalized);
  return { differences, sameCount: labels.length - differences.length, anomalies: await findAnomalies(db, orgId) };
}

async function findAnomalies(db: Client, orgId: string): Promise<Comparison["anomalies"]> {
  const anomalies: Comparison["anomalies"] = [];

  const cities = await db.query<{ customer: string; cities: string }>(
    `SELECT customer_name AS customer, string_agg(city || ' on ' || lines || ' rows', ', ' ORDER BY city) AS cities
     FROM (SELECT customer_name, customer_city AS city, count(*) AS lines
           FROM staging.flat_sales WHERE org_id = $1 GROUP BY customer_name, customer_city) AS c
     GROUP BY customer_name HAVING count(*) > 1 ORDER BY customer_name LIMIT 20`,
    [orgId],
  );
  for (const row of cities.rows) {
    anomalies.push({
      kind: "update",
      finding:
        `${row.customer} has more than one city: ${row.cities}. The sheet repeats the city on every order line, and only some lines were changed. ` +
        "The customers table stores it once. The import kept the city of the newest order.",
    });
  }

  const messy = await db.query<{ lines: number }>(
    `SELECT count(*)::int AS lines FROM staging.flat_sales WHERE org_id = $1 AND NOT (${ONE_NUMBER})`,
    [orgId],
  );
  if (messy.rows[0].lines > 0) {
    anomalies.push({
      kind: "several_values_in_one_cell",
      finding: `${messy.rows[0].lines} rows hold several products, prices and quantities in one cell. The sheet can't add them up, so its revenue is too low. order_items has one row for each product.`,
    });
  }

  const once = await db.query<{ customer: string; order_no: string }>(
    `SELECT customer_name AS customer, min(order_no) AS order_no
     FROM staging.flat_sales WHERE org_id = $1
     GROUP BY customer_name HAVING count(DISTINCT order_no) = 1 ORDER BY customer_name LIMIT 20`,
    [orgId],
  );
  for (const row of once.rows) {
    anomalies.push({
      kind: "delete",
      finding: `${row.customer} appears on one order only (${row.order_no}). Deleting that order from the sheet would lose the customer too. The customers table keeps them.`,
    });
  }

  anomalies.push({
    kind: "insert",
    finding: "The sheet can't store a new product or customer until there is an order for it, because every row needs an order number. The products and customers tables can.",
  });
  return anomalies;
}
