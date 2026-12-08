---
"pstdio": patch
---

Delete the data that Cloud folder copies left behind. On each start, Prompt Studio empties the signed-in account's old folder copy catalog in every project on the relay, so relay cleanup can remove the encrypted folder files, including `.env` files and `.git`. It also deletes the local catalog records on this device.
