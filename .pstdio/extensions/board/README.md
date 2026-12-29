# Board

Board is a repository-only prototype for trying the live APIs. It needs published SDK and UI versions with live resources and shared board controls before the prototype can run from a clean install. Keep it out of PSX until it is complete and approved for release.

Choose **Board** in the project sidebar or run `pst pstdio.board open`. Each project has one shared board. The starting rectangle is editable. Open **Shapes** to search and add a shape, or insert a note, text or arrow from the toolbar. Double-click an item to edit its text. Press Enter to save, Shift+Enter for another line or Escape to cancel. Drag a corner to resize. Use the selection toolbar for color, duplicate and delete. Choose **Pan** to move the viewport over shapes.

## Try a live review

1. Open the same shared project and board in two visible windows. Choose **Join live → Join live view** in each. Two members see aliases. Two views of the same member show **1 here · 2 views**.
2. Select an item and choose **Highlight selection**. Drag slowly, turn a corner, then press Escape. The other window should see the pointer and temporary outline, then the original position. Drop to save. Reload to check the saved shape.
3. Choose **Share my view**. In the other window choose **Follow**, **Stop following**, then **Return to my view**. Try hiding pointers. Leave and rejoin without reloading. The old highlight should not replay.
4. Saved shapes use extension storage. Moving a shape changes only its position. Resizing commits the new bounds on release. Text and color are saved separately. Edits to the same field can replace each other. Live cursors, selections and cameras are temporary. Local projects can edit without live access.

Run `bun install --frozen-lockfile` from the repository root and open this checkout with a host that supports live resources. In `.pstdio/extensions/board`, run `bun run typecheck` and `bun test ./src`. The Canvas example is `src/board.canvas.tsx`.
