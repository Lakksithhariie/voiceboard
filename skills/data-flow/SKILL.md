---
name: data-flow
description: Draw where data comes from, what changes it and where it ends up. Use for pipelines, ETL and tracking.
---

# A data flow
Use create_diagram, direction right.
- Three kinds of shape: ellipses are where data comes from or is read, rectangles change it, green rectangles store it.
- An arrow is data and its label names it: "click events", "daily totals". It is not the order of steps.
- Data always passes through something that changes or moves it. It never jumps from one store to another by itself.
- Batches and events are dashed, live requests solid.
- Name the real tool where one is usual: "Kafka", "dbt", "BigQuery". Sections "Collect", "Process", "Use" help from 10 shapes on, not before.
