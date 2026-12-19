// Describes the tables by reading Postgres's own catalog, so the answer is
// always the real schema. Only the tables named here are ever shown.
import type { Client } from "pg";

const TABLES = {
  "public.customers": "One row per customer of the company.",
  "public.categories": "One row per product category.",
  "public.products": "One row per product. unit_price is today's catalog price.",
  "public.orders": "One row per order. Which customer, and when.",
  "public.order_items":
    "One row per product on an order. unit_price is the price on the day of the sale, copied on purpose so old revenue never changes.",
  "staging.flat_sales":
    "The old spreadsheet, kept to compare with: one row per order line, repeating customer and product details. Not normalized.",
} as const;
const NAMES = Object.keys(TABLES) as (keyof typeof TABLES)[];

export interface TableDescription {
  table: string;
  purpose: string;
  rows: number;
  columns: { name: string; type: string; required: boolean }[];
  primaryKey: string;
  foreignKeys: string[];
  otherRules: string[];
}

export async function describeSchema(db: Client, orgId: string): Promise<TableDescription[]> {
  const columns = await db.query<{ table: string; name: string; type: string; required: boolean }>(
    `SELECT n.nspname || '.' || c.relname AS "table", a.attname AS name,
            format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required
     FROM pg_attribute AS a
     JOIN pg_class AS c ON c.oid = a.attrelid
     JOIN pg_namespace AS n ON n.oid = c.relnamespace
     WHERE n.nspname || '.' || c.relname = ANY ($1) AND a.attnum > 0 AND NOT a.attisdropped
     ORDER BY a.attnum`,
    [NAMES],
  );
  // contype: p = primary key, f = foreign key, u = unique, c = check.
  const rules = await db.query<{ table: string; kind: string; rule: string }>(
    `SELECT n.nspname || '.' || c.relname AS "table", k.contype::text AS kind, pg_get_constraintdef(k.oid) AS rule
     FROM pg_constraint AS k
     JOIN pg_class AS c ON c.oid = k.conrelid
     JOIN pg_namespace AS n ON n.oid = c.relnamespace
     WHERE n.nspname || '.' || c.relname = ANY ($1) AND k.contype IN ('p', 'f', 'u', 'c')
     ORDER BY k.conname`,
    [NAMES],
  );

  const described: TableDescription[] = [];
  for (const table of NAMES) {
    // A table name can't be a $1 parameter. This one comes from our own list
    // above, never from the caller.
    const count = await db.query<{ rows: number }>(`SELECT count(*)::int AS rows FROM ${table} WHERE org_id = $1`, [orgId]);
    const ruleOf = (kind: string) => rules.rows.filter((r) => r.table === table && r.kind === kind).map((r) => r.rule);
    described.push({
      table,
      purpose: TABLES[table],
      rows: count.rows[0].rows,
      columns: columns.rows.filter((c) => c.table === table).map(({ name, type, required }) => ({ name, type, required })),
      primaryKey: ruleOf("p")[0] ?? "none",
      foreignKeys: ruleOf("f"),
      otherRules: [...ruleOf("u"), ...ruleOf("c")],
    });
  }
  return described;
}
