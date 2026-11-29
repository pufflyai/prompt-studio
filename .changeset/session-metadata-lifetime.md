---
"session-browser": patch
---

Release session metadata observers through their cancellation signal, avoiding unhandled promise rejections when views close while observation setup is pending.
