# Saved collection views

Custom extension screens can reuse the saved views of a native board or table. These views are project data. The dashboard, CLI, and extension commands use the same storage and validation.

## Records API

The staged SQLite API uses the SDK's `views(records, options)` helper. Declare a kind with `savedViewsKind` in the extension's `storage.kinds`, and reference that kind in the native collection's `body.views.kind`. The native API and extension commands then use the same extension-owned records. The SQLite runtime does not store a separate board-view table.

```ts
import { savedViewsKind, views } from "@pstdio/sdk/extensions";

// In defineExtension: storage: { kinds: { "saved-view": savedViewsKind } }
// In the native view body: views: { kind: "saved-view" }
const saved = views(ctx.storage.records, {
  kind: "saved-view",
  resolve: () => ({
    id: "example.tasks.view.tasks", // The native view's canonical ID.
    initialViews: [{ id: "all", title: "All", settings, filter, sorts: [] }],
  }),
});
const page = await saved.query({ kind: "view", id: "tasks" }, { limit: 50 });
```

Use the native view's canonical ID in `resolve`, including the extension identity. The helper keeps ordering and the default selection in that kind, initializes defaults with stable identities, and refuses deletion of the last active view. `query` returns bounded pages with `next`; pass it as `after` on the next call. Cursors belong to their original board and owner. `get` reads a view by identity within the resolved board. A removed board's views remain discoverable for cleanup while its extension is enabled; removing its final orphan allows fresh defaults if the board returns, without reviving deleted records.

Helper identities are owner-local Records IDs. The native HTTP API returns opaque complete addresses containing the project, owner and kind, so equal local IDs cannot alias another collection's row. Pass the IDs returned by that API back to its mutations; do not construct them or substitute a helper's local ID.

The host validates native settings and rules against current fields and conditionally cleans obsolete references. Unavailable field metadata leaves saved data intact. SQLite API integration and first-party callers are staged together; this does not change the default legacy runtime or publish a partial API release.

## Legacy API

The legacy API provides `ctx.views`. Pass a `ViewRef` for the native board or table. Local refs resolve inside the calling extension. Public refs can name another extension's collection.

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

*Updated at: 2026-12-11*
