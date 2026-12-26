# Marmalade

Marmalade is a small layered editor. Its canvas is a React view. Documents, Layers, Properties and the tool rail are native views, composed with the SDK's JSX components.

## Documents

Open **Examples → Marmalade** to start on the Great Wave sample. **New document** above the canvas creates a separate blank document and opens it with the brush ready. New documents are called "Untitled 1", "Untitled 2" and so on until you rename them.

Each document has its own layers, selection, tool, zoom and undo history. Select **Marmalade** in the location bar to list every document with a preview, then select one to open it. Its row menu offers **Rename document** and **Delete document**. Prompt Studio asks before deleting and says what you lose. The sample cannot be deleted; it has **Restore sample** instead, which you can undo.

## Edit a document

- Select a layer on the canvas or in Layers. Ctrl/Cmd-click on the canvas selects several; a plain click on one of them selects only that one. In Layers, use **Add to selection** in a row's menu. Click an empty part of the canvas or press Escape to clear the selection.
- Use Move to drag selected layers. Arrow keys move focused layers by one document pixel; Shift moves ten.
- Click with Text to create a text layer and start typing. Click existing text with Text, or double-click it with Move, to edit it in place. Enter starts a new line; Escape or a click elsewhere saves it. Drag with Rectangle or Ellipse to add a shape. Draw with Brush to add a stroke. Each becomes a layer.
- Use Hand to pan, Zoom to enlarge, Alt-click with Zoom to reduce, and **Fit to content** to restore the view. The percentage beside the zoom buttons is the real scale: at 100%, one document pixel is one pixel on screen.
- Undo and Redo restore document edits, including after reopening. The last 20 edits are kept. Selecting layers, changing tools, panning and zooming do not use history.

**Properties** follows the selection. One layer shows its name, position, size, rotation, opacity, blend mode and color, plus type settings for text and adjustments for images. Several layers share opacity, blend mode and color. A locked layer shows its values with an **Unlock** button. With nothing selected, Properties shows the document's title, size and background. Leaving a field, pressing Enter or releasing a slider applies the change. Changes to one field in quick succession are one undo step.

**Layers** lists groups and layers from front to back. Drag a row to reorder it, or drop it between a group's layers to move it inside. Groups stay open, because a click on a row selects it. Point at a row to hide or lock it, and open its menu to rename, duplicate, group, ungroup or delete. A row that is part of a selection acts for the whole selection. A group's visibility, opacity and lock affect its children. Grouping needs layers from the same group; ungrouping keeps inherited visibility and opacity.

The sample matches the UI Core showcase: a locked Great Wave image, a caption card, and the title and credit text. Layers saved with a mask show a **Mask** tag; this example does not edit masks. Brush strokes are vector paths. PSD files, raster retouching, and advanced masks are outside this example.

Use the shared shortcut mode (Alt+Shift+Space), then **Current view** (A), followed by V, T, R, E, B, H, or Z to select tools. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes; Ctrl/Cmd+D duplicates; Ctrl/Cmd+G groups; Ctrl/Cmd+Shift+G ungroups; Delete removes selected layers. Text fields and IME keep their normal editing shortcuts. Menus and modals keep keyboard ownership.

Drag the edge of Layers or Properties to resize it, or close it with its button above the canvas. Prompt Studio remembers the width.

## Export SVG

Choose **Export SVG** beside Undo and Redo in the corner of the canvas. The Great Wave sample exports as
`great-wave.svg` with media type `image/svg+xml`. The file embeds its original
image and preserves visible layers, text, shapes, strokes, transforms, opacity,
blend modes, and image adjustments. Hidden or unavailable layers, selection
outlines, and the editor's zoom and pan are excluded.

The canvas finishes pending edits before exporting the saved document through
the public `marmalade.export` command. That command reads only this extension's
current project storage and packaged image. It returns `fileName`, `mimeType`,
and UTF-8 SVG content; a server path is never treated as a delivered file:

