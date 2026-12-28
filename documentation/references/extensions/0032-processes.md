# Processes

Run programs from an extension, keep them within the host's limits, and inspect the host process.

## Process Limits

The host owns every process `ctx.process.run` and `runOrThrow` start, and stops them when the
invocation that started them ends. This covers a command that returns, throws, or is cancelled.
Each command runs in its own process group, so stopping it also stops whatever it started.

- `timeoutMs` is a deadline. The host stops the child when it passes and the call throws.
- Combined standard output and standard error are capped at 8 MiB. The host stops the child and
  throws when a command passes the cap. Write large output to a file and read it back instead.
- Cancelling a command settles any `run()` it is waiting on and leaves no child process behind.
- A child still running when the command returns is stopped too, and its pending `run()` settles.

Windows cleanup reports surviving target processes when a tree cannot be stopped. Parent PIDs in
native diagnostics describe relationships; they do not identify children owned by the invocation.

`spawnDetached` is the exception. Its children are meant to outlive the host, so the extension
owns their lifetime.

## Streaming processes

`ctx.process.spawn(input)` (extension API 0.5.1) starts a child with
writable stdin and streamed stdout and stderr. Use it for long-running tools that you talk to while
they run, such as an agent CLI or a language server.

```ts
const child = ctx.process.spawn({ command: ["my-agent", "--stdio"], env: { MODE: "json" } });
await child.write(JSON.stringify(request) + "\n");
for await (const event of child.events()) {
  if (event.type === "stdout") handle(event.data);
  if (event.type === "exit") break;
}
```

`spawn` returns its handle at once:

- `started` settles when the child runs. It rejects with a coded error when the child cannot start.
- `exited` reports the direct child's `{ code, signal }` and never rejects. A child that never
  started reports `{ code: null, signal: null }`. `kill` and lifetime teardown own descendants
  after the direct child exits.
- `treeExited` confirms that the child and its descendants have exited and that output capture
  has finished. Unread output can keep this promise pending after `exited` when the stream hits
  its buffering limit. Read `events()` concurrently, or call `kill()` to discard unread output.
- `write(data)` writes to stdin in call order and waits for the pipe to accept the data. `end()`
  closes stdin after earlier writes; later writes reject.
- `kill(signal?)` stops the child and everything it started. On Unix the default is `SIGTERM`
  followed by forced cleanup after 500 ms. On Windows the host terminates the retained Job and
  reports the native exit code with a null signal. Once the host holds the target handle, `kill`
  resolves after confirmed cleanup. A remote stop attempt that has no confirmation after five
  seconds rejects. Call `kill` again on the same handle to retry. While a target is still opening,
  `kill` resolves at once, `started` rejects with `process_owner_closed`, and the host attempts to
  stop a late child in the background. A retired extension keeps its unconfirmed handles available
  for a later lifecycle cleanup attempt.
- `events()` yields `stdout` and `stderr` chunks as `Uint8Array` and always ends with one `exit`
  event. It has one consumer. Order is kept within each stream, but not between the two streams.
- `id` identifies the handle to your code. It is not an OS pid, and no host API accepts it. The
  backend's [worker](0002-manifest-and-installation.md#process-runtime) creates its own id.

The host keeps at most 8 MiB of unread output per child, shared by both streams. At that point it
stops reading, so the child blocks on its next write until you read more. Stopping the iteration
early does not stop the child; kill it or let its lifetime end. When the child exits by itself, its
remaining output is delivered before `exit`. A kill or an ended lifetime discards unread output and
does not wait for you to read it.

`lifetime` decides who owns the child:

- `call` (default) ends with the command, hook or schedule run that started it. In a harness, a
  child started by `start`, `resume`, `reattach` or a native command lives until cancellation or
  the turn's `done` settles. Other harness calls end their children when the call settles or is
  cancelled. A command-state watch ends its children when its release function runs.
- `extension` does not depend on the call after `spawn` returns, so a handler may return before the
  child starts. It ends when the extension is disabled or removed, its source content changes, the
  project is removed, or Prompt Studio shuts down. A rebuild that leaves the source unchanged keeps
  it. In a harness it lasts for that harness instance in the project. Workspace provider callbacks
  have no extension lifetime; their children start in the provider's process directory, as `run`
  does.

A spawn whose owner has already ended fails with `process_owner_closed` and starts nothing.

The child runs on a workspace target. Commands and hooks use their invocation's workspace; pass
`workspaceId` to choose another workspace of the same project. A harness session uses the workspace
supplied by the host. Detection and model calls without a workspace run on this device. A
workspace of another project fails with `process_target_unavailable`. `cwd` is a path on that target:
a relative `cwd` resolves against the workspace root, and a `cwd` never moves the child to another
target.

