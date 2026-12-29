---
"@pstdio/sdk": minor
"pstdio": minor
---

A panel that you declare with `definePlacement` now opens each item in its own tab: a preview until a person pins it. The `cardinality` setting of its `binding` is gone. For one panel that follows the selection on a page, put `<Panel>` in the page's view. Installed extensions keep working, and the setting in them no longer has an effect.

You can drag the tab of an item onto Main when the extension has a page for that kind of item. Extensions no longer need to connect the two with `panelView`.
