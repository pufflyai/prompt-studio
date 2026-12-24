---
"pstdio": patch
"@pstdio/sdk": minor
---

Extension API 0.7 replaces collection storage with Records. Migrate extension data and declarations before enabling the SQLite pilot. The default host still accepts API 0.6 extensions.

Stage the experimental SQLite app database, keychain secret storage, and stable automation effect identities. During conversion, match each project to its installed extension and use the prepared replacement to map its records.

Cancelling an automation no longer interrupts publication of session history it already saved.

Project setup can load the final extension choices immediately, without a delay for more changes after installation finishes.

SQLite hosts choose compatible catalog packages and apply published tools and enablement changes on synced devices. A setup failure can be retried while project data stays available.

Editable Markdown workspace files on SQLite retain their full text through restart. Conflicting external edits stop the save so both versions remain available.

SQLite workspaces and sessions accept links to their own project without requiring an extension ID. Project labels and metadata survive conversion and restart in private history.

If you forget a workspace while its provider is still creating it, SQLite now ignores the late result and leaves the workspace deleted.

After an upgrade or restart, reconnecting clients refresh their project list even when the new host reuses event sequence numbers.

SQLite skill queries return a page of skills from the same package in one request.

New SQLite projects write large batches faster. Extensions share a per-project allowance across their invocations for concurrent record operations, subscriptions and retained read models. Excess calls report `records_busy` and can be retried after outstanding work finishes.

SQLite avoids sorting entire collections for indexed counts. The host rejects window requests that require unindexed sorting or scanning document files and grouped counts that would return more than 1,000 keys.

The host checks extension workers for sustained excess CPU and memory use, including workers that cannot answer heartbeats.

Large SQLite boards now yield between groups of records, reuse verified file values and skip empty relationship writes. Opening nested workspace files batches path checks. Editing shared text reuses validation work for repeated document states.

Count records that match a set of tags using the selection’s existing index.
