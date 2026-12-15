---
"harness-open-code": patch
---

Read OpenCode Go quotas for subscriptions connected with an API key. OpenCode's own usage endpoint answers only for a Console sign-in, so the quotas command now asks the Go usage service with the saved Go key and reports the 5-hour, weekly and monthly windows.
