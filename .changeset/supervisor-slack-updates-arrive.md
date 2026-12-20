---
"agents": patch
---

A scheduled Supervisor wake that comes due during another Supervisor request now retries every 5 minutes, for up to about two hours, instead of failing. It still stops right away when an earlier run needs a person to resolve it.
