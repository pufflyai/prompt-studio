# Commands

Commands are the operations an extension offers. This page covers commands, parameters, CLI access, streaming output, middleware, and hooks.

These topics have their own pages:

| Page | Topics |
| --- | --- |
| [Processes](0032-processes.md) | Running programs, process limits, host environment, host diagnostics |
| [Connections](0033-connections.md) | Credentials, OAuth sign-in, MCP calls |
| [Files, workspaces, and account](0034-context-services.md) | Files, workspaces, providers, Cloud account, extension installs |
| [Agent sessions](0035-sessions.md) | Creating, following, queueing and searching sessions |

## Commands

Commands are executable operations used by the CLI, dashboard menus, command palette, schedules, automations, and other commands.

Set `automation: true` on commands that your extension can submit as durable jobs through `ctx.automation.enqueue`. The host checks ownership and validates the declared parameters before accepting a job.

From extension API 0.4.1, a command can set `copyResultToClipboard: true` to copy its successful text result when invoked from the dashboard. Return a string from `run`; other result types show an action error. The host starts the clipboard write during menu selection, before waiting for the command. Clipboard permission failures use the action's normal error surface. CLI and API calls return the text without changing a clipboard. It needs extension API 0.4.0 or later.

```ts
import { defineCommand } from "@pstdio/sdk/extensions";
import { defineExtension, params } from "@pstdio/sdk/extensions";

export default defineExtension({
  commands: [
    defineCommand({
      id: "publish",
      title: "Publish release",
      description: "Create release notes and run the publish workflow.",
      cli: true,
      params: {
        version: params.text({ label: "Version" }),
      },
      async run(_ctx, commandParams) {
        return { ok: true, version: commandParams.version };
      },
    }),
  ],
});
```

Use `params.template({ type: "ticket" })` when a command selects a template. The dashboard lists templates from the
matching extension-owned template type and renders a dropdown. Use `params.resource({ resourceType: "workspace" })`
for project resources. A command with one required resource parameter opens the native, virtualized
resource search. It combines registered resources with matching `commandPaletteResources` providers,
refreshes from their declared events, and preserves the complete selected reference (including owner,
project and device) as the command argument. Selection executes the original command in its captured
viewer context, rather than activating the provider's ordinary navigation target. Other forms keep
resource fields beside their remaining parameters. Providers may page their public data to honor the
requested aggregate `limit`; More resources retains the current query and focus.

Use `params.workspace({ providers: ["pstdio.worktree"] })` when a command creates a workspace. The dashboard shows
the same fields as **Create workspace**: a workspace type, then that provider's parameters, such as **Base branch** for
a Git worktree. The command receives `{ providerId, params }` and passes it to `ctx.workspaces.create`. Leave out
`providers` to offer every workspace type. On the CLI, pass the value as JSON:
`--workspace '{"providerId":"pstdio.worktree","params":{"base":"main"}}'`. `harness` and `resource` params also accept
JSON on the CLI.

### Discover commands

Call `const entries = await ctx.commands.discover(search)` in a command, hook or
other extension context with command helpers. Results include your own matching
commands and are sorted by extension ID and local command ID. Each entry has
`extensionId`, `extensionName`, `title`, optional `description` and a qualified
`command`. Use `await ctx.commands.execute(entry.command, { params })` for normal
validation, middleware and a typed outcome. An empty list means no provider matches.

API clients can filter the project command list with
`client.extensions.listCommands(projectId, { implements: contractRefId(search) })`.
The HTTP query parameter is `implements`. It matches a full contract ID such as
`example.dashboard.contract.data-source.query`.

## Command-backed choices

A `select` or `multi-select` parameter can use a fixed option array or a command
that returns an array of records. Set `valueField` and `labelField` to the string
fields in those records. The command must be registered in the extension.

```ts
const locales = defineCommand({
  id: "locales",
  title: "List locales",
  params: { region: params.text() },
  run: (_ctx, { region }) => region === "us"
    ? [{ id: "en", name: "English" }]
    : [{ id: "de", name: "German" }],
});
const input = {
  region: params.text({ required: true }),
  locale: params.select({
    required: true,
    options: {
      command: locales.ref,
      valueField: "id",
      labelField: "name",
      params: { region: params.valueOf("region") },
    },
  }),
};
```

