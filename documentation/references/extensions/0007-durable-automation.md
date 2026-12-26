# Durable work

Use `ctx.automation` for work that lasts longer than the request that starts it. In API 0.7 the host tracks each run in memory. Closing the dashboard leaves work running. Stopping the host loses the queue.

Use `ctx.process` for work the caller awaits. A detached process has no durable run record.

Declare the worker command with `automation: true`. A command can enqueue only a worker owned by the same extension.

```ts
const run = await ctx.automation.enqueue({
  command: executeRun.ref,
  input: { params: { runId } },
  key: runId,
});

const current = await ctx.automation.get(run.id);
const active = await ctx.automation.list({ status: ["queued", "running"] });
await ctx.automation.cancel(run.id);
```

`command` accepts a command ref or a fully qualified command ID. `input` accepts only `workspaceId`, `params`, `resource`, and `metadata`. Command parameters are validated before a new run is admitted. Pass `workspaceId` when the worker needs a workspace. The worker gets a normal command context, `source: "automation"`, and `ctx.signal` for cancellation.

The host registers the run before returning. Closing a panel or reloading the dashboard does not cancel it. `get`, `list`, and `cancel` use the caller's extension and project. `get` returns `undefined` for an unknown or foreign run. `cancel` rejects unknown or foreign runs. `list()` includes all statuses; an empty status array matches no runs.

The required `key` is unique within the extension, project, and command. Repeating a key with the same input returns the existing run, including a finished run or a run whose worker is no longer available. Different input rejects with `idempotency_conflict`. Use a new key for new work or a retry of a finished run.

## Delayed execution

Pass the optional ISO timestamp `notBefore` beside `command`, `input` and `key` in `ctx.automation.enqueue`.

```ts
await ctx.automation.enqueue({
  command: executeRun.ref,
  input: { params: { runId } },
  key: runId,
  notBefore: "2026-12-26T15:00:15.000Z",
});
```

The host stores the deadline with the input and leaves the run `queued` until then. Repeating an idempotency key requires the same deadline. `get` and `list` expose `notBefore` when present. Cancellation removes the pending wake-up without executing the command. If the host stops before the deadline, the extension must schedule the work again when the host returns. A clock adjustment cannot dispatch a run before its deadline. Extensions must validate their own current domain state again when a delayed command runs.

Publish the supporting host and SDK before adopting delayed enqueue in separately released extensions. An SDK update alone does not upgrade the host.

## Refreshing a view

Add the event ID `${ctx.extensionId}.event.automation-run-changed` to the view's `refreshEvents`, using the extension's known ID in its declaration. For example:

```ts
refreshEvents: ["example.experiments.event.automation-run-changed"]
```

The host emits this event for queued, running, succeeded, failed, rejected, and cancelled transitions. Its payload includes `runId`, `commandId`, and `status`. Hooks and native view refreshes use the normal extension event dispatcher. The event name is scoped to the extension that owns the run. It contains no input, result, or error details.

## Recovery and limits

After a host restart, run IDs and idempotency keys from the previous process are unknown. Save domain checkpoints, progress and large outputs in extension storage or artifact mounts. Check for completed effects before submitting work again. An external action might have succeeded before the interruption.

Cancellation aborts `ctx.signal` and waits for command cleanup. A cancelled worker settles as `cancelled`. If cleanup is still pending, cancellation returns `automation_cancellation_pending`; read the run again to see when it finishes. Graceful host shutdown also cancels active runs.

- Input: 64 KB, including the command ID and input envelope.
- Result: 64 KB. Error: 8 KB.
- Idempotency key: 1 to 200 characters.
- Admission: 60 new runs per minute per extension and project by default. The `PSTDIO_AUTOMATION_RUNS_PER_MINUTE` environment variable changes the limit.
- The host keeps up to 1,000 runs. It evicts the oldest finished runs when it needs space and expires them after 24 hours. Keys can be reused after eviction.


*Updated at: 2026-12-26*
