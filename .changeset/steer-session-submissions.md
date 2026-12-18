---
"pstdio": minor
---

Extensions can send a reply into a session's running turn with `steer: true` on an existing-session submission. The reply joins the running request, so its receipt reports that request's status and final answer. When the agent cannot take live input, the reply is queued as before.