The command dialog loads choices when it opens and when a referenced sibling
parameter changes. It shows loading, retry and empty states, ignores stale
responses, and clears choices that are no longer available. Unknown sibling
fields and dependency cycles produce extension diagnostics. Dependencies must
refer to fields in the same input schema.

A sibling with `resolvedFrom: "resource"` stays hidden in the dialog, but
`params.valueOf` can still reference it. Choices and submission use the same
value: an explicit action argument takes priority over the active resource.
Opening the dialog for another resource loads choices for that resource.
Dashboard commands also resolve these hidden values before dispatch when no
parameter form is needed. Explicit action arguments still take priority.

Workspace provider `params` support the same command-backed choices in Create
workspace and in nested `workspace` command fields. Changing the provider cancels
its pending option requests. Changing an instance refreshes its dependent
templates, and submission waits for the current choices.

The dialog accepts only current choices unless `allowCustomValues: true` is
set. This validation belongs to the dialog. The command runtime does not call
option commands again. Commands must enforce their own business rules. CLI and
API callers pass explicit values as before; CLI help marks these parameters as
`command-backed` and does not load choices or prompt interactively.

Workspace providers must validate instance and template ownership in `create`.
Choice lists help discovery; they do not authorize a resource. The host still
checks required fields, value types, fixed choices, and provider availability.
Harness params and Kanban create-row forms require fixed options.
Fixed choices keep their string `label` fallback and can add `localizedLabel: l10n("stable.key", "Default copy")`. The dashboard translates the display label while option values stay unchanged across locales.

## CLI contributions

Set `cli: true` to expose a command as `pst <publisher>.<name> <command-id>`. Dots in the local command ID become path segments: extension `acme.bookmarks` and ID `links.add` produce `pst acme.bookmarks links add`. Installing and enabling the extension makes its CLI paths available in that project.

Use a CLI contribution object to choose the path inside the owning extension namespace or add examples:

```ts
cli: {
  path: ["links", "add"],
  examples: ['pst acme.bookmarks links add --title "Prompt Studio" --url https://prompt.studio'],
},
```

`path` is relative to the full extension ID. Extensions cannot register global shortcuts or claim another provider's namespace. The extension API 0.5.0 release removes `globalAliases`; remove that field and update command examples to use the qualified namespace. Host-managed deprecated namespace paths remain available during identity upgrades. `cli: true` does not by itself add a palette entry or toolbar action; declare those separately and point them to the same command.

### Help and parameter flags

Run `pst --help` inside a linked project folder to list its enabled extension namespaces. The runtime must be reachable; otherwise, top-level help shows only core commands. `pst <namespace> --help` lists CLI paths, and command help shows the provider, command ID, options, aliases, and examples. Namespace and command calls can target another project with `--project-id <project-id>`.

Parameter names become flags in kebab-case: `noteId` becomes `--note-id`. The shared declarations define both the command's inputs and the dashboard form fields.

| Parameter type | CLI input |
| --- | --- |
| Text, select, template | `--title "Meeting notes"` or another scalar value |
| Number | `--count 3` |
| Boolean | `--archived` for true, `--archived=false` for false |
| List | Repeat the flag: `--tag docs --tag release` |
| JSON, harness, resource, workspace | Pass quoted JSON, such as `--workspace '{"providerId":"pstdio.worktree","params":{"base":"main"}}'` |

Missing required flags are rejected before execution. The host validates command parameters and runs the command middleware for the invocation.

### Results and agent access

Without `--json`, success prints the command's returned value as JSON. With `--json`, the CLI prints the full execution response. Check `outcome.ok` before reading `outcome.value`. Failure or rejection exits with code 1.

Return IDs and relevant state from mutating commands, and expose read or list commands when callers need to check the result. An agent can then discover an operation, run it, inspect its response, and continue without scraping the dashboard.

## Stream command output

Declare a JSON chunk type with `streamOf` and await each write:

