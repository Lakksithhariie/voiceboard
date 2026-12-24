---
name: architecture
description: Draw a system: services, data stores and how data moves. Use for system design, pipelines and infrastructure.
---

# An architecture
Use create_diagram. Direction right for a pipeline, down for layers.
- 7 to 12 shapes, in the order data travels: who asks, the way in, the work, where it is stored.
- Sections cost space and shrink the words. Under 10 shapes leave them out, colour shows the roles. From 10 on, 2 or 3 sections with at least 3 shapes each, named for what they do ("Ingest", "Answer"), not "Layer 1". Every shape sits in the section where it does its work.
- Name the real thing and its job: "Postgres\norders, users", "Kafka\norder.created".
- One arrow per real flow. If everything talks to a shared service, draw the one or two that matter and leave the rest out.
- Label an arrow only with what moves: "JWT", "top 5 chunks". Aim for labels on half of them at most.
- Size large for the one part the system is about. Colour: blue services, green stores, orange outside, purple AI.
- One code shape at most, connected to the step it belongs to.
- Name products and cloud services as people know them ("S3", "Lambda", "Stripe", "Mobile app"): those boxes get their icon by themselves.
- Queues, events and background work are dashed. Requests someone waits for are solid.
- The way in is on the left or at the top, stores on the right or at the bottom.