A remote workspace runs the child through its provider's `spawn` method. When the provider has
none, the call fails with `process_target_unsupported` and nothing starts on this device.
`envFromHost` is only available for local children. Each owner can have up to 256 remote processes
that are opening or awaiting confirmed cleanup. If `started` reports `process_target_unavailable`
for that limit, stop an earlier process and wait for cleanup before starting another.

The environment is the same as for `run`: the small runtime base, your `env`, and the host values
you request with `envFromHost`. The host replaces granted values with `[Redacted]` in the streamed
output, also when a value is split across chunks. A child whose grant is revoked is stopped first.

Error codes on `started`: `process_command_not_found`, `process_target_unsupported`,
`process_target_unavailable` and `process_owner_closed`.

### Remote workspace providers

A workspace type whose workspaces run elsewhere can add two optional methods:

- `spawn(ctx, { projectId, workspaceId, providerRef, process, signal })` returns a process handle
  with the same contract. `ctx` is the provider's own context. Observe `signal` to cancel opening
  the remote process if the caller stops it before the handle is returned. The host owns the
  returned handle and kills it when the caller's lifetime ends. Resolve `treeExited` when the target
  confirms the child and its descendants have exited and output capture has finished or discarded
  the remaining data. The provider's call and its local helpers stay open until that confirmation,
  a successful stop, or cancellation.
- `readText(ctx, { projectId, workspaceId, providerRef, path })` reads a UTF-8 text file on the
  target for `targetFiles.readText`. Expand `~` on the target.

Harnesses that can use a remote execution target set `cwdRequirement: "optional"`. Their start, resume, reattach, and message inputs receive `workspace.executionTarget`. A remote target contains the provider id and its opaque provider reference. It does not contain a local path.

### Target files

Harness contexts have `ctx.targetFiles.readText({ workspaceId, path })` for files that live with
the agent on the workspace target, such as native session history. `path` is native to the target:
`~` expands to the target's home, and a relative path resolves against the workspace root. A local
workspace reads from this device. A remote workspace reads through its provider's `readText`, or
fails with `target_file_unsupported`; the host never reads a local file instead. The workspace must
belong to the calling project. It reads with the same access as other extension file APIs and is
not a sandbox.

## Detached processes

Use `ctx.process.spawnDetached({ command, cwd, env, envFromHost })` for work that must continue
after Prompt Studio shuts down. It returns the child PID, starts an independent
process group, disconnects standard input/output/error, and releases the host's
process reference. The child survives both desktop Quit and `pst close`; it does
not delay runtime exit or appear as host-managed activity.

The extension owns the child's lifetime. Arrange a stop command or another
cleanup mechanism, and have the child write any required output to its own
storage. Desktop relaunch does not automatically reattach to detached work.

Use `ctx.process.run` or `runOrThrow` when the command should wait for output and
an exit code. Use the terminal API for an interactive session.

## Host environment values

A child started with `ctx.process` gets a small set of runtime variables, such as `PATH` and
`HOME`, plus the `env` you pass. It never gets the rest of the host environment. To pass a value
such as a provider key, request it by name.

