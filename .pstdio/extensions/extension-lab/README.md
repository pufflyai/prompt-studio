# Extension Lab

Extension Lab has eight example apps, all built with the public extension API. Try them, then copy their code when you build your own.

| Example     | Data              | What it does                                                                                  |
| ----------- | ----------------- | --------------------------------------------------------------------------------------------- |
| Scribble    | Notes             | A notebook: a list of notes, a page tree, a document editor and links between notes           |
| Pigeon      | Mail threads      | A mail client: dense inbox, mailboxes, a reading pane and a compose window, both floating     |
| Zipline     | Issues            | An issue tracker: board, backlog, release insights and an issue panel                         |
| Kiln        | Scene objects     | A 3D editor: move, rotate and scale tools, object properties and a dope sheet                 |
| Marmalade   | Layered documents | An image editor: layers, editable type, transforms, adjustments, undo and SVG export          |
| Boombox     | Tracks            | A music player with synthesized audio, seeking, likes and a queue                             |
| Observatory | Things in the sky | A planetarium: turn the night, point the telescope from inside the dome and take photos       |
| Remix       | Zipline's issues  | One release as a dashboard, a board, a plan and a brief, built from Prompt Studio's own parts |

Each example adds its own pages, mode and views. A mode is a workbench layout with its own navigation, panels, and theme. Every example sets `singleHeader: true`, so the location, the page links and the view's controls share one row at the top. Put filters, sections and actions in that same row when you build a view, because every extra row takes space from the content.

## Native parts and custom views

Each app draws only what no native view can draw. Lists, trees, boards, property panels and documents are native views, so they get search, keyboard use, menus and saved layouts from Prompt Studio.

| Example     | Native views                                              | Custom React views                       |
| ----------- | --------------------------------------------------------- | ---------------------------------------- |
| Scribble    | Note list, page tree, document editor, links              | None                                     |
| Pigeon      | Inbox list, mailboxes, compose form, message              | None                                     |
| Zipline     | Board, backlog list, issue panel                          | Insights                                 |
| Kiln        | Scene tree, properties, playback controls                 | 3D viewport, dope sheet                  |
| Marmalade   | Document table, layers, properties, tool rail             | Canvas, status bar                       |
| Boombox     | None                                                      | All of it, as an example of its own look |
| Observatory | Object tree, camera settings, plan board, log table, notes | Night sky                                |
| Remix       | Board, brief, issue page                                  | Dashboard, plan, activity, release notes |

## Install

Run `bun install --frozen-lockfile` in the Prompt Studio checkout, then open it as a local project in a host that supports extension API 0.7. The project discovers Extension Lab from `.pstdio/extensions/extension-lab`. To try the examples in another linked project, install the source into that project:

```sh
pst extensions add /absolute/path/to/prompt-studio/.pstdio/extensions/extension-lab
pst extensions check --scope repo
```

Open an example from the project's **Examples** group. You do not need a setup command or an external account. Boombox plays original, locally synthesized recordings; use Play to enable browser audio. Pigeon saves local sample messages and does not send email.

## State and resources

The samples are ready right away. Your changes are saved in the extension's storage for the project. Views use the public editing-session API to share edits immediately across panels, while its save command persists changed fields. Storage events refresh that shared session after external changes. Kiln derives its playback frame from one saved start frame and time, so newly opened views stay in sync. Marmalade retains serialized document edits and saves history with each change.

Boombox, Kiln and Observatory keep the selected item in the page's declared `selection` parameter. Native views read it as `renderer.pageParams.selection`; custom views subscribe with `client.page.subscribe` and change it with `client.page.updateParams`. Selecting an item updates every panel of the page without changing the page. Pigeon and Zipline open a message or an issue in the Side Panel with `ctx.navigation.open`. **Open full page** gives an issue a page of its own. Scribble, Marmalade and Remix give each note, document or issue its own page. No view reads the host's database or internal registries.

In Scribble, a note's first heading is its title, so you edit it like any other text and the tree and location follow. Search matches titles and text. Drag notes or use Alt+Up/Down to reorder them, and drop a note on another notebook to move it. Markdown links such as `[Field notes](#note/field-notes)` open the other note. **Links** lists the notes a page links to and the notes that link back; choosing one opens it beside the page.

Read an example's data from a terminal:

```sh
pst extension-lab resources list --name scribble
pst extension-lab state read --name kiln
```

## Compose views

A view is either composed from built-in components or a webview of your own. A composed view returns JSX from `render`. The JSX runs once, when the extension loads. The host draws the result with its own components, so nothing needs to load in a frame.

**Observatory** plans a night of photographing the sky with one telescope. The sky turns, so each galaxy, nebula or star cluster is high enough for only part of the night, and it takes many photos to get a clear picture. Drag the night along, choose an object and take a photo. Start with [`views.tsx`](src/observatory/views.tsx):