```sh
pst pstdio.extension-lab marmalade export --document-id great-wave
```

The canvas sends those bytes to the public `client.files.save` capability.
Desktop opens Save as and reports a completed write or cancellation. A browser
reports **Download started**; its download UI owns later completion and
cancellation. Recoverable failures appear over the canvas beside the action
area, with **Retry** and a dismiss control. Retrying rereads the current document.
Switching documents or projects removes the old action and prevents a delayed
read from starting a stale export.

This requires the outcome-aware save capability
in a supporting host and published SDK. The independently released consumer
must pin that SDK before release; a local development link is not publication
evidence. See [webview files](../../../../documentation/references/extensions/0005-webview-and-storage-api.md#webview-files)
for the platform's delivery semantics.

## Use the same commands from an agent

Commands act on the Great Wave sample unless you pass `--document-id`. Use `marmalade documents list` to find an ID:

```sh
pst extension-lab marmalade documents list
pst extension-lab marmalade read
pst extension-lab marmalade read --document-id <id>
```

`marmalade documents` also has `create`, `rename`, `delete` and `restore`.

Edit a layer through the same mutation that the views use:

```sh
pst extension-lab marmalade edit --action '{"type":"text","id":"title","text":"Ocean study"}'
pst extension-lab marmalade edit --action '{"type":"visibility","id":"artwork","visible":false}'
pst extension-lab marmalade edit --action '{"type":"select","ids":["title","credit"]}'
pst extension-lab marmalade edit --action '{"type":"reorder","source":"title","target":"artwork","position":"before"}'
pst extension-lab marmalade edit --action '{"type":"create","kind":"ellipse","x":100,"y":100,"width":240,"height":180,"color":"#f4b860"}'
pst extension-lab marmalade edit --action '{"type":"properties","id":"title","changes":{"fontSize":64,"rotation":10,"color":"#ffffff"}}'
pst extension-lab marmalade edit --action '{"type":"adjustments","id":"artwork","changes":{"saturation":0,"contrast":120}}'
pst extension-lab marmalade edit --action '{"type":"selection-properties","ids":["title","credit"],"changes":{"opacity":0.8,"blendMode":"multiply"}}'
pst extension-lab marmalade edit --action '{"type":"document","changes":{"width":1600,"background":"#ffffff"}}'
pst extension-lab marmalade edit --action '{"type":"undo"}'
```

The action union in [marmalade.types.ts](../src/apps/marmalade/marmalade.types.ts) also defines duplicate, delete, group, ungroup, redo, transforms, opacity, locks, tools, viewport changes, empty, and reset. Reset applies to the sample only. A read returns layer IDs and the available undo and redo counts.

## State ownership

Each document has three project-scoped storage records: its content, its undo history, and its presentation (selection, tool, zoom and pan). The sample keeps the record keys it had when Marmalade held a single document, so earlier work still opens. New documents add their ID to each key. One command writes content and history together, so a rejected action changes neither. Every command, view and shortcut names the document it acts on.

The canvas opens a command editing session keyed by document. The session owns previews and pending commands, subscribes to `marmalade.changed`, and refreshes after changes from Layers, Properties, the CLI or another person. Failed commands keep their intent and show **Retry** in the canvas. Layers and Properties are native views, so they read storage through their queries and run the same mutation on the host. Prompt Studio owns their expansion, scrolling and width.

Properties declares each field once, with its value and the edit it makes; see [marmalade-controls.ts](../src/apps/marmalade/marmalade-controls.ts). A field's ID names the layers it was shown for. An edit that arrives after the selection moved still reaches the right layers.

## Sample image

The bundled [Great Wave image](../assets/great-wave.jpg) is Katsushika Hokusai's *Under the Wave off Kanagawa*, ca. 1830–32, Metropolitan Museum of Art, accession JP1847, [collection object 45434](https://www.metmuseum.org/art/collection/search/45434). The museum marks it public domain. Its Open Access image is bundled so editing does not require network access.

*Updated at: 2026-12-25*
