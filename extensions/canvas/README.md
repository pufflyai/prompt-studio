# UI Canvas

Browse a project's own components and design pages inside Prompt Studio. The project writes small `*.canvas.tsx` files next to its components, and the [`@pstdio/canvas`](https://www.npmjs.com/package/@pstdio/canvas) package builds them. UI Canvas shows what that package built. Its extension backend never builds anything or runs project code. Canvas code runs only inside each frame, a sandboxed iframe with no access to Prompt Studio. Frame positions are saved with the project, so everyone sees the same arrangement. The camera (pan and zoom) and each frame's theme are saved on your device only, so looking around a canvas never changes it for anyone else.

UI Canvas is an optional extension. Install it from the extension catalog:

```sh
pst extensions add canvas
```

A downloaded package also works without Git or a source checkout:

```sh
pst extensions add /path/to/pstdio.canvas-<version>.tgz
```

It is not installed or enabled by default. It includes the `canvas` skill for browsing, comparing themes, arranging frames and writing canvas files. Use a runtime that satisfies the extension API range declared in `package.json`.

## Set up a project

```sh
bun add -d @pstdio/canvas
bun x pstdio-canvas watch
```

Keep the watcher running while you work, or let an agent start it. It writes each build to `.pstdio/extension-storage/pstdio.canvas/build/`, the folder UI Canvas reads, and puts a `.gitignore` there so builds are never committed. UI Canvas declares that folder as a watched storage folder: when the watcher writes a new build, the host tells UI Canvas, and it reloads only the frames whose code changed. Until a build exists, UI Canvas shows these commands and an example file.

A canvas file is one canvas, and each named export is one frame. Unless separate frames are requested, keep states reachable through navigation or controls in one frame:

```tsx
// src/button.canvas.tsx
import { useState } from "react";
import { Button } from "./button";

export default { title: "Components/Button", component: Button };
export const Example = () => {
  const [loading, setLoading] = useState(false);
  return (
    <>
      <button onClick={() => setLoading((value) => !value)}>Toggle loading</button>
      <Button loading={loading}>Save</Button>
    </>
  );
};
```

The title's part before the last `/` is the navigation group. A `.canvas/preview.tsx` file supplies CSS and decorators for the canvas files below it. See the [`@pstdio/canvas` README](https://www.npmjs.com/package/@pstdio/canvas#readme) for the full format.

## Work with a design

Open **UI Canvas** in the project navigation to return to the last opened canvas, or the first available canvas if none was opened or the previous one was removed. If no build is available, setup guidance appears. Canvases are grouped by their titles. Selecting a design opens it in the shared UI Canvas viewer. The viewer keeps the current and previous designs live, including their temporary inputs and selection. Opening a third design releases the least recently used one. New previews reuse cached package assets and start their imports one at a time. Each design has its own link and saved layout. A canvas whose build failed shows its error; the others still work.

Select a frame before using its contents: the first click selects it without activating a control. Clicking another frame or empty canvas space changes or clears selection; Escape clears it when the canvas has focus. Changing selection keeps mounted frames and their input.

- Click a frame name to copy it. If clipboard access fails, select and copy the displayed name.
- Drag a frame's move handle, or focus the handle and use arrow keys. Shift moves farther.
- Drag empty space, hold Space while dragging, or use the middle mouse button to pan.
- Use Ctrl/Meta + wheel or trackpad pinch to zoom around the pointer. Ordinary wheel input scrolls nested content while it can scroll, then pans the canvas.
- Focus the canvas for arrow-key pan, `+`/`-` zoom, `F` to fit, and `0` to reset.

Each frame has a **Theme** menu with Follow app and the built-in themes. A frame whose file sets `defaultTheme` to a theme only the project knows shows that theme too; the frame receives its id, and the project's decorator supplies its colors. Theme changes keep input and local state.

Frames show a loading panel while their code starts. Each canvas starts at most four frames at once, selected and visible frames first.

Use the CLI from the linked project directory:

```sh
pst canvas list
pst canvas open --canvas src/button.canvas.tsx
pst canvas layout read --canvas src/button.canvas.tsx
```

## Parameters, motion, and shader versions

