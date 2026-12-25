# Extension Lab

Extension Lab has six small, working tools and two layout demos, all built with the public extension API. Try them, then copy their code when you build your own.

| Example   | Resources         | Features                                                                                      |
| --------- | ----------------- | --------------------------------------------------------------------------------------------- |
| Scribble  | Notes             | Notebook tree, Markdown editing, note search, linked notes, favorites, new pages, saved edits |
| Boombox   | Tracks            | Synthesized audio, seeking, likes, ordered queue                                              |
| Zipline   | Issues            | Release board, release dashboard, new issues, issue inspector with discussion                 |
| Pigeon    | Mail threads      | Search, folder-scoped reading, stars, archive/restore, accessible compose dialog, sent mail   |
| Kiln      | Scene objects     | Three.js still life, position steppers, position keys, material color, dope sheet             |
| Marmalade | Layered documents | Drawing, editable type, transforms, image adjustments, groups, undo/redo, and layer controls  |

Two more demos show what you can do when a view is written as React components. See [Compose views](#compose-views).

| Demo        | Data              | What it shows                                                                                      |
| ----------- | ----------------- | -------------------------------------------------------------------------------------------------- |
| Observatory | Night-sky targets | One frame of panels, live controls and actions around a board, a table and two custom React views  |
| Remix       | Zipline's issues  | One data source in four layouts, then three of those layouts side by side as one page              |

Each example adds its own page, mode, resource kind, views, sample data, and theme. A mode is a workbench layout with its own navigation, panels, and theme. A resource kind names an item type, such as a document or a track. Scribble shows how to open and link to those items through resource pages.

## Install

Run `bun install --frozen-lockfile` in the Prompt Studio checkout, then open it as a local project in a host that supports extension API 0.6. The project discovers Extension Lab from `.pstdio/extensions/extension-lab`. To try the examples in another linked project, install the source into that project:

```sh
pst extensions add /absolute/path/to/prompt-studio/.pstdio/extensions/extension-lab
pst extensions check --scope repo
```

Open an example from the project's **Examples** group. You do not need a setup command or an external account. Boombox plays original, locally synthesized recordings; use Play to enable browser audio. Pigeon saves local sample messages and does not send email.

## State and resources

The samples are ready right away. Your changes are saved in the extension's storage for the project. Views use the public editing-session API to share edits immediately across panels, while its save command persists changed fields. Storage events refresh that shared session after external changes. Kiln derives its playback frame from one saved start frame and time, so newly opened views stay in sync. Marmalade retains serialized document edits and saves history with each change.

Boombox, Pigeon, Kiln and Zipline each have one tabless page. Their selected track, message, object or issue lives in the page's declared `selection` parameter. Views subscribe with `client.page.subscribe` and change selection with `client.page.updateParams`. Selecting an item updates the existing views without opening a resource route, adding history entries or changing panel tabs. Pigeon and Zipline open their reading pane and issue inspector by navigating to a page-slot panel after setting the selection. Scribble demonstrates resource navigation instead. No view reads the host's database or internal registries.

Scribble uses a native searchable navigation tree with Studio and Personal notebooks. Search matches note titles and saved content. Drag notes or use Alt+Up/Down to reorder them, and drop a note on another notebook to move it; the extension persists both. Existing notes open retained tabs. The tab bar's **+** opens an unpinned draft editor without creating a note. **Save page** creates the note; later content edits save automatically. Use **Pin tab** to retain a tab. Draft text stays in the editing preview until Save and is discarded when its view is released or reloaded. Page titles and icons update the tree, tab, and breadcrumb. Markdown links such as `[Field notes](#note/field-notes)` open the referenced note through public resource navigation. Linked notes and backlinks appear below the editor. Project switching uses the shared Workbench header.

Read an example's data from a terminal:

```sh
pst extension-lab resources list --name scribble
pst extension-lab state read --name kiln
```

## Compose views

A view has two parts: a source that reads and saves data, and a layout that places the parts of the view. `composeView` writes the layout as JSX. `renderView` puts panels, live controls and actions around any view. Both run once, when the extension loads. The host receives only the resulting layout, so your components never run inside the workbench.

**Observatory** plans a night of astrophotography. Start with [`content.tsx`](src/observatory/content.tsx):

- `renderNight` wraps every page. It adds a target catalogue on the left, a night report on the right, page links, and a button that names the target being imaged. The same function wraps a native board, a native table and an isolated React view.
- `renderTarget` adds the actions for one target. They also appear in the menu of every card and row for that target. **Capture frame** shows only while a target is imaging, because the target's status travels in its resource metadata and [`resolveTarget`](src/observatory/commands.ts) keeps it current.
- [`layouts.tsx`](src/observatory/layouts.tsx) moves the board's toolbar below the cards, puts the table's paging beside its filters, and moves the catalogue's search below the list.
- [`sky-board.tsx`](src/observatory/sky-board.tsx) imports the board from `@pstdio/ui` and draws an altitude chart in each card with `renderCard`. Search, filters, grouping and keyboard control still work.

**Remix** shows Zipline's issues as a board, a compact board, a grouped list and a table. [`source.ts`](src/remix/source.ts) has one query and one save function for all of them, and [`views.tsx`](src/remix/views.tsx) has the layouts. Its Studio page puts the list and the compact board in panels beside the table. Move a card in any layout and the others follow, including the board in Zipline.

Use `defineReactView` and `createReactView` when you need your own components, hooks or drawing. Every custom view in this extension uses them through [`create-view.tsx`](src/create-view.tsx).

## Matching the UI Core showcases

The six examples reproduce the [UI Core showcases from PR #2799](https://github.com/pufflyai/prompt-studio/pull/2799) at `94d870d133f93407c715e2a65988bdeaa208d04b` (`packages/ui-core/examples/gallery/showcases`): their palettes, typefaces, layouts, sample data and copy. The host layout, saved records, editing sessions and navigation still use the current public SDK and `@pstdio/ui`; no UI Core dependency is added.

| Example   | Showcase source | Extension Lab views                                                                    |
| --------- | --------------- | -------------------------------------------------------------------------------------- |
| Boombox   | `boombox.tsx`   | `boombox-rail`, `boombox-nav`, `boombox-playlist`, `boombox-details`, `boombox-player` |
| Pigeon    | `pigeon.tsx`    | `pigeon-folders`, `pigeon-inbox`, `pigeon-reader`, `pigeon-status`                     |
| Zipline   | `zipline.tsx`   | `zipline-board`, `zipline-inspector`                                                   |
| Kiln      | `kiln.tsx`      | `kiln-nav`, `kiln-viewport`, `kiln-inspector`, `kiln-timeline`                         |
| Marmalade | `marmalade.tsx` | `marmalade-nav`, `marmalade-canvas`, `marmalade-inspector`, `marmalade-status`         |
| Scribble  | `scribble.tsx`  | Native notebook tree, `scribble-document`                                              |

Some differences remain because the host or the shared components, not the example, draw them:

- The host sizes sidebars and side panels and remembers sizes people choose, so widths can differ from the showcase.
- With `nav: false`, the host still reserves its header row, and it draws its own tab bars, such as Scribble's note tabs.
- Pressed buttons, such as Boombox and Pigeon's like and star, use the shared pressed background.
- Zipline's board uses the shared kanban, so its saved-views tab appears beside Issues and Dashboard, and its cards follow the shared card style. The kanban keeps its search and filters internal, so the dashboard has its own search and board filters do not narrow it.
- The Zipline inspector is closed with the host panel's own control, because webviews cannot close panels.
- Scribble and Pigeon set Georgia as their display and document typefaces in their themes, as in the showcases. Scribble's links use its accent through `textLink.foreground`.
- Scribble's note text keeps the shared editor's sizes: 14px paragraphs and medium-weight headings, where the showcase uses 16px paragraphs and 22px semibold H2s. Themes cannot set document text sizes yet (PS-1501).
- Marmalade keeps its layer groups, rotation, blend mode and layer toolbar, which the showcase does not have. The showcase's transform handles and text effects are not ported: Marmalade's canvas has no resize handles, and effects would need new document data and export support.

`src/apps/example-apps.canvas.tsx` shows each example's real views in its own theme and sample data, laid out as the host arranges them. `src/apps/example-improvements.canvas.tsx` covers the compose dialog, record player and decimal transform controls. Canvas frames never save records.

## Marmalade

Open **Examples → Marmalade** to edit the Great Wave sample. Its canvas, tools, properties, and layer panel use Prompt Studio's public extension API. See [Marmalade](docs/0001-marmalade.md) for the controls, commands, state ownership, and sample-image attribution.

## Mode defaults

`defineMode({ defaultTheme: theme.ref })` gives a mode its theme. The theme applies while the user has not picked another theme for that mode. A user's pick applies only to that mode. Leaving the mode brings back the global theme.

`chrome` replaces mode navigation, sidenav, activity, or status content, as Pigeon and Marmalade do for their status bars. Set a region to `false` to hide it. Leave a region out to keep the host's default. Declare only the panels a mode uses in `regions`. Scribble, Pigeon and Zipline use Main and Side. Boombox’s Queue uses Side and its player uses Bottom; both panels set `canClose: false`. Put sizing, tab acceptance, floating, and close permissions in `regionSettings`. Set `showHeader: false` on a docked panel when the example draws its own controls, as Boombox does for its player.

Start with [the example definitions](src/examples), [view mounting](src/create-view.tsx), and [state commands](src/state-commands.ts). See [Modes and layout](../../../documentation/references/extensions/0009-modes-and-layout.md) for the host API.

## Contributing

Inside the Prompt Studio repository, watch the extension while you change it:

```sh
pst extensions dev ./.pstdio/extensions/extension-lab
```

The dev command validates the repo extension in place when the running host owns this checkout.

The isolated Docker stack opens a separate sample project. To try the Lab there, run `bun run dev:isolated -- --name extension-dev`, then install the source into that project's repo extension folder:

```sh
docker exec -w /workspace/project extension-dev-prompt-studio-1 \
  sh -c 'exec env PSTDIO_API_TOKEN="$PSTDIO_ISOLATED_API_TOKEN" /home/bun/.local/bin/pstdio "$@"' sh \
  extensions add "<mounted-repo-path>/.pstdio/extensions/extension-lab" --force
```

Use the checkout's absolute path on macOS and Linux, or `/workspace/prompt-studio` on Windows. Use `extensions dev` with the same path to watch edits.

The examples' layouts, data, and themes come from the UI Core showcases. Host contract fixtures, including the fake agent and the webview that fails on purpose, live in `packages/workbench-fixture`.

Example saves commit the complete field batch to one shared record. A failed batch leaves earlier saved values intact, and replacing a parent clears its older child patches. Existing example fields migrate once; Scribble keeps its native page records.

[Discover two data sources](docs/0002-shared-contracts.md) shows a standalone webview and two command providers.

*Updated at: 2026-12-25*
