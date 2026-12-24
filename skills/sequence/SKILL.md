---
name: sequence
description: Draw who sends what to whom, in order. Use for API calls, logins, handshakes and protocols.
---

# A sequence
Use create_sequence. 3 to 5 actors, 5 to 12 messages.
- Actors go left to right in the order they first join in. The person or browser is on the left.
- A message is the real thing sent: "GET /authorize", "code + verifier", "200 + tokens".
- reply is true for an answer. An actor doing its own work sends a message to itself.
- Show the step that makes it safe or that usually fails, in orange or red. Leave the rest plain.
- Actor colours: orange for outside services, blue for ours.
