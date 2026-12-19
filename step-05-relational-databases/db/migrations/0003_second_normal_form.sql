-- SECOND NORMAL FORM (2NF): every column needs the WHOLE key.
--
-- The key of staging.sales_1nf is order + product (inside one company).
-- What breaks 2NF there:
--   order_date, customer_name, customer_email, customer_city
--       need only the order, yet repeat for every product on it
--   category
--       needs only the product, yet repeats for every order of it
-- quantity needs both. So does unit_price: the same product was sold at
-- different prices on different orders.
--
-- The fix: one table for each thing the columns describe.

CREATE TABLE staging.orders_2nf (
  org_id         text NOT NULL,
  order_no       text NOT NULL,
  order_date     date NOT NULL,
  customer_name  text NOT NULL,
  customer_email text NOT NULL,
  customer_city  text NOT NULL,
  PRIMARY KEY (org_id, order_no)
);

CREATE TABLE staging.products_2nf (
  org_id       text NOT NULL,
  product_name text NOT NULL,
  category     text NOT NULL,
  PRIMARY KEY (org_id, product_name)
);

-- The foreign keys mean a line can't name an order or a product that doesn't
-- exist. They include org_id, so it can't point at another company's either.
CREATE TABLE staging.order_items_2nf (
  org_id       text NOT NULL,
  order_no     text NOT NULL,
  product_name text NOT NULL,
  unit_price   numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  quantity     integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_no, product_name),
  FOREIGN KEY (org_id, order_no) REFERENCES staging.orders_2nf (org_id, order_no),
  FOREIGN KEY (org_id, product_name) REFERENCES staging.products_2nf (org_id, product_name)
);

-- DISTINCT drops the repeats. If one order had two dates, or one product two
-- categories, two rows would remain and the primary key would stop the
-- migration, so we'd find the conflict instead of hiding it.
INSERT INTO staging.orders_2nf (org_id, order_no, order_date, customer_name, customer_email, customer_city)
SELECT DISTINCT org_id, order_no, order_date, customer_name, customer_email, customer_city
FROM staging.sales_1nf;

INSERT INTO staging.products_2nf (org_id, product_name, category)
SELECT DISTINCT org_id, product_name, category
FROM staging.sales_1nf;

INSERT INTO staging.order_items_2nf (org_id, order_no, product_name, unit_price, quantity)
SELECT org_id, order_no, product_name, unit_price, quantity
FROM staging.sales_1nf;
