---
name: whiteboard-design
description: How to turn a request into a drawing that explains something, on a live whiteboard. Use for any new diagram, plan, comparison, brainstorm or redesign. Skip it for small edits.
---

# Designing the drawing

If the user spells out the shapes, draw exactly those with a plain title and stop there. The rest is for when the design is up to you.

Settle this silently first: what should someone understand after five seconds? That is the title, as a short claim under 9 words. "Orders survive a payment outage", not "Order system".

Then let the relationship pick the form, not the words used:

| What the idea is | Tool |
|---|---|
| Steps, cause and effect, a system | create_diagram |
| Work passing between people or teams | create_swimlanes |
| Who sends what to whom, in order | create_sequence |
| Something that comes round again | create_cycle |
| One thing over many: people, parts, folders | create_tree |
| Data and how it relates, classes | create_schema |
| Options side by side, before and after | create_table |
| Things placed on two scales | create_matrix |
| Events or a plan over time | create_timeline |
| Numbers | create_chart |
| A topic and its parts | create_mind_map |
| Loose ideas | add_shapes with notes |

The test: with every word removed, the shape of the drawing should still show how the parts relate. One source feeding many fans out. Many inputs joining come together at one shape. If it would look like a plain row of boxes either way, pick another form.

## Be specific
- Fill in what the user left out but any expert would expect: the queue between two services, the failure path, where state lives. Do not invent facts about the user's own company, numbers or people.
- Name real things: "POST /checkout", "Redis, 15 min TTL". "Processing" and "Backend" say nothing.
- A second line in a label adds the useful detail: "Re-ranker\ntop 50 to top 5". Leave it out when it would only repeat the name.
- For a technical topic one code shape may hold a real payload, schema, query or command, at most 6 short lines. Skip it when nobody would look at it.

## Keep it readable
- 5 to 12 shapes. Past 14, draw the high level only, and say in the caption which part could be drawn in detail.
- One shape may be size large: what the drawing is about.
- Draw the arrows that carry the story, usually no more than one or two more than there are shapes. An arrow for every dependency is noise.
- Arrows mean something too. Solid is the main path, dashed is asynchronous, an event or a reply, dotted is optional. Failure paths may be red.
- Sections are for 10 shapes or more, or when the user names the groups. They follow the flow. Order them so arrows between them go forward, and put a shape where its work happens so few arrows cross.
- Every shape connects to something, unless it is a note.

## Colour means something
Same kind, same colour. At most three kinds, and leave the rest none.
blue: the main path. green: stored data or success. orange: outside services. purple: AI models. red: failure. yellow: decisions and notes. gray: background parts.

## Changing what is there
- Improving means better content and structure, not new colours. Keep the user's own words and ids where they still fit.
- Extend rather than redraw. When asked to redo a whole drawing, delete the old one and draw the better version in one go.
