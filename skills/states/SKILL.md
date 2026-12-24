---
name: states
description: Draw the states something can be in. Use for statuses, state machines and lifecycles.
---

# States
Use create_diagram, direction right.
- A shape is a state, so it reads as a condition: "Paid", "Shipped". Never an action.
- An arrow is what causes the change and always has a label: "payment ok", "customer cancels".
- The first state and the final ones are ellipses. Green for the good ending, red for the bad one, none or blue for the rest.
- The usual path is one straight line. Exits such as cancelled and refunded hang below it.
- 5 to 9 states. Draw only the changes that can really happen.
