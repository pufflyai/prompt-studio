# Saved collection views

Saved queries belong to a project. Extension commands, the CLI and the dashboard share the same records, defaults, validation and change events.

## Register a collection without a view

Use a host and published SDK with `defineCollection` (extension API `^0.6.8`). Declare both commands in the same extension. The fields command takes no parameters and returns `{ fields: CollectionField[] }`. Each field needs a unique ID, a label, a kind, and explicit `filterable` and `sortable` flags. Supply option values and labels for enumerations. The query command owns its input, output and authorization. Discovery never runs it.

```ts
import { defineCollection, defineCommand, defineExtension } from "@pstdio/sdk/extensions";

const fields = defineCommand({
  id: "tasks.fields", title: "Task fields", readOnly: true,
  run: () => ({ fields: [{ id: "title", label: "Title", kind: "string", filterable: true, sortable: true }] }),
});
const page = defineCommand({
  id: "tasks.page", title: "Tasks", readOnly: true,
  run: () => ({ rows: [] }),
});
const tasks = defineCollection({
  id: "tasks", fields: fields.ref, query: page.ref,
  defaultQuery: { sorts: [{ attributeId: "title", direction: "asc" }] },
});
export default defineExtension({ collections: [tasks], commands: [fields, page] });
```

Inside a command, call `ctx.views.list(tasks.ref)`. Use a scoped project client for other access. A failed field read leaves saved conditions intact. Read-only commands can still be subject to authorization checks.

## Migrate a native board

Give the collection the same local ID and owner as the existing board. The project keeps the installed extension ID and local board ID as its storage key. Both `publisher.name.collection.tasks` and `publisher.name.view.tasks` resolve to one entry. A matching native view supplies the initial display settings. The collection supplies the field schema and query defaults. Duplicate collection declarations fail validation.

Existing `ViewRef` callers continue to work after removal of the native view. Keep the existing settings format while supporting rollback. Switch presentations in a test project and check the same saved IDs, filter, default and order through the CLI before removing a native view.

```ts
const board = { kind: "view", id: "tickets" } as const;
const saved = await ctx.views.list(board);
const created = await ctx.views.create(board, {
  title: "Ready work",
  filter: {
    conjunction: "and",
    rules: [{ attributeId: "status", condition: "is-any-of", value: ["ready"] }],
  },
});
await ctx.views.update(board, created.id, { title: "Team work" });
await ctx.views.setDefault(board, created.id);
await ctx.views.reorder(board, [created.id, ...saved.views.map((view) => view.id)]);
await ctx.views.remove(board, created.id);
```

The project API validates filters and settings against the collection's fields. Update and removal check that the saved view belongs to the requested board. A board must retain one view. No database migration or extension-owned copy of the views is needed.

Webviews call extension commands through `createWebviewClient`. Subscribe to `viewDataEvents.boardViewsChanged` and reload the views when a view or its default changes. The host coalesces these notifications per project.

## Shared header

`@pstdio/ui/collection-view` exports the same header used by data tables and Kanban:

- `CollectionViewBar` renders saved view tabs, search, filters, and a supplied display control.
- `useCollectionViews` selects the saved views and follows changes from another client.
- `useCollectionViewStore` owns the active view and its unsaved edits.
- `filterRowsByView` evaluates the shared filter rules. `withTitleField` includes the title field.
- `searchRows` searches the visible text supplied by the renderer.
- `ViewBarPopover` provides the shared popover shell for custom display controls.

Extension commands can import `filterRowsByView` and `withTitleField` from `@pstdio/ui/collection-view-model` without loading React components.

Provide a `CollectionViewsSource` backed by `ctx.views` commands. Keep search and selection local. Keep the collection's saved settings, filters, and sorts in the project API. A custom presentation can share a native collection's filters while retaining its own display preferences.

Dragging a table header updates the same column order as the Display menu. To reorder with the keyboard, focus a header, press Space, move it with the arrow keys, and press Space again. Save the view to share its column order. Drag the right edge of a header to resize it for the current table. Double-click the divider or press Home while it is focused to reset its width. Select the active sort again to restore the original row order.

See [the collection header stories](../../../packages/ui/examples/gallery/recipes/collection-view.canvas.tsx) for props and interactions, and [ADR 0060](../../adrs/0060-shared-project-board-views.md) for storage ownership.

*Updated at: 2026-10-30*
