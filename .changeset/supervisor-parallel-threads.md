---
"agents": patch
"pstdio": patch
"@pstdio/sdk": patch
---

Open Supervisor Activity directly with project defaults. New profiles opened this way start with scheduled checks paused.

Send a new message or reply to another conversation in Supervisor Activity while Supervisor is still working. It starts or continues its own session instead of failing with "This agent already has an active request". Routines and scheduled wakes still wait for running work. Error messages in Supervisor no longer show internal error names.