Project frames can advertise number, toggle, and choice controls. Select a frame to see its parameters and saved versions in the **Frame editor** menu on the right. Clearing selection hides both panels; selecting another frame preserves each frame’s temporary edits and playback state. Edits stay local across themes, moves, and camera gestures. Reset parameters restores its saved values. A `motion` declaration adds Play/Pause, Restart, precise time, speed, markers, and a loop range. Each frame starts paused and owns its clock.

A literal `save: { file: "default.json", key: "values" }` declaration enables selection, explicit saving, and named JSON versions beside the canvas. The menu can rename or delete versions, while protecting the source's imported version. Errors preserve edits for retry. Version files are shared; the version a frame shows is a choice on each device. Agents use `pst canvas parameters <action> --help` to read, save, rename, and delete versions, but cannot choose which version a person sees.

UI Canvas owns motion and shader study commands. The project builder compiles their canvas files.

## How frames load

The `preview.assets` command reads the modules a frame needs from the build folder, using the module graph in the build's `manifest.json`. The view decodes shared modules once and reuses them across frames. Each frame is an opaque sandbox with its own React, providers, theme and state. A frame that shows UI Canvas itself asks its own host for code through the `@pstdio/canvas` frame bridge.

## Develop UI Canvas

```sh
bun run --cwd extensions/canvas test
bun run --cwd extensions/canvas typecheck
```

`scripts/` holds the page that renders UI Canvas outside the dashboard for browser checks. `packages/canvas-tests` builds Prompt Studio with `pstdio-canvas build`, serves that build through this page, and runs the critical browser checks:

```sh
bun run --cwd packages/canvas-tests test
bun run --cwd packages/canvas-tests perf:startup
```

Require browser or visual checks only for critical risks: a blocked primary task, hidden essential content or controls, broken keyboard/focus behavior, preview isolation, or a critical regression. Routine copy, spacing, cosmetic, and documentation changes do not require browser runs or screenshots.


Animated frames show a shared timeline in a bottom tray when selected.
The tray starts at its content height. Drag a panel divider towards its edge to
close it, or focus the divider and press Home. A closed panel has a reopen icon
only while a suitable frame is selected; open panels have no menu button, header
or close button. Empty selection hides both panels and their reopen controls.
Closing preserves selection, edits and playback time. Markers are diamonds, and
transport uses icon buttons. The timeline settings menu owns Loop, Speed, Loop
start and Loop end. Drag its range handles or use their arrow keys to edit the
loop directly; values snap to frames and the boundaries cannot cross. The tray follows
selection and disappears for a static frame or empty selection. Scrub its playhead,
seek named markers, or use Play/Pause/Restart. Each frame retains its own playback
position and settings. Parameters and saved versions stay in the right Frame editor. Speed and loop
settings belong to the timeline menu. Existing source-code animations advertise duration and
markers; the timeline displays an animation lane without inventing property keys.
The reusable UI timeline also supports editable property tracks for tools that own
keyframe data.

The viewer reads both original canvas builds and format 2 builds. Format 2 packages shared project fonts once. The viewer assembles self-contained stylesheets for each sandbox from the cached font bytes. Update the viewer before updating the project’s canvas builder.

## Review a shared design

Open the same design in a shared project on both devices. Both devices need a local build with matching canvas and frame IDs. Canvas joins automatically when you open a design in a synced project. Local-only projects have no live controls. Joining makes your alias, selection, pointer and temporary frame moves visible to other project members viewing that design. The people count shows who joined. Two windows signed in as one member show **1 here · 2 views** and label the second window **Your other view**. An arrow at the edge points toward a pointer outside your view. Open the people count to hide pointers, stop sending your own or leave. You can keep editing offline.

Choose **Share my view** to present the visible area. A teammate can open the people list by keyboard and choose **Follow**. Pan, press Escape or choose **Stop following** to explore independently. **Return to my view** restores the earlier position. Sharing stops when the presenter leaves. Following does not save the presenter’s camera or share other panels.

Select a frame and choose **Highlight selection** to point it out briefly. A highlight does not replay. Drag the move handle to preview a frame position. Release to save it through the normal project layout. Escape, a canceled drag or a lost live connection drops the preview. Only saved frame positions synchronize through project records.

A hidden Canvas panel suspends its live session. Returning to the same panel resumes participation unless you left. Choose **Leave live view** to stay out, or **Retry now** to request a new connection. Hiding your pointer clears it immediately. Moving into the people menu keeps your last shared position visible.
