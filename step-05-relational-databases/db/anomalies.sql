-- Three problems of the flat spreadsheet. Run these on the dev branch, one
-- block at a time. Blocks that change data end in ROLLBACK, so nothing is kept.

-- 1. UPDATE ANOMALY: one fact stored many times can disagree with itself.
-- Bilal Traders moved to Islamabad, but only some rows were changed.
SELECT customer_name, customer_city, count(*) AS order_lines, max(order_date) AS last_order
FROM staging.flat_sales
WHERE customer_email = 'bilal@bilaltraders.example'
GROUP BY customer_name, customer_city
ORDER BY customer_city;

-- 2. INSERT ANOMALY: a fact can't be stored until something else happens.
-- A new product has no order yet, so the table refuses it.
BEGIN;
INSERT INTO staging.flat_sales (org_id, sheet_row, product_name, category, unit_price)
VALUES ('org_demo', 9999, 'Green Tea 250g', 'Beverages', '700');
ROLLBACK;

-- 3. DELETE ANOMALY: removing one fact destroys others.
-- Cancel one order, and the only record of a customer, a product and a
-- category goes with it.
BEGIN;
SELECT order_no, customer_name, customer_city, product_name, category, unit_price
FROM staging.flat_sales WHERE product_name = 'Digital Kitchen Scale';
DELETE FROM staging.flat_sales
WHERE order_no = (SELECT order_no FROM staging.flat_sales WHERE product_name = 'Digital Kitchen Scale');
SELECT count(*) FILTER (WHERE customer_name = 'Gilgit Guest House') AS customer_rows,
       count(*) FILTER (WHERE product_name = 'Digital Kitchen Scale') AS product_rows,
       count(*) FILTER (WHERE category = 'Kitchen Tools') AS category_rows
FROM staging.flat_sales;
ROLLBACK;

-- Cells that hold several products at once (the 1NF problem we fix next).
SELECT sheet_row, order_no, product_name, unit_price, quantity
FROM staging.flat_sales WHERE product_name LIKE '%;%' ORDER BY sheet_row;