1. List the name in `package.json` under `pstdio.processEnvironment`. See
   [Manifest and installation](0002-manifest-and-installation.md#host-environment-names).
2. Name it in `envFromHost` when you start the child:

   ```ts
   await ctx.process.run({ command: ["claude", "-p", prompt], envFromHost: ["ANTHROPIC_API_KEY"] });
   ```

`run`, `runOrThrow`, `spawnDetached` and `spawn` accept `envFromHost`. Before starting the child, the host
checks each name against the declaration and against the user's [grant for this project and source](0002-manifest-and-installation.md#host-environment-names). The call then fails, and no child starts, when:

- a name is not in `pstdio.processEnvironment` (`process_environment_not_requested`);
- the user has not allowed the name for this project, or the update needs fresh permission (`process_environment_not_granted`);
- the host cannot supply the variable (`process_environment_unavailable`);
- `env` also sets the name. `env` cannot replace a value requested with `envFromHost`.

A value saved in a project Settings credential field takes precedence over the launch
environment. The host stores it in the operating system credential manager, scoped to this
project and extension. Verified updates from the same registry in the same folder keep saved
values when the requested names are unchanged. If that entry is missing or locked, the child cannot start. Unlock the
credential manager or enter the value again in Settings. To forget the value, choose **Remove** next to the credential in the
extension’s settings and click **Save**. The host also revokes the name, so the child cannot
fall back to the launch environment.

Processes the host starts for a harness or a workspace provider in a project, such as an
availability check or a model list, get the names the user allowed for that extension and source in
that project without asking. A name with neither a saved entry nor a launch value is omitted. Outside a
project, for example at startup, they get none.

The value goes into the child's environment, and no `ctx` API returns it. The backend's own
`process.env` is a separate matter: the worker receives the host environment without reserved names,
so a provider key that starts Prompt Studio is visible there too. See
[Process runtime](0002-manifest-and-installation.md#process-runtime). The host replaces it
with `[Redacted]` in the child's `stdout` and `stderr` before returning them. That only prevents
accidental output: the extension chooses the command, so it can still pass the value on. Allowing a
name lets the extension use its value. When the user revokes the grant or narrows it, the host first stops the running children that
received it, including detached ones, and then retires the grant. A detached child that outlived a
host restart is not stopped by a later revocation.

`ctx.signal` is host cancellation, not command lifetime. It aborts when the host cancels the
command, and stays open when the command simply returns, so a command can hand it to work the host
keeps running afterwards, such as a session started with `ctx.sessions.create()`.

## Host load limits

The host shares one database and one API process among the workbench, core and every extension.
It keeps them responsive when an extension does a lot of work at once.

- Database work started by your handler code belongs to your extension. That covers commands,
  middleware, private handlers, hooks and workspace provider callbacks. Work the host does around
  them, and calls from extension webviews to host routes, is core work. Core work goes ahead of
  queued extension work. When both keep queuing, extensions still get one turn for every four core
  turns. Extensions take turns with each other, so one extension's queue does not delay another's.
  Your own calls keep their order, and a transaction runs as one unit.
- Before extension work runs, the host lets the event loop take a turn once about 10 ms of
  continuous database work has passed. Health checks, cancellation and other requests are answered
  during an extension's long burst. A single long statement or transaction is not split, so keep
  transactions short.
- One extension can run at most 256 commands at once, across all projects. A command's nested
  `ctx.commands.execute` calls to the same extension share its place while the original command
  is active. Deferred work after the command finishes or is cancelled needs a new place, as do
  hooks outside an active command of that extension. A new command over the limit returns
  `{ ok: false, status: "rejected", code: "extension_overloaded" }` before its handler starts, so it
  made no changes. Its diagnostic gives `metadata.retryAfterMs` as a hint for callers that retry. The
  host does not retry it for you. A cancelled command frees its place even if its handler ignores
  `ctx.signal`.

These limits apply to database work. Extension code still runs in the API process, so synchronous
CPU work, such as a long loop, still blocks the host until the backend process boundary in ADR 0058
ships. Use bounded batches instead of `Promise.all` over hundreds of storage calls.

## Host diagnostics

`ctx.diagnostics.capture(input)` (extension API 0.5.1) profiles the
Prompt Studio API process, which runs the host's routes and services. It also collects the
[runtime operations](0027-performance-diagnostics.md#backend-operation-instrumentation) the host
publishes during the capture, such as database queries. Extension backends run in their own
[workers](0002-manifest-and-installation.md#process-runtime), so profiling inside a handler, or
subscribing to the operation channel there, sees only that worker.

```ts
const { summary, data } = await ctx.diagnostics.capture({ kind: "cpu", durationMs: 15_000, signal: ctx.signal });

await ctx.diagnostics.capture({
  kind: "armed",
  durationMs: 60 * 60_000,
  cpuPercent: 60,
  checkpoint: (data) => ctx.extensionFiles.writeText("spike.json", JSON.stringify(data)),
});
```

| `kind` | Records | Limit |
| --- | --- | --- |
| `cpu` | A V8 CPU profile in `data.profile`. `summary.unit` is `samples`. | `durationMs` up to 60,000 |
| `coverage` | Function-call counts in `data.coverage`. `summary.unit` is `calls`. | `durationMs` up to 60,000 |
| `armed` | Samples host CPU every 2 seconds while profiling in windows of about 30 seconds. It stops when one sample reaches `cpuPercent` (a percentage of one core, up to 10,000) or when `durationMs` passes. `data.profiles` keeps the latest two windows. | `durationMs` up to 24 hours |

- `summary` lists the 20 most frequent functions with memory before and after. `data` holds the
  complete evidence, the host pid and the operation trace: the latest 60 seconds, at most 1,000
  events and 512 KiB, with `dropped` counting the rest.
- `checkpoint(data)` runs after each armed window and at the end, so evidence survives a host that
  stops mid-capture. One write runs at a time; a newer checkpoint replaces one still waiting, and
  `data.skippedCheckpoints` counts them. The host releases the profiler and operation subscription
  when recording ends. A rejected checkpoint fails the capture. Final checkpoint writes have 30 seconds
  to finish after recording ends, then the capture rejects with `diagnostics_checkpoint_timeout`.
- Aborting `signal`, cancelling the invocation, or the invocation ending stops the profiler and
  rejects with the abort reason.
- One recording uses the host profiler at a time. An overlapping recording rejects with `diagnostics_busy`. Invalid input or a
  duration above the limit rejects with `diagnostics_invalid_input`.
- All publishers use the same permission rule: capture requires the active accepted
  revision of a verified install from the host's configured registry. A manifest
  publisher name, a checkout or an arbitrary folder cannot grant access. Other
  sources reject with `diagnostics_forbidden`. Profiles expose host source paths,
  call stacks and runtime identifiers.

*Updated at: 2026-12-27*
