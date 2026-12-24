---
name: schema
description: Draw a database schema. Use for tables, fields and how they relate.
---

# A schema
Use create_schema. 3 to 8 tables.
- Name tables in the plural, lower case: "orders". Name fields as they would be in the database: "customer_id uuid FK".
- List the key first, then foreign keys, then the 2 to 5 fields that matter. Leave out created_at and the like unless they matter here.
- Every FK field has a link, from the one side to the many side. A many-to-many goes through its own table: order_items holds order_id and product_id.
- Colour by role: blue for the core tables, gray for join tables, green for money or results. Three at most.
- Adding a table later: add_shapes with fields, and an edge with its kind. Changing fields: update_shapes on the "-fields" part, with all lines.
