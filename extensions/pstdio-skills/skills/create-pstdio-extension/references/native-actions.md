# Actions and dynamic choices

An action runs a command. Declare it once, where it belongs:

| What it works on | Declare it as |
| --- | --- |
| The whole view | `<Action subject="view" command={add.ref} icon="plus" />` beside the main component |
| One row | `<Action subject="row" … />`. The command receives `rowId`. |
| The selected rows of a `Table` | `<Action subject="rows" … />`. The command receives `rowIds`. |
| A resource, wherever it is shown | An entry in `actions` of `defineResourceKind`. The command receives `ctx.resource`. |
| Data that changes | `<Action>` inside `<Live>`, with a `command` or a target in `open` |

Every action of the whole view is in the menu beside the page's name or on the view's tab. A button in the header is an addition, and it doesn't always make sense. Keep it for an action that people use often on this view. Otherwise set `placement="menu"`, for example for a cleanup command, for New and Switch in a chat, or when the button would need a row of its own.

Buttons are extra small and show only their icon by default. Use `variant="primary"` for at most one action of a view; it also shows the label. A command with parameters opens a form. Actions stay available on an empty view. See [Compose actions and panels](https://prompt.studio/docs/references/extensions/composed-views/#compose-actions-and-panels) and [Actions on a resource](https://prompt.studio/docs/references/extensions/composed-views/#actions-on-a-resource).

Row and selection actions pass IDs, not rows; see [table and board actions](extension-api.md#table-and-board-actions-receive-ids-activation-receives-the-row).

## Choices from a command

For selects in a command form, `options` accepts a fixed array or `{ command, valueField, labelField, params }`. The option command returns records with string value and label fields. Use `params.valueOf("field")` in source arguments to refresh choices when a sibling changes. The dialog handles loading, retry, empty results, cancellation and stale results. `allowCustomValues: true` lets users enter values as well as choose offered ones. Otherwise a selection must belong to the latest result. The runtime does not repeat this lookup, and CLI callers still pass explicit values; help marks command-backed fields.

Workspace-provider forms support command-backed choices and sibling dependencies in Create workspace and nested `workspace` command fields. Providers must validate resource ownership in `create`; choice lists do not authorize a resource. Use fixed options on harness and board create-row forms. Those forms do not use the command dialog. For a complete example, see [command-backed choices](https://prompt.studio/docs/references/extensions/command-and-process-api/#command-backed-choices).
