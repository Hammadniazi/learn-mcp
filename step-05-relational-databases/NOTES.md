# Step 05 notes: relational databases and normal forms with Neon

Live server: https://learn-mcp-step-05.hammad-mcp.workers.dev/mcp
Route: Semester edition
Hours: total 3 to 4 (class and home not tracked separately)

*The walkthrough and diagram were drafted by Claude at my request. I check them and rewrite any part I can't explain myself.*

## What I built and how to run it

In step 05, the data is stored in Neon PostgreSQL, a relational database. We can ask Claude about the data, and check how many rows and columns it has. The model doesn't write SQL directly on the database.

| Command | What it does |
|---|---|
| `npm test` | Tests against a temporary database on a local Postgres |
| `npm run db:migrate` | Applies new files in `db/migrations/` to the database in `.dev.vars` (my `dev` branch) |
| `npm run db:seed -- <company id>` | Copies the demo sales into one company |

Add `.dev.vars.step-05` to the end of a `db:` command to use the `step-05` branch instead.

## The walkthrough: from a spreadsheet to 3NF

The start is `staging.flat_sales` (migration 0001): 224 rows, one per order line. Three things go wrong in it. The queries are in `db/anomalies.sql`.

- **Update anomaly:** Bilal Traders moved city, but only some rows were changed: 22 say Lahore and 6 say Islamabad.
- **Insert anomaly:** a new product can't be stored until somebody orders it.
- **Delete anomaly:** deleting order SO-1027 also deletes all we know about a customer, a product and a category.

### 1NF: every cell holds one value (migration 0002)

- **What broke it:** `product_name`, `category`, `unit_price` and `quantity`. Five rows held several products in one cell, like `Basmati Rice 5kg; Laundry Powder 2kg`.
- **The fix:** one row per product on an order. 224 rows became 229, and price and quantity became real numbers.
- **The key** is now composite: company + order number + product name.

### 2NF: every column needs the whole key (migration 0003)

- **What broke it:** `order_date` and the customer's name, email and city need only the order number. `category` needs only the product name.
- **How to test a column:** cover one part of the key. If you can still answer, the column needs only the other part.
- **The fix:** separate tables for orders (109 rows), products (13) and order items (229). `quantity` and `unit_price` stay on the item, because they need both the order and the product.

### 3NF: no column depends on another non-key column (migration 0004)

- **What broke it:** the customer's name and city on each order. They depend on which customer it is, not on the order.
- **The fix:** a `customers` table with one row per customer. Each order keeps only `customer_id`.
- **Bilal Traders' two cities:** the migration keeps the city on the newest order, Islamabad. That is our decision, because the data can't say which city is true.
- **Categories** would pass 3NF as a text column on products. They have their own table so a name is spelled one way and renamed in one place.

### The copy we keep on purpose

`products.unit_price` is today's price. `order_items.unit_price` is the price on the day of the sale. Sunflower Oil went from 620 to 690 rupees. If old sales used today's price, the past revenue would change every time a price did.

### The company is in every key

Every primary key and foreign key starts with `org_id`. An order can't point at another company's customer, because Postgres looks for a customer with the same `org_id` and refuses the row.

## ER diagram

```mermaid
erDiagram
    customers ||--o{ orders : places
    categories ||--o{ products : groups
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "is sold on"

    customers {
        text org_id PK
        bigint customer_id PK
        text name
        text email "unique in a company"
        text city
    }
    categories {
        text org_id PK
        bigint category_id PK
        text name "unique in a company"
    }
    products {
        text org_id PK, FK
        bigint product_id PK
        bigint category_id FK
        text name "unique in a company"
        numeric unit_price "today's price"
    }
    orders {
        text org_id PK, FK
        bigint order_id PK
        text order_no "unique in a company"
        bigint customer_id FK
        date order_date
    }
    order_items {
        text org_id PK, FK
        bigint order_id PK, FK
        bigint product_id PK, FK
        integer quantity
        numeric unit_price "price when sold"
    }
```

## Testing in the clients (19 December 2026)

- **Claude:** connected with a new account. It described the schema (0 rows, before the demo sales were loaded into my company), then answered three business questions and explained why the spreadsheet gave Bilal Traders two cities. The numbers matched the database. Screenshots: `claude.png` (schema), `claude-2.png` and `claude-3.png` (questions).
- **ChatGPT:** connected to the same company. It explained the schema with the real row counts (12 customers, 109 orders, 229 order items) and gave the same November answer as Claude: Sialkot Corner Shop, PKR 35,000. Screenshots: `chatgpt.png` (schema) and `chatgpt-2.png` (question).

## My decisions

The model picks from ten named questions and doesn't write its own SQL, so it can't read other companies' data.

## Practice

Practice: 1 C, 2 C, 3 D, 4 B, 5 A, 6 C, 7 B, 8 D, 9 C, 10 C, 11 D, 12 C, 13 B, 14 B, 15 A

## Reflection

- **What I learned:** 1NF, 2NF and 3NF, and primary keys and foreign keys.
- **What was hard, and how I got past it:** the difference between 2NF and 3NF, and the difference between the order number and the key. I got past it by reading about it and spending time on it.
- **What I will learn next on my own:** I will go through what I did wrong in my answers, the difference between 1NF, 2NF and 3NF, and how SQL queries work.
