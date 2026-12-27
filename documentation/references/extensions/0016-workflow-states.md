# Workflow states

Show workflow states, such as Todo and Done, on a board or table. Your extension owns the states and the way people edit them.

## Return choices from the collection query

Save each state as a record with a stable ID. Read the states in the collection query and
return their labels, colors, icons, and order as enum options:

```ts
const attributes = [{
  id: "state",
  label: "State",
  type: {
    kind: "enum" as const,
    options: statuses.map((status) => ({
      value: status.id,
      label: status.label,
      color: status.color,
      icon: status.icon,
    })),
  },
  filterable: true,
  groupable: true,
  sortable: true,
}];
return { rows, attributes, boardColumnConfigs };
```

Return options in the intended column order. Use `boardColumnConfigs`, keyed by
the same IDs, for column colors, create actions, and column actions.
Keep the attribute ID and row values stable so saved views continue to group
and filter on the same values. Renames change labels, not IDs. Deleted options
follow normal saved-view cleanup; filters on remaining IDs are retained.

Do not add another options store. The query result carries the current choices.
After a mutation, emit the extension's existing change event so the host refreshes
the collection query. See [renderer refresh](0012-renderer-edit-refresh-lifecycle.md).

## Own the editor and commands

Provide a settings panel using `defineSettingsPanel`. Its view calls public
commands defined with `defineCommand`. Use those same commands from the CLI.
Defaults, ordering, deletion fallback, ticket reassignment, and bulk-save rules
belong in the extension operations called by those commands. A default remains
extension data; it is not an enum option property.

The ownership decision is recorded in
[ADR 0066](../../adrs/0066-planner-owns-workflow-statuses.md).

*Updated at: 2026-12-27*
