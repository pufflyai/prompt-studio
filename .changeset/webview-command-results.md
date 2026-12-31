---
"pstdio": minor
"@pstdio/sdk": minor
---

Remove the deprecated `lastCommand` webview prop in extension API 0.7. Command results stay with the caller. Use `client.events.subscribe` or `refreshOn` to refresh other views.
