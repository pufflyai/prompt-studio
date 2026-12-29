---
"@pstdio/sdk": minor
"pstdio": minor
---

Declare an extension page with its route and one `view`. For sections inside a page, such as files and changes, put `<Tabs>` with a `<Tab>` for each section in that view. The search, filters, `Live` buttons and actions of the open section are in the same row as the tabs. The page's URL keeps the selected section, and a link can open one with `tab: "changes"`.

This replaces `main` and `slots` in `definePage`, with their `presentation`, `cardinality`, `landing`, `fixedTabs` and `empty` settings. Put side panels in `<Panel side="right">`, or use `definePlacement` for a panel that stays across pages. A page param can no longer be named `tab`. Installed extensions keep working. Change these declarations when you update an extension to this SDK.
