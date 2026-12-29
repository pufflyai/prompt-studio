# Executable extension examples

Use these TypeScript and TSX files as the source for authoring snippets. They are compiled by the skills package's typecheck and shipped with this skill. All use public SDK imports. Copy each example with its local imports; the resource reviewer is a folder, not a single-file snippet.

- [Resource reviewer](examples/resource-reviewer/extension.ts) combines a searchable catalog, a tree, a custom preview, an inspector panel, and event-driven refresh. Start here for a review or editing tool.
- [Commands and resource actions](examples/commands.ts) shows typed parameters and commands independent of rendering.
- [Scribble documents](examples/scribble.tsx) shows a list of notes, a page with an editor for each note, and note bodies stored as files in an artifact mount.
- [Zipline inspector](examples/zipline.tsx) shows a board, the layout of its cards, and the details of a card in a panel beside it.
- [Pigeon reader](examples/pigeon.tsx) shows a table, explicit row activation, and a reader in a panel beside the table.
- [Panel view](examples/panel-view.tsx) shows notes that open in Side and stay there across pages, with live buttons that switch between them.

The full Extension Lab package supplies complete applications, state commands, webviews, custom modes, and themes. Copy that whole directory when trying its examples; its modules import shared files.

These examples define composed views. `render` is read once, when the extension loads, so keep hooks out of it. Leave out the parts of a component unless their order must change; Zipline writes them out to put the title first on its cards. A panel can hold a component of its own, or show another view with `Include`.

The components come from `@pstdio/sdk/extensions/components`. Declare `react` 19 as a dependency, set `jsx: "react-jsx"`, and [check the versions](extension-api.md#apis-that-depend-on-the-version) first.

A page names one `view`. `Panel` in that view holds content that belongs to the page. A placement holds content that stays open across pages; a panel target opens it and preserves the current route. A compound target contains only page and panel steps and commits only after all steps resolve.

Components take `refreshEvents` to reload after matching events. Save through `ctx.storage`, emit the event after persistence completes, and return the saved value. The query of `Controls` returns `params` or typed `groups`, together with `values`.

Omit custom mode chrome to retain host navigation. A view ref replaces that chrome; `false` hides it. Do not create a duplicate sidebar to make navigation items appear.

Provider contract modules export `qualifyRef(owner, ref)` results. Register local definitions in the provider. Import its qualified refs from a consumer; this preserves command types across installations.

A webview declares `placement.close` and calls `client.placement.close()` to close itself. See the [typed client contracts](client-contracts.md). The host supplies its placement identity and protects fixed panels. Native tabs use the same controller. A page in Main cannot close itself.

See [pages](pages.md) for ownership and [validation](validation.md) for the installation loop.

[controls.tsx](./examples/controls.tsx) shows typed text and read-only fields, storage, refresh events, and command outcomes. [table-navigation.tsx](./examples/table-navigation.tsx) shows a typed callback that refers to a page defined later. These files compile with the skill package.

## Resource reviewer

Copy the complete `examples/resource-reviewer` folder into an extension package. Set `main` to its `extension.ts`, and keep its `preview-entry.tsx` package asset inside that package. For the example, use package name `resource-reviewer`, publisher `examples`, display name `Resource reviewer`, `type: "module"`, and `engines.pstdio` at `^0.7.0`, which its composed panels need. See the [version check](extension-api.md#check-versions-before-choosing-an-api). When adapting its identity, update the qualified event owner in `catalog.ts` to match the resulting extension ID. Choose [scope](scope.md) for the actual user request; the example does not require a custom mode or host chrome overrides.

| File | Responsibility |
| --- | --- |
| [catalog.ts](examples/resource-reviewer/catalog.ts) | Synthetic items, defaults, and a typed change-event reference |
| [extension.ts](examples/resource-reviewer/extension.ts) | Pages, palette provider, and navigation |
| [content.tsx](examples/resource-reviewer/content.tsx) | The views: the item tree, the preview, and both panels around it |
| [commands.ts](examples/resource-reviewer/commands.ts) | Read and save settings by resource ID; emit after saving |
| [inspector.tsx](examples/resource-reviewer/inspector.tsx) | Grouped controls, information, and explicit Apply |
| [style-types.ts](examples/resource-reviewer/style-types.ts) | TypeScript declaration for the shared CSS import |
| [preview-entry.tsx](examples/resource-reviewer/preview-entry.tsx) | Shared UI styles, theme provider, mount, and disposal |
| [preview.tsx](examples/resource-reviewer/preview.tsx) | Scrollable preview with a fixed local toolbar and resource rebinding |
| [use-review-settings.ts](examples/resource-reviewer/use-review-settings.ts) | Typed reads, event subscriptions, and stale-read protection |

Declare these runtime dependencies in the consuming extension: `@pstdio/sdk` and `@pstdio/ui` at the first release that exports `@pstdio/sdk/extensions/components` or a newer one, `@chakra-ui/react` at `3.32.0`, `@emotion/react` at `^11.0.0`, and `react` plus `react-dom` at `19.2.4`. For typechecking, use TypeScript with `jsx: "react-jsx"` and `@types/react` plus `@types/react-dom` at `^19.2.0`. These are the example's current baseline, not a rule to downgrade other extensions. Include both `.ts` and `.tsx` in the consuming package's typecheck.

Open **Resource reviewer** under Tools, or search for **Release checklist** or **Design handoff** in the command palette. Change fields in Properties and press Apply. Reset settings in the preview to see the inspector refresh in the other direction. Each item retains its own saved settings; loading, save status, and scroll position remain local UI state.

## Larger application references

The complete [Extension Lab](https://github.com/pufflyai/prompt-studio/tree/main/.pstdio/extensions/extension-lab) provides additional applications. Its [documentation](https://prompt.studio/docs/extensions/extension-lab/) explains how to try them. Its [Kiln composition](https://github.com/pufflyai/prompt-studio/blob/main/.pstdio/extensions/extension-lab/src/examples/kiln.ts) places a viewport in Main, an inspector in Side, and a timeline in Secondary. That timeline placement is a product choice. Keep controls inside Main when they belong to one preview, as the reviewer does. Copy the complete Extension Lab package when exploring Kiln; its module depends on shared files and is not a standalone snippet.