- Every page adds `nightFrame` from [`content.tsx`](src/observatory/content.tsx) to its view. It holds the sidebar with the pages and the objects, a panel on the right, and a button that points the telescope at the next object. The same function serves a board, a table and the React sky.
- The table puts its paging beside its filters, and the object list keeps its search below the list. Both place their parts with `Table.*` and `Tree.*`.
- The actions for one object belong to its resource kind, in [`observatory.ts`](src/examples/observatory.ts). They appear in the menu of every card and row for that object. **Take photo** shows only while the telescope is on it, because the status travels in its resource metadata and [`resolveTarget`](src/observatory/commands.ts) keeps it current.
- [`planetarium.tsx`](src/observatory/planetarium.tsx) is the one custom view. [`sky.ts`](src/observatory/sky.ts) places each object where it stands at that hour for a latitude of 52°, and [`dome/`](src/observatory/dome) builds the stars, the building and the telescope with Three.js.

**Remix** follows one release, Zipline 4.2, through Prompt Studio's own parts. Every page reads Zipline's issues. Change a status on any page, or in Zipline, and the other pages follow. Its sidebar is a native tree ([`navigation.tsx`](src/remix/navigation.tsx)). A page that needs a panel beside it declares the panel in its own view, as **Overview** does in [`pages.tsx`](src/remix/pages.tsx):

- **Overview** is the `DashboardRenderer` from `@pstdio/ui`. [`dashboard-sources.tsx`](src/remix/dashboard-sources.tsx) turns the issues into metrics, charts, a table and a Gantt chart. **Edit dashboard** moves, resizes and adds widgets, and the layout is saved. Beside it, `Activity` components show recent comments and changes. Edits that one person makes to an issue within an hour read as one ([`merge-changes.ts`](src/remix/merge-changes.ts)); the issue keeps them all.
- **Board** is the native board. [`board.tsx`](src/remix/board.tsx) puts the title first on each card.
- **Plan** is the `DependencyTimeline` from `@pstdio/ui`. Drag a card to move an issue to another milestone or team.
- **Brief** is the native Markdown editor, with a table, a diagram, code and a checklist. Beside it, `RichMessage` shows release notes that grow as issues are finished ([`release-notes.ts`](src/remix/release-notes.ts)), with links to them.
- **An issue** opens from any of these pages. Its description is in the native editor and its properties are native controls ([`issue.tsx`](src/remix/issue.tsx)). Its Activity shows comments and history. These come from `activity` on Zipline's resource kind.

[`zipline-history.ts`](src/zipline-history.ts) is the one place that saves an issue. It also records each change in the issue's Activity.

Use a view with `kind: "webview"` and `createReactView` when you need your own components, hooks or drawing. Every custom view in this extension mounts through [`create-view.tsx`](src/create-view.tsx).

## Canvas previews

`src/apps/example-apps.canvas.tsx` shows the custom views of Boombox, Kiln and Marmalade in their own themes with sample data. `src/observatory/observatory.canvas.tsx` shows the night sky and `src/apps/record-player.canvas.tsx` the audio player. Canvas frames never save records. Native views need the host, so the previews leave them out.

## Marmalade

Open **Examples → Marmalade** to edit the Great Wave sample, or choose **New document** for a blank one. The canvas is a webview. A composed view includes it and puts native Layers and Properties panels beside it, and a native table lists every document. See [Marmalade](docs/0001-marmalade.md) for the controls, commands, state ownership, and sample-image attribution.

## Mode defaults

`defineMode({ defaultTheme: theme.ref })` gives a mode its theme. The theme applies while the user has not picked another theme for that mode. A user's pick applies only to that mode. Leaving the mode brings back the global theme.

`chrome` replaces mode navigation, sidenav, activity, or status content, as Marmalade does for its tool rail and status bar. Set a region to `false` to hide it. Leave a region out to keep the host's default. Declare only the panels a mode uses in `regions`. Put sizing, tab acceptance, floating, and close permissions in `regionSettings`. Pigeon sets `side: { presentation: "floating" }`, so messages open in a window over the inbox. Boombox’s Queue uses Side and its player uses Bottom; both set `canClose: false` and `showHeader: false`, because the example draws its own controls.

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

Boombox's layout and the examples' sample data come from the [UI Core showcases](https://github.com/pufflyai/prompt-studio/pull/2799). Host contract fixtures, including the fake agent and the webview that fails on purpose, live in `packages/workbench-fixture`.

Example saves commit the complete field batch to one shared record. A failed batch leaves earlier saved values intact, and replacing a parent clears its older child patches. Existing example fields migrate once; Scribble keeps its native page records.

[Discover two data sources](docs/0002-shared-contracts.md) shows a standalone webview and two command providers.

*Updated at: 2026-12-28*
