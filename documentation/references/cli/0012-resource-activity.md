# Resource Activity

Resources explicitly opt into core discussion, meaningful changes, or structured work outcomes. An absent capability has no feed, composer, queries or observations. Sessions keep their conversation without Activity. Planner tickets enable discussion, changes and outcomes; Notes enable discussion.

Use a complete resource reference containing `projectId`, `extensionId`, `type` and stable `id`. The owner authorizes access. Activity never changes ticket Markdown. Large bodies and attachments use core-owned assets and sync through the core Activity record owner, independently of extension enablement. The SDK shares the existing client event transport; no per-resource physical SSE connection is opened.

## Workbench

Activity shares the document editor's width and starts after a separator. Comments use the session message color and compact input controls. Domain changes appear as timeline events with their actor and preserved value labels. Retrieval errors stay beside the feed with retry and dismissal controls.

While someone writes, their name appears below the thread or above the new comment box. You never see your own typing indicator. Sending or leaving the editor clears it. After four seconds without another signal, it disappears even if the writer disconnected. Draft text stays on the writer’s device.

Attach files to see their names before sending. Files can be removed or sent without text. Uploads remain associated with their resource across navigation, and sending waits for the selected upload batch. A failed batch keeps completed files and identifies the failed file.

Reply, resolution and handoff operations remain available through the API and CLI.

## Commands

```sh
pst resources activity list --resource '<ResourceRef JSON>' --limit 50
pst resources activity read --resource '<ResourceRef JSON>' --id <entry-id>
pst resources activity publish --resource '<ResourceRef JSON>' --file <entry.json>
pst resources activity resolve --resource '<ResourceRef JSON>' --id <discussion-id> --resolved=false
pst resources activity attach --resource '<ResourceRef JSON>' --file <evidence.log> --mime-type text/plain
pst resources activity download --resource '<ResourceRef JSON>' --id <attachment-id> --file <evidence.log>
pst resources activity handoff --resource '<ResourceRef JSON>' --id <comment-id>
```

Publication JSON contains a stable retry `key`, `kind`, and `body`; comments may use an empty body when they include an attachment. Optional `quote`, `replyToId`, and `attachmentIds` add context. Outcomes from Git work include `revision` with workspace ID, source session ID, exact head and base SHAs, and revision number. Outcomes without a Git commit, such as work in a project folder without Git, omit `revision` and describe what was handed in in the body; a review of such a hand-in omits `revision` too. Reviews name `implementationId`, a `verdict`, and optional structured `findings`. Validation, unfinished work, shortcuts and blockers remain addressable on the entry. A later revision cannot inherit an earlier approval.

For work in a plain project folder, publish a hand-in such as `{"key":"export-hand-in","kind":"implementation","body":"Added CSV export and verified the download."}`. A separate reviewer publishes `{"key":"export-review","kind":"review","body":"Verified the export.","implementationId":"<hand-in entry ID>","verdict":"passed"}`. CLI publication uses the authoring session when `PSTDIO_SESSION_ID` is available.

To respond to a review finding, publish a `comment` with `reviewFinding: { "reviewId": "<review entry ID>", "index": 0 }` in its JSON. The index is the finding’s zero-based position in the review. Replies name the resulting comment with `replyToId`. Resolve that discussion with `pst resources activity resolve --resource '<resource-json>' --id <comment-id>`. Resolving a discussion records its disposition without editing the original review verdict.

Handoffs require one canonical installed harness/model target on a root comment and a separate explicit confirmation. Cancellation starts no session. Failures preserve the comment. Retries reuse the entry's linked session and execute only on the comment's original device.

## Extension API

Declare `activity: { comments: true, changes: true, outcomes: true }` on a resource kind, selecting only supported capabilities. `authorizeActivity` optionally returns `{ allowed, reason? }` for resource-scoped operations. `activityContext` returns `{ text }` for confirmed agent handoffs. Supply the resource's normal `resolveMany` command so missing or unavailable resources cannot be queried.

`ctx.activity` exposes `capabilities`, `query`, `get`, `publish`, `resolve`, `attach`, `readAttachment`, and `handoff`. The same methods are on `client.activity`, which additionally provides `watch` and `typing`. Use `client.activity.typing(resource, { participantId, thread, active })` with a participant UUID, a root comment ID (or `null` for a new comment), and a boolean. The host checks comment access and supplies the name. The optional `onTyping` callback on `watch` receives those fields, the name and a host-supplied `deviceId` over the shared stream. Group participants by device and participant ID. Ignore your own participant ID only when `deviceId` is `null` (local) and expire remote signals after four seconds. These signals never enter Activity history or trigger a history refresh. Only the resource owner can publish domain changes or call `ctx.activity.importEntry` to preserve historical authorship, timestamps and source references. Core stores outcomes; extensions interpret their workflow meaning. Existing `ctx.activity.record` remains supported for audit events.

Planner hand-ins and reviews are ticket Activity entries. Removing Agent Reports leaves saved reports and previously imported Activity entries in place.

## Read and acknowledge a changed resource

`pst resources changes query` reports the current indicator. To mark content as seen, first read it and then acknowledge the receipt returned for that read. Run these commands in the same project. A later revision stays marked.

```sh
pst resources changes query --resource '{"extensionId":"pstdio","type":"session","id":"SESSION_ID"}'
pst resources changes read --resource '{"extensionId":"pstdio","type":"session","id":"SESSION_ID"}'
pst resources changes acknowledge --receipt "$receipt"
```

*Updated at: 2026-12-09*
