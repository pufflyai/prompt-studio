---
"@pstdio/sdk": minor
"pstdio": minor
---

Build an extension view in one of two ways: `kind: "composed"` with Prompt Studio's components, such as `Table`, `Kanban`, `Controls` and `Panel`, or `kind: "webview"` for your own page. Rearrange a component by listing its parts, such as `Kanban.Toolbar` and `Kanban.Content`. Declare what a resource offers with `actions` on its resource kind, and add actions to sessions and workspaces with `extendResourceKind`. A status bar popover shows its view's title and buttons in a header.

This replaces the built-in view kinds such as `kind: "kanban"`, `toolbarActions`, `rowActions`, `selectionActions`, `viewMenus`, `menus`, `menuSlots` and `defineSlot`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.
