# Extension Lab

Extension Lab has six small, working tools built only with the public extension API. Try them, then copy their code when you build your own.

| Example  | Resources     | Features                                                                |
| -------- | ------------- | ----------------------------------------------------------------------- |
| Scribble | Documents     | Editable Markdown, page search, favorites, new pages, saved edits       |
| Boombox  | Tracks        | Playlist, player controls, likes, queue                                 |
| Zipline  | Issues        | Kanban board, status changes, issue inspector                           |
| Pigeon   | Mail threads  | Search, folders, stars, archive, compose, sent mail                     |
| Kiln     | Scene objects | Three.js viewport, selection, visibility, transforms, animated timeline |
| Marmalade | Layered documents | Drawing, editable type, transforms, image adjustments, groups, undo/redo, and layer controls |

Each example adds its own page, mode, resource kind, views, sample data, and theme. A mode is a workbench layout with its own navigation, panels, and theme. A resource kind names an item type, such as a document or a track. Scribble and Zipline show how to open and link to those items through resource pages.

## Install

Run `bun install --frozen-lockfile` in the Prompt Studio checkout, then open it as a local project in a host that supports extension API 0.6. The project discovers Extension Lab from `.pstdio/extensions/extension-lab`. To try the examples in another linked project, install the source into that project:

```sh
pst extensions add /absolute/path/to/prompt-studio/.pstdio/extensions/extension-lab
pst extensions check --scope repo
```

Open an example from the project's **Examples** group. You do not need a setup command or an external account. Boombox and Pigeon use local sample data. They do not play audio or send email.

## State and resources

The samples are ready right away. Your changes are saved in the extension's storage for the project. Views use the public editing-session API to share edits immediately across panels, while its save command persists changed fields. Storage events refresh that shared session after external changes. Kiln derives its playback frame from one saved start frame and time, so newly opened views stay in sync. Marmalade retains serialized document edits and saves history with each change.

Boombox, Pigeon and Kiln each have one tabless page. Their selected track, message or object lives in the page's declared `selection` parameter. Views subscribe with `client.page.subscribe` and change selection with `client.page.updateParams`. Selecting an item updates the existing views without opening a resource route, adding history entries or changing panel tabs. Scribble and Zipline demonstrate resource navigation instead. No view reads the host's database or internal registries.

Scribble uses a native searchable navigation tree. Search matches page titles and saved content. Drag pages or use Alt+Up/Down to reorder them; the extension persists that order. Native groups support renaming, icons, and drag-and-drop membership. Existing pages open retained tabs. **New page** opens an unpinned draft editor without creating a note. **Save page** creates the note; later content edits save automatically. Use **Pin tab** to retain a tab. Draft text stays in the editing preview until Save and is discarded when its view is released or reloaded. Page titles and icons update the tree, tab, and breadcrumb. Project switching uses the shared Workbench header.

Read an example's data from a terminal:

```sh
pst extension-lab resources list --name scribble
pst extension-lab state read --name kiln
```

## Marmalade

Open **Examples → Marmalade** to edit the Great Wave sample. Its canvas, tools, properties, and layer panel use Prompt Studio's public extension API. See [Marmalade](docs/0001-marmalade.md) for the controls, commands, state ownership, and sample-image attribution.

## Mode defaults

`defineMode({ defaultTheme: theme.ref })` gives a mode its theme. The theme applies while the user has not picked another theme for that mode. A user's pick applies only to that mode. Leaving the mode brings back the global theme.

`chrome` replaces mode navigation, sidenav, or activity content. Status views contribute `statusBarItems` with a mode condition, keeping host status items visible. Set a region to `false` to hide it. Leave a region out to keep the host's default. Declare only the panels a mode uses in `regions`. Scribble and Pigeon use Main and Side. Boombox’s Queue uses Side and its player uses Bottom; both panels set `canClose: false`. Put sizing, tab acceptance, floating, and close permissions in `regionSettings`. Set `showHeader: false` on a docked panel when the example draws its own controls, as Boombox does for its player.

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

The examples' layouts, data, and themes come from the workbench Showcase stories. Host contract fixtures, including the fake agent and the webview that fails on purpose, live in `packages/workbench-fixture`.

Example saves commit the complete field batch to one shared record. A failed batch leaves earlier saved values intact, and replacing a parent clears its older child patches. Existing example fields migrate once; Scribble keeps its native page records.

*Updated at: 2026-10-29*
