# Lifecycle automation

Extensions automate work with commands, middleware, hooks, and schedules. This page explains how they fit together.

Commands are the unit of work. Middleware can change or reject a command before its handler runs. Hooks observe emitted events. Schedules invoke commands at configured times.

## Commands and middleware

Declare commands with `defineCommand` and middleware with `defineMiddleware`. Register them in the extension's `commands` and `middlewares` arrays.

A middleware handler receives `(ctx, params)`. It returns a decision from `ctx.commands`: `continue`, `patchParams`, `replaceParams`, `replaceInvocation`, or `reject`. Returning nothing also continues. There is no `next()` callback. Middleware can protect a transition only when the transition runs through the command it targets.

A registered command can use `ctx.commands.reject(details)` as a thrown Error's cause when a check fails before any write. If a write may have occurred, throw the original failure so the caller can reconcile its result. Older hosts can still display the Error's message.

To call another extension's command, use the command ref that extension exports. Tickets, statuses, tags, and attempts belong to the Planner extension, not to the core host.

## Events and payloads

Declare hooks with `defineHook({ id, event, run })` and register them in `hooks`. Use typed refs from `@pstdio/sdk/extensions`, including `projectEvents`, `workspaceEvents`, `worktreeEvents`, `sessionEvents`, and `gitEvents`. `commandEvent(ref, phase)` observes a command's lifecycle. `artifactChanged(mount)` observes direct edits to a watched artifact mount; see [Watched mounts](0021-artifact-mounts-and-storage.md#watched-mounts).

Callbacks receive the context and a typed payload. Payload fields use camelCase and include the resource identifiers needed to load further data. Use their exported types instead of assuming every event shares one payload.

Most hooks do follow-up work after a change was accepted. Provisioning is different: the host waits for `workspaceEvents.provision` hooks before it marks a workspace ready. `workspaceEvents.ready` is for setup after readiness.

## Schedules and durable work

Use `defineSchedule` to bind a cron schedule to a command. Register it in the extension’s `schedules` array. The host lists schedules from enabled extensions in **Settings → Project → Automations** under the extension’s name (RB 5.A.2). No separate settings panel is required. A project's automation toggle overrides the author's enabled default.

In a cloud project, assign each schedule to one device with
[`pst extensions automations`](../cli/0010-scheduled-automations.md). Only that device
runs it. Unassigned cloud schedules stay idle. Missed occurrences are recorded as
skipped when the device returns; they are not caught up. The assigned device never
falls back to another one. Assignment and enablement sync as normal project records.

For maintenance tied to an existing device, set `deviceRecordKey` on the schedule to the key passed to `ctx.storage.records.id(key)`. The host checks the `deviceId` in the extension’s project record before dispatch. A device assignment made through the host takes precedence. Without either assignment, only a confirmed local project can run the schedule. Deleted records and records with an invalid device block dispatch. Maintenance skips missed ticks. The command should recheck ownership before starting work (RB 9.A.53).

Use `ctx.automation.enqueue` for accepted work that needs a durable run record beyond the invoking request. See [durable automation](0007-durable-automation.md) for limits, cancellation, retries, and restart behavior. An unawaited promise is not durable execution.

## Logging

Log rejected middleware decisions with the command and resource IDs. Record command outcome and duration. Report hook failures at the event boundary; a failed background hook must not be presented as rollback of an already accepted change.

Never put credentials or connection secrets in logs.

## Examples

The [automation cookbook](../../guides/extensions/0003-automation.md) has complete middleware and hook examples. The [commands reference](0003-command-and-process-api.md) describes contexts and outcomes.

## Execution exit evidence

`ctx.sessions.get(id)` exposes optional `last_exit` evidence for the latest stopped execution. It includes `cause`, `startedAt`, and `endedAt`. Core writes this evidence with terminal status in the existing activity history. A resumed execution cannot inherit an earlier run's exit.

Causes include successful completion, explicit user stop, request abort, worker loss, timeout, failure, and unknown historical intent. A missing value is unknown evidence, not permission to restart a cancellation. Extensions own their recovery policy; core owns execution and stop intent.

Automatic continuation can supply `expectedRun` to `ctx.sessions.followup`. Pass the observed `status`, `startedAt`, and `endedAt`. The host compares them when it reserves execution or inserts queued work. A changed execution, including a user stop, rejects the continuation. Explicit follow-ups may omit this guard.

*Updated at: 2026-12-27*
