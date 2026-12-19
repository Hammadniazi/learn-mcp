// The ten business questions the model may ask, each with SQL we wrote.
//
// The model picks a NAME from this list. It never sends SQL, so it can't ask
// for another company's rows or change data, whatever a user or a document
// tells it to do.
//
// Every query takes the same parameters, sent apart from the SQL text:
//   $1 the company, from the verified token    $2 first day, or NULL
//   $3 last day, or NULL                       $4 the most rows to return
import type { Client } from "pg";

// One row per order line, for one company and period. Each join includes
// org_id, so rows of two companies can never meet. Revenue uses the price on
// the order line (what was paid), never today's catalog price.
const SALES = `
  WITH sales AS (
    SELECT o.order_id, o.order_no, o.order_date, cu.customer_id, cu.name AS customer, cu.city,
           p.product_id, p.name AS product, p.unit_price AS price_today, ca.name AS category,
           i.quantity, i.unit_price, i.quantity * i.unit_price AS amount
    FROM orders AS o
    JOIN customers AS cu USING (org_id, customer_id)
    JOIN order_items AS i USING (org_id, order_id)
    JOIN products AS p USING (org_id, product_id)
    JOIN categories AS ca USING (org_id, category_id)
    WHERE o.org_id = $1
      AND ($2::date IS NULL OR o.order_date >= $2::date)
      AND ($3::date IS NULL OR o.order_date <= $3::date)
  )`;

// "::float8" and "::int" because pg returns exact numerics as text.
export const QUESTIONS = {
  monthly_revenue: {
    meaning: "Revenue and number of orders in each month, oldest month first",
    sql: `${SALES}
      SELECT to_char(order_date, 'YYYY-MM') AS month, sum(amount)::float8 AS revenue, count(DISTINCT order_id)::int AS orders
      FROM sales GROUP BY month ORDER BY month LIMIT $4`,
  },
  top_products: {
    meaning: "Products that brought in the most revenue",
    sql: `${SALES}
      SELECT product, category, sum(amount)::float8 AS revenue, sum(quantity)::int AS units
      FROM sales GROUP BY product_id, product, category ORDER BY revenue DESC, product LIMIT $4`,
  },
  top_customers: {
    meaning: "Customers who bought the most, by revenue",
    sql: `${SALES}
      SELECT customer, city, sum(amount)::float8 AS revenue, count(DISTINCT order_id)::int AS orders
      FROM sales GROUP BY customer_id, customer, city ORDER BY revenue DESC, customer LIMIT $4`,
  },
  revenue_by_category: {
    meaning: "Revenue and units sold in each product category",
    sql: `${SALES}
      SELECT category, sum(amount)::float8 AS revenue, sum(quantity)::int AS units
      FROM sales GROUP BY category ORDER BY revenue DESC, category LIMIT $4`,
  },
  revenue_by_city: {
    meaning: "Revenue and number of customers in each city",
    sql: `${SALES}
      SELECT city, sum(amount)::float8 AS revenue, count(DISTINCT customer_id)::int AS customers
      FROM sales GROUP BY city ORDER BY revenue DESC, city LIMIT $4`,
  },
  average_order_value: {
    meaning: "Number of orders, total revenue and the average value of one order",
    sql: `${SALES}
      SELECT count(DISTINCT order_id)::int AS orders, sum(amount)::float8 AS revenue,
             round(sum(amount) / count(DISTINCT order_id), 2)::float8 AS average_order
      FROM sales HAVING count(*) > 0 LIMIT $4`,
  },
  largest_orders: {
    meaning: "Single orders with the highest value",
    sql: `${SALES}
      SELECT order_no, to_char(order_date, 'YYYY-MM-DD') AS order_date, customer, sum(amount)::float8 AS total
      FROM sales GROUP BY order_id, order_no, order_date, customer ORDER BY total DESC, order_no LIMIT $4`,
  },
  quiet_customers: {
    meaning: "Customers with no order in the period, longest silence first. Without a first day, all customers by their last order",
    // Starts from customers, not sales, to find the ones with NO sales.
    sql: `
      SELECT cu.name AS customer, cu.city, coalesce(to_char(max(o.order_date), 'YYYY-MM-DD'), 'never') AS last_order
      FROM customers AS cu
      LEFT JOIN orders AS o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
                           AND ($3::date IS NULL OR o.order_date <= $3::date)
      WHERE cu.org_id = $1
      GROUP BY cu.org_id, cu.customer_id
      HAVING $2::date IS NULL OR max(o.order_date) IS NULL OR max(o.order_date) < $2::date
      ORDER BY max(o.order_date) NULLS FIRST, customer LIMIT $4`,
  },
  price_changes: {
    meaning: "Products sold at more than one price, with the lowest and highest sale price and today's price",
    sql: `${SALES}
      SELECT product, min(unit_price)::float8 AS lowest_price, max(unit_price)::float8 AS highest_price, price_today::float8 AS price_today
      FROM sales GROUP BY product_id, product, price_today
      HAVING min(unit_price) <> max(unit_price) ORDER BY product LIMIT $4`,
  },
  bought_together: {
    meaning: "Pairs of products that appear most often on the same order",
    // "<" keeps each pair once: rice + oil, not also oil + rice.
    sql: `${SALES}
      SELECT a.product AS product, b.product AS bought_with, count(*)::int AS orders
      FROM sales AS a JOIN sales AS b ON b.order_id = a.order_id AND a.product < b.product
      GROUP BY a.product, b.product ORDER BY orders DESC, product, bought_with LIMIT $4`,
  },
} satisfies Record<string, { meaning: string; sql: string }>;

export type QuestionName = keyof typeof QUESTIONS;
export const QUESTION_NAMES = Object.keys(QUESTIONS) as [QuestionName, ...QuestionName[]];

export type Row = Record<string, string | number>;

export async function askQuestion(
  db: Client,
  orgId: string,
  ask: { question: QuestionName; from?: string; to?: string; limit: number },
): Promise<{ rows: Row[]; more: boolean }> {
  // Ask for one row too many, to know whether some were left out.
  const result = await db.query<Row>(QUESTIONS[ask.question].sql, [orgId, ask.from ?? null, ask.to ?? null, ask.limit + 1]);
  return { rows: result.rows.slice(0, ask.limit), more: result.rows.length > ask.limit };
}