```ts
import { defineCommand, streamOf } from "@pstdio/sdk/extensions";

export const progress = defineCommand({
  id: "progress",
  title: "Progress",
  cli: true,
  stream: streamOf<{ done: number; total: number }>(),
  async run(ctx) {
    for (let done = 1; done <= 3; done++) {
      ctx.signal?.throwIfAborted();
      await ctx.stream.write({ done, total: 3 });
    }
    return { total: 3 };
  },
});
```

`ctx.stream.write` waits for the reader. A chunk over 64 KiB of serialized JSON rejects with `command_stream_chunk_too_large`; later writes still work. The runner limits queued socket writes to 256 chunks or 1 MiB. Once the reader stops, writes reject with `command_stream_closed` and `ctx.signal` is aborted. Pass that signal to other long-running work.

Ordinary command execution, hooks, schedules, automation, and nested `ctx.commands.execute` calls discard chunks and keep their normal final outcome. Streaming a command without a declaration fails with `command_not_streamable`.

HTTP SDK callers use `client.extensions.stream(commandId, { projectId, ...body }, { signal })`. Its async iterable yields `{ type: "data", data }` and a final `{ type: "end", response }` containing the full command response. Break the loop or abort the signal to release the subscription.

See [streamed webview commands](0005-webview-and-storage-api.md#streamed-commands) and [the transport decision](../../adrs/0065-stream-command-results-over-the-shared-client-stream.md).

## Command outcomes

Command outcomes are a validated union. `ok: true` requires `status: "success"`; rejection and
error outcomes have `ok: false`. Both failure variants carry `code?`, `reason`, `data?`, `cause?`,
`error?`, `diagnostics?` and `notices?`. Serialized errors keep nested causes. Notices and diagnostics
also apply to successful outcomes. The kernel, HTTP and webview use this same contract.

A recoverable rejection, such as `stale_revision`, keeps its data on every path. Commands inspect
`ctx.commands.execute(...).status`. The SDK HTTP client returns `{ commandId, extensionId, outcome }`.
Webview `client.commands` returns the value or throws `CommandOutcomeError`; read its `outcome`
for the complete rejection. `getCommandValue(outcome)` provides the same throwing behavior.

`unwrapCommandOutcome` is deprecated. Use `getCommandValue` or check the outcome explicitly.
The SDK `execute` result retains the old optional fields for source compatibility.
New code narrows `outcome.ok` or `outcome.status` before reading variant-specific fields.

## Resource mutation previews

A command can declare `resourceMutation` for a dashboard resource rename or removal. It names the resource type and the parameter containing its ID. A rename also names the parameter containing the new label.

```ts
resourceMutation: { kind: "rename", resourceType: "note", idParam: "noteId", labelParam: "title" }
// Removal uses: { kind: "remove", resourceType: "note", idParam: "noteId" }
```

The dashboard previews the change in navigation, tabs, and breadcrumbs while the command saves. Removal asks for confirmation first. Failure restores the affected resource. Writes for the same resource are ordered, and a failed earlier action cannot undo a newer preview. The preview stays until the mounted resource views refresh. The command still owns validation, persistence, and refresh events. API and CLI calls run the command directly, without a UI preview or confirmation. Commands without this declaration keep their existing behavior.

## Middlewares And Hooks

Middleware attaches to a command and runs before the command handler. Use it for gates and command-shaping logic: validation, default params, context normalization, and rejections with user-facing reasons.

```ts
import { commandRef, defineExtension, defineMiddleware } from "@pstdio/sdk/extensions";
const createTicket = commandRef.forExtension({ publisher: "pstdio", name: "pstdio-planner" })<{ title?: string }>(
  "create-ticket",
);
export default defineExtension({
  middlewares: [
    defineMiddleware<{ title?: string }>({
      id: "require-title",
      command: createTicket,
      async run(ctx, commandParams) {
        if (!commandParams.title) {
          return ctx.commands.reject({
            code: "missing_title",
            reason: "Title is required",
          });
        }
      },
    }),
  ],
});
```

Middleware may return `ctx.commands.continue()`, `patchParams()`, `replaceParams()`, `replaceInvocation()`, or `reject()`. Returning nothing is treated as continue.

Hooks observe emitted events. Use them for follow-up automation after something has happened: status sync, worktree cleanup, session creation, notifications, activity records, or command lifecycle reactions. Hooks cannot mutate or veto the operation that emitted the event.

```ts
import { defineExtension, defineHook, sessionEvents } from "@pstdio/sdk/extensions";
export default defineExtension({
  hooks: [
    defineHook<{ sessionId: string }>({
      id: "record-started-session",
      event: sessionEvents.started,
      async run(ctx, event) {
        await ctx.storage.set("lastSessionId", event.sessionId);
      },
    }),
  ],
});
```

Prefer exported event refs such as `sessionEvents.started` and
`workspaceEvents.created`, `workspaceEvents.ready`, and `worktreeEvents.removed`.
The host awaits `workspaceEvents.provision` handlers before marking a local workspace ready.
The core host emits no ticket events. Tickets belong to the Planner extension, so ticket automation
uses Planner's commands or their lifecycle events. Use
`commandEvent(providerCommands.someCommand, "completed")` or another command lifecycle phase
when a hook should react to a command outcome.

## Durable background work

Use `ctx.automation.enqueue({ command, input, key })` for work that lasts longer than a request. Read runs with `get` and `list`, and cancel them with `cancel`. Runs are scoped to the calling extension and project. Use `ctx.process` only for work the caller awaits. See [Durable work](0007-durable-automation.md) for command flags, status events, restart behavior, and limits.

## Diagnostics

Diagnostics should include the extension id when known, the source path, and project/repo context where relevant. If the entry module fails to import, the package still loads with empty contributions and an `extension_import_failed` diagnostic so the dashboard can show the package identity and error.

Warnings are actionable even when the extension still loads. For example, `extension_icon_unknown` means a contribution named an icon the host does not ship; the contribution loads, but the dashboard shows a fallback icon. Composition errors such as `invalid_placement` (a placement has an invalid shape) and `invalid_page_slot` (a page slot has an invalid shape) drop the invalid contribution and keep the rest of the extension loading. `invalid_view_content` drops one composed action, panel or `Live` and keeps the view and its other controls. Invalid declarations report the extension, contribution, field path, and expected contract. Nested unknown fields are rejected.

## Migrating from older API versions

Before `0.1.0`, the extension API used `1.0.0-alpha.N` versions. An extension written for an older alpha needs these changes. See [API versioning](0014-api-versioning.md) for the current scheme.

### Changes in 1.0.0-alpha.12

Native-history harnesses must implement `recoverMessages(ctx, { knownMessages, nativeMessages, cwd, workspace })`. Return `{ kind: "recovered", messages }`. Returning `{ kind: "conflict", category }` makes the host continue from the saved conversation, so prefer the saved side inside a harness instead of returning a conflict. A failed native read must throw; returning `[]` declares a successful empty history. Use the SDK's pure ordered-history helpers and keep provider-specific comparisons in the harness.

Every harness event sink now provides `getMessages()`. Full-snapshot providers must read it after asynchronous polling and compose any harness-generated metadata before synchronously publishing the replacement. Root replacements remain authoritative. When a snapshot cannot be composed safely, a provider must leave the readable messages unchanged.

### Changes in 1.0.0-alpha.14

Navigation and resource removal use explicit context APIs. The host no longer interprets a command's returned value as a navigation target or a deletion report. Return ordinary data to the caller.

- Call `ctx.navigation.open(target)` from commands and interaction callbacks. Table and kanban row activation callbacks return void. Navigation still uses the existing target types and dispatcher, applies only after successful UI execution, and does not affect dashboards during headless execution.
- After deleting data, call `await ctx.resources.removed(resource)`. This reports the committed removal to every connected client, independently of command success. Keep missing-resource handling and update-only writes so a stale save cannot recreate deleted data.
- Remove imports of the workbench's `toWorkbenchNavigationTargetResult` and `isExtensionNavigationTarget` aliases. Use the SDK's `isNavigationTarget` for explicit target validation and `toWorkbenchNavigationTarget` when adapting a target to the workbench.

*Updated at: 2026-12-27*
