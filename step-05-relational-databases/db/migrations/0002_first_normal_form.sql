-- FIRST NORMAL FORM (1NF): every cell holds one value.
--
-- What breaks it in staging.flat_sales: product_name, category, unit_price
-- and quantity. Five rows hold several products in one cell, like
-- 'Basmati Rice 5kg; Laundry Powder 2kg' with prices '1850; 890'.
--
-- The fix: one row per product on an order. Now that each cell holds a
-- single value, price and quantity can be real numbers that Postgres checks.

CREATE TABLE staging.sales_1nf (
  org_id         text NOT NULL,
  order_no       text NOT NULL,
  product_name   text NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  customer_city  text NOT NULL,
  category       text NOT NULL,
  unit_price     numeric(12, 2) NOT NULL CHECK (unit_price >= 0), -- exact, unlike a float
  quantity       integer NOT NULL CHECK (quantity > 0),
  -- A composite key: it takes the order AND the product to find one row.
  PRIMARY KEY (org_id, order_no, product_name)
);

-- string_to_array cuts 'a; b' into a list. unnest turns the four lists into
-- rows, side by side: first product with first price and first quantity. If
-- the lists had different lengths, the gaps would be NULL and NOT NULL would
-- stop the migration, so no sale can be half copied.
INSERT INTO staging.sales_1nf
  (org_id, order_no, product_name, order_date, customer_name, customer_email, customer_city, category, unit_price, quantity)
SELECT f.org_id, f.order_no, line.product_name, f.order_date, f.customer_name, f.customer_email, f.customer_city,
       line.category, line.unit_price::numeric, line.quantity::integer
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(
  string_to_array(f.product_name, '; '),
  string_to_array(f.category, '; '),
  string_to_array(f.unit_price, '; '),
  string_to_array(f.quantity, '; ')
) AS line (product_name, category, unit_price, quantity);
