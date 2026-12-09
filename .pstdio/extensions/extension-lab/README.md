# Extension Lab

Extension Lab has six small, working tools built only with the public extension API. Try them, then copy their code when you build your own.

| Example  | Resources     | Features                                                                |
| -------- | ------------- | ----------------------------------------------------------------------- |
| Scribble | Documents     | Editable Markdown, page search, favorites, new pages, saved edits       |
| Boombox  | Tracks        | Synthesized audio, seeking, likes, ordered queue                                 |
| Zipline  | Issues        | Board/list views, search and filters, new issues, release dashboard, issue inspector                           |
| Pigeon   | Mail threads  | Search, folder-scoped reading, stars, archive/restore, accessible compose dialog, sent mail                     |
| Kiln     | Scene objects | Three.js viewport, transforms, editable position keys, material color, timeline |
| Marmalade | Layered documents | Drawing, editable type, transforms, image adjustments, groups, undo/redo, and layer controls |

Each example adds its own page, mode, resource kind, views, sample data, and theme. A mode is a workbench layout with its own navigation, panels, and theme. A resource kind names an item type, such as a document or a track. Scribble and Zipline show how to open and link to those items through resource pages.

## Install

Run `bun install --frozen-lockfile` in the Prompt Studio checkout, then open it as a local project in a host that supports extension API 0.6. The project discovers Extension Lab from `.pstdio/extensions/extension-lab`. To try the examples in another linked project, install the source into that project:

```sh
pst extensions add /absolute/path/to/prompt-studio/.pstdio/extensions/extension-lab
pst extensions check --scope repo
```

Open an example from the project's **Examples** group. You do not need a setup command or an external account. Boombox plays original, locally synthesized recordings; use Play to enable browser audio. Pigeon saves local sample messages and does not send email.

## State and resources

The samples are ready right away. Your changes are saved in the extension's storage for the project. Views use the public editing-session API to share edits immediately across panels, while its save command persists changed fields. Storage events refresh that shared session after external changes. Kiln derives its playback frame from one saved start frame and time, so newly opened views stay in sync. Marmalade retains serialized document edits and saves history with each change.

Boombox, Pigeon and Kiln each have one tabless page. Their selected track, message or object lives in the page's declared `selection` parameter. Views subscribe with `client.page.subscribe` and change selection with `client.page.updateParams`. Selecting an item updates the existing views without opening a resource route, adding history entries or changing panel tabs. Scribble and Zipline demonstrate resource navigation instead. No view reads the host's database or internal registries.

Scribble uses a native searchable navigation tree. Search matches page titles and saved content. Drag pages or use Alt+Up/Down to reorder them; the extension persists that order. Native groups support renaming, icons, and drag-and-drop membership. Existing pages open retained tabs. **New page** opens an unpinned draft editor without creating a note. **Save page** creates the note; later content edits save automatically. Use **Pin tab** to retain a tab. Draft text stays in the editing preview until Save and is discarded when its view is released or reloaded. Page titles and icons update the tree, tab, and breadcrumb. Markdown links such as `[Field notes](#note/field-notes)` open the referenced note through public resource navigation. Linked notes and backlinks appear below the editor. Project switching uses the shared Workbench header.

Read an example's data from a terminal:

```sh
pst extension-lab resources list --name scribble
pst extension-lab state read --name kiln
```

## Improvements from UI Core

The examples adapt the reviewed [UI Core showcase designs from PR #2799](https://github.com/pufflyai/prompt-studio/pull/2799) at `94d870d133f93407c715e2a65988bdeaa208d04b`. Their host layout, saved records, editing sessions, and navigation continue to use the current public SDK and `@pstdio/ui`.

- Boombox reuses the synthesized recordings and record-sleeve artwork. Seeking, pause/resume, queue order, repeated tracks, and automatic advance work in the player. Audio stops when the player is hidden or released. Browsers may require pressing Play before allowing sound.
- Pigeon shares one folder/search result set between the inbox and previous/next actions. Starred includes archived and sent messages. Archive switches to the next visible message; Restore returns a message to Inbox. Compose validates email, subject and message, retains a closed draft, supports Escape, and shows saved messages in Sent.
- Scribble renders linked notes and backlinks, and opens note links through resource navigation. Its native tree, retained tabs, drafts and slash commands already provide the corresponding showcase behavior.
- Zipline retains the native board/list, filter and display controls. New issue creates a saved issue. Release dashboard shows completion, open work by assignee, and links to high-priority issues.
- Kiln uses shared decimal steppers. Position edits after frame 1 create interpolated keys; Set position key retains the current pose. Reset transform clears those keys. Material color updates the viewport. The existing rotation and bounce tracks remain additive to the authored positions.
- Marmalade already includes the showcase's drawing, text, transforms, layers, effects, undo/redo and shared numeric property editing; those implementations remain authoritative.

Explore the imported controls in `src/apps/example-improvements.canvas.tsx`: `ComposeMail`, `RecordPlayer`, and `DecimalTransform`. Existing Marmalade property and editing frames cover its current behavior. No UI Core dependency or simulated nested workbench is added.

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

*Updated at: 2026-12-10*
