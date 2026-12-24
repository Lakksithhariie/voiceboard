---
name: flow
description: Draw a process, journey or decision as a flow. Use when steps happen in order.
---

# A flow
Use create_diagram, direction right. The story is one main line, read left to right.
- Start and end are ellipses named for what happens: "User taps Pay", "Order confirmed". Steps are rectangles that begin with a verb.
- 6 to 10 shapes. Put every main step on one line. Hang failures and side work off it, never in the middle of it.
- A diamond asks a question with a clear answer ("Paid?") and has exactly one labelled arrow per answer.
- Show the failure an expert would worry about most, where it goes next, and stop there.
- A loop gets one arrow back, labelled with why. Never more than two arrows back.
- Colour: blue main path, red failure, green good ending. Leave the rest plain.
