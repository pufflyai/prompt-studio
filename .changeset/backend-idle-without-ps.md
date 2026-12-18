---
"pstdio": patch
---

Use less backend CPU on macOS while extensions run child processes. The backend now reads process details directly instead of launching `ps` five times a second for each such extension.
