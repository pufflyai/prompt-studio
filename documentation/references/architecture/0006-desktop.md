# Desktop application foundation

Prompt Studio desktop is a private Electron client in `clients/desktop`. Electron is a native lifecycle coordinator around the existing `pstdio` Bun runtime and dashboard; it does not import API domain services or access PGlite.

## Process boundary

- Electron main discovers the default-home runtime descriptor or starts the packaged `pst serve --foreground --owner desktop --host 127.0.0.1 --port 0` sidecar.
- The Bun sidecar remains the only API, domain-service, extension, agent, terminal, storage, and database owner.
- The visible workbench is the existing runtime-served dashboard. Electron bundles only small startup, recovery, and closing lifecycle surfaces. The quit confirmation is a dialog inside the dashboard.
- The preload exposes a frozen typed capability object. It never exposes raw IPC, filesystem, shell, environment, process, or runtime credentials.

On Linux, the temporary launch bootstrap in [ADR 0076](../../adrs/0076-temporary-linux-desktop-descriptor-isolation.md) prevents Electron's native file descriptors from reaching the sidecar. It replaces itself with the normal Bun command on the same PID. Standard streams, runtime ownership, promotion, and detach keep their existing contracts.

Before starting a new sidecar on macOS or Linux, desktop reads `PATH` from the user's configured interactive login shell. This lets Finder and desktop launchers find the same user-installed harnesses as a terminal, including tools configured in shell startup files. Only `PATH` is adopted; runtime settings and credentials remain those of the launching process. Windows keeps its inherited environment. Attaching to an existing runtime does not run a shell. A runtime that `pst` starts without a terminal, such as from a login item, adds the login shell's `PATH` entries in the same way.

The project picker shows search only when there are at least eight projects. Smaller lists show the projects and the Create project action directly. Search visibility depends on the total project count, so filtering the list does not hide the search field.

Harness availability diagnostics record `harness.detection.phase` at info level before and after the provider and its `process.run` or `process.runOrThrow` calls. Each check has a detection ID; each step has a span ID and records its duration when it settles. `harness.detection.failed` distinguishes the host's three-second deadline from a provider error. An entered process step means the provider requested a command, not that the operating system started it. Commands, paths, environment values and provider output are excluded. Set `PSTDIO_LOG_LEVEL=info` to capture these steps. The packaged harness-selection case captures them without changing its fixture or limits.

Shell path resolution keeps waiting until it finishes or the person quits. The shell receives a login process name and interactive mode, which also supports csh and tcsh without combining their incompatible login and command flags. Resolution owns a separate process group. Quitting cancels that group and waits for the shell to close, so startup commands cannot survive Quit. If shell startup fails or returns no path, desktop shows startup recovery instead of silently marking installed harnesses unavailable.

The lifecycle state machine distinguishes discovery, spawn, readiness, workbench, active-work confirmation, closing, recovery, retry, and persistent detach. Electron creates the runtime instance ID before spawn and accepts only a descriptor with that exact ID, so a competing process cannot replace the child during readiness. If one appears, desktop stops the child and starts discovery again. A runtime control event or a clean exit from the owned child marks shutdown as intentional. The process exit can arrive before the HTTP event, so both signals share one notification path.

Before announcing an accepted intentional shutdown, the runtime atomically writes a private `runtime.json.shutdown` receipt with its process and instance IDs. The receipt survives descriptor cleanup and later startups. Desktop snapshots it before discovery starts. After a control-stream disconnect, desktop checks process liveness and then reads the receipt. A matching or changed receipt means the home was intentionally stopped and desktop closes, even if it missed the event or later replacement runtimes also stopped. Fresh attachments ignore receipts from earlier runtimes. One receipt bounds storage without expiring shutdown intent.

Otherwise, desktop checks whether its attached local process is still alive. A live process keeps reconnecting; only a confirmed exit starts recovery. An unexpected exit from the open workbench gets one automatic recovery attempt per desktop launch or manual Retry. Recovery uses normal discovery, attaching a healthy replacement if one exists or starting the bundled backend when ownership is clear. A failed attempt or another exit shows the existing recovery screen with Retry. Startup failures and crashes during quit confirmation show recovery directly. Intentional shutdown, detach, and explicit external-runtime mode never trigger automatic startup. Quitting cancels pending startup and waits for its spawned child to stop before completing shutdown. Reloading the workbench authenticates to the replacement origin and restores saved project and layout state; it does not resume interrupted agent processes.

Runtime discovery starts while the lifecycle document loads. The build renders the initial startup view and its design-system styles into the document. Electron shows the native window when that document finishes loading, then allows the workbench view to be created. Native visibility does not wait for the hidden renderer's first paint, which can stall under automation. Desktop keeps its starting state until both documents finish loading. React hydrates the startup view, subscribes to main, and reads the latest state. Hydration starts without waiting for animation frames, so lifecycle actions remain available when an occluded window stops painting. Reduced-motion styles apply before hydration. The lifecycle renderer stays mounted in the BrowserWindow while a sandboxed WebContentsView displays the workbench. Recovery reveals the existing lifecycle page without restarting its renderer or loading its bundle again.

Pending health requests during discovery and external-runtime verification share startup cancellation. Desktop keeps waiting if a runtime accepts a connection without answering and shows the informational notice after 20 seconds. Quitting cancels the requests, preserves the existing descriptor, and does not start a competing runtime. If desktop already spawned a child, Quit waits for that child's termination before Electron exits.

During the post-spawn readiness wait, a closed connection returns `starting` only when the descriptor matches the exact process and instance desktop just launched and that process is still alive. Desktop keeps polling that owner without a startup deadline. Retry first rediscovers any existing owner without the post-spawn expectation, so a live child from an earlier attempt cannot fall through to spawning a competing backend. Failed authentication, invalid replies, replacement identities and unverified existing owners remain ownership errors. A child exit still ends startup. Database upgrades report safety-copy, export and import phases through the existing startup logs; the loading screen names the active phase and retains the longer-than-usual notice while waiting.

Active-work confirmation is a modal dialog in the workbench, in the current theme. Electron main sends lifecycle state to both renderers. The dashboard's `DesktopQuitConfirmation` opens the dialog for the `confirming_active_work` state and lists backend-authoritative sessions, terminals, and automation jobs from that state. Each activity appears in a compact card with a type icon and readable name. Automation cards show the schedule title and project name; scheduler keys remain internal. Active automation jobs require the same quit confirmation as sessions and terminals. The dialog grows with its content up to the viewport limit, then scrolls its body while keeping the actions available. Long activity names are truncated to keep cards brief; their full names remain available on hover. The workbench stays visible and mounted behind the dialog, preserving its terminal connections, open resources, and unsaved input. The lifecycle page renders nothing in this state. The dialog's narrow `cancelQuit` and `confirmQuit` preload actions are sender-checked like every other desktop capability. Cancel and Escape close the dialog and return focus to the workbench. Confirm asks Electron main to cancel activity and reveals the closing screen, then Electron waits without a timeout for the owned runtime to exit.

The dialog can only appear in a working workbench renderer. If the workbench view is missing, its renderer has crashed, or it shows another origin than the current runtime, Electron loads the workbench again before it waits for a choice. The new page reads the current lifecycle state and opens the dialog. A quit during startup joins the workbench load already in progress instead of starting a second one. If that load fails, the lifecycle page shows recovery and the next quit starts over. A runtime crash during confirmation also opens recovery and lets a later quit start over. After a crash, the runtime manager forgets the dead runtime, and so does a quit whose discovery no longer finds an attached runtime. Quit then has nothing to stop and closes the app. A quit that fails for any other reason shows recovery, and the next quit request starts over. If the person asks to quit again while the confirmation is open, for example because the dashboard failed to load and shows no dialog, Electron asks with a native message box that offers the same two choices.

If the runtime refuses confirmed shutdown, the lifecycle page shows recovery. A new quit attempt reads current runtime ownership and activity before offering confirmation again, over the workbench. The window owns one lifecycle renderer and at most one workbench view, which it closes when the window closes.

Extension processes started through `ctx.process.spawnDetached` are independent
of that managed activity. They survive desktop Quit and API shutdown through
`pst close`. The extension owns their cleanup. Packaged Electron tests execute a
real extension command and verify its heartbeat continues after each shutdown.

## Runtime ownership

Desktop attaches to any healthy descriptor for the default `PSTDIO_HOME`. A desktop-owned runtime is stopped only after the authenticated shutdown endpoint accepts the request. Active work returns a backend-authoritative summary and requires confirmation before cancellation. Desktop waits without a shutdown timeout and does not escalate to process signals.

A persistent runtime is detached. Ownership is rediscovered immediately before quit so an in-place `pst serve` promotion is observed and the promoted runtime is not stopped.

macOS gives a process the folder permissions of the app that started it. A runtime started by a login item or another background program can therefore be refused folders under Documents, Desktop or Downloads that Prompt Studio may open. When desktop attaches, it reads `/runtime/folder-access` and tries the listed folders itself. If it can open any of them, it stops that runtime and starts its own. Active work ends only after the person agrees, and work that starts meanwhile is shown before anything stops; if they decline, desktop stays attached. Desktop stays attached if an older runtime cannot bind consent to the displayed activity. A folder desktop cannot open either causes no restart.

When `pst` starts a runtime on macOS that is refused a project folder, it prints the refused folders to stderr and continues. It does not open the app, because a background job could then reopen an app the person quit. A runtime from a release without `/runtime/folder-access` is treated as unrestricted; `pst close` stops it.

If another program's runtime wins while desktop is starting, by taking the database lock or by becoming ready first, desktop attaches to it, for at most three attempts.

## Browser security

The workbench uses a dedicated session partition without the `persist:` prefix. To load the dashboard, Electron calls the bearer-authenticated `POST /runtime/browser-login` and loads the single-use login link it returns, as `pst` does. The dashboard redeems the code for the runtime's own browser session secret and keeps it in the origin's `localStorage`. The secret is not the descriptor token ([ADR 0057](../../adrs/0057-browser-sessions-in-per-origin-storage.md)); the descriptor token never crosses the preload boundary.

The ephemeral browser session deliberately discards credentials and browser storage between launches. Desktop keeps the dashboard's saved state in Electron's user-data directory instead. `workbench-state.json` holds every value the dashboard writes to its storage adapter, keyed by its browser storage key: the selected project, each project's last location, layouts and region state including the Side Panel, panel menus, tree expansion, navigation customizations, the selected session, kanban board settings, and the theme choice, including per-mode choices. Navigation customizations are the Sidenav's row and section order, header, content, and footer placement, and hidden or shown rows, saved separately for each tree view and project. Existing files with selectedProjectId and pageLocations load into the same value map, preserving project and page selection. Native layouts are sent without a renderer debounce so an immediate Quit does not drop the latest change. The dashboard hydrates these values before rendering and supplies the same adapter to the workbench, to `HostStorageProvider` for kanban board and Sidenav tree stores, and as `Workbench`'s `themeStorage`, so `ThemePreferenceProvider` saves the theme choice there instead of in `localStorage`. Each change goes through the typed preload's single `setWorkbenchItem(key, value)` method. The main process keeps the values in memory, coalesces bursts into one atomic file write, and writes any pending change before quit. Unsent chat drafts never reach Electron; they stay in the ephemeral browser session and do not survive application quit. `project-tabs.json` holds the ordered open project-tab IDs. A normal browser continues to use `localStorage`. Runtime-served dashboard metadata also forces API and sync requests to remain same-origin, even when a source build supplied a different `VITE_API_BASE_URL`.

## Native title bar and project tabs

Electron uses a hidden title bar with native controls. macOS traffic lights sit at x=10, y=15 inside the 44-pixel bar. Tabs start at x=90 in a normal window and x=10 in native full screen. The native window owns full-screen state. Its events update a `data-window-full-screen` document attribute through the preload, which also reads the current state after each document load. The shared recipe uses that attribute to release the controls' space. No layout preference or React state duplicates the native state.

Windows and Linux use a 44-pixel native window-controls overlay. Only the BrowserWindow lifecycle document receives its usable title-bar geometry; the embedded workbench WebContentsView does not. The lifecycle preload reports native geometry through sender-validated IPC, and main forwards it to the workbench. The workbench preload sets `--pstdio-title-bar-area-x` and `--pstdio-title-bar-area-width` for the shared title-bar recipe, which falls back to CSS title-bar environment values in standalone documents. Geometry is converted through each renderer's zoom factor and refreshed on resize, overlay geometry changes, and workbench load. The native window remains the only geometry owner; no saved layout state or fixed platform inset is added. The title bar uses the app background token without a bottom border. The bar is draggable; tabs, close buttons, and the project picker are not. Startup, recovery, and closing views use the same recipe.

Only the active surface renders a title bar. During the workbench and quit-confirmation states, the lifecycle view renders nothing while its state subscription remains mounted for recovery and closing. Electron combines native drag regions from covered renderers, so leaving the lifecycle title bar underneath the workbench would intercept mouse clicks on project tabs and the project picker. Chromium-injected clicks bypass this native hit test; packaged tests also check that the inactive lifecycle surface is absent after startup, recovery, while the quit dialog is open, and after canceled quit.

The dashboard detects the frozen preload bridge's `getProjectTabs` and `setProjectTabs` methods. This capability enables the desktop tab controller and title bar. Browser sessions keep their existing project selector and automatic single-project selection.

The dashboard controller owns the ordered open IDs and one workbench for each open tab that has been selected. Each workbench shows one project for its whole life ([multiple workbenches](../workbench/0008-multiple-workbenches.md)). Selecting a tab, or a project in the picker, creates that project's workbench on first use and otherwise shows the existing one, so its pages, editors, unsaved edits, scroll positions, and extension views stay as they were. Only the visible workbench handles shortcuts, native menu commands, overlays, and the window theme. Hidden workbenches keep running: their data refreshes and their errors stay in their own status bar. Restored tabs load when first selected; after a restart only the selected project loads. Closing a tab selects its next neighbor, or the previous neighbor when closing the last item, and releases the closed project's workbench through its normal save and cleanup. Closing the only tab opens project selection. It never deletes a project or cancels that project's work. Each workbench saves its view state under its own project scope; the window shares one navigation history, theme choice, and performance monitor. Browser sessions keep one workbench that switches projects in place.

Drag a project tab horizontally to reorder it. Keyboard users focus the tab, press Space to pick it up, use the arrow keys to move it, and press Space to drop or Escape to cancel. Reordering keeps the selected project and its page unchanged. The controller saves the resulting order through the existing tab store, so it survives reload and application restart.

Electron's `DesktopProjectTabsStore` persists only `{ projectIds: string[] }` in `project-tabs.json`. It validates IDs, serializes atomic writes, and finishes pending writes before quit. Missing or invalid files start with an empty list. The dashboard removes deleted IDs after initial project sync and refreshes tab labels when project data arrives. This persistence does not retain runtime tokens or general browser storage.

A failed write shows an error through the workbench notification system. Tabs remain usable. The next tab change saves the full current order and dismisses the error after a successful write.

Choose **Open in new window** from a project tab or a Main, Side, or Bottom tab's context menu. A project moves to a new native window with its saved workbench state. The source project tab closes after the destination is ready. A workbench tab opens an independent window containing only the selected resource or tool, and the original tab stays open. Additional windows use the same runtime. Closing one closes its workbench. Closing the main window runs the desktop quit flow.

Each project has its own React error boundary. If a project fails to initialize or render, the selected tab shows a recovery screen with Retry and project switching. Retry rebuilds that project's workbench from persisted state. Other tabs keep their mounted workbenches. The desktop log records the project ID and available stacks with credentials redacted.

The dashboard document offers Reload Prompt Studio when startup fails or React cannot display the root. If the visible workbench renderer crashes or fails to navigate, Electron hides that view and reveals the lifecycle recovery page. Retry reopens the workbench through normal runtime discovery.

`@pstdio/ui` owns the title-bar and tab recipes. The live Canvas examples define normal and full-screen desktop title bars. The dashboard Workbench module provides a generic `titleBar` slot above its regions and inside its theme. It has no project or Electron knowledge.

## Theme

Every desktop screen uses the person's chosen theme. The dashboard saves the theme choice, including per-mode choices, through desktop storage (see [Browser security](#browser-security)). Electron also saves the theme the workbench last showed: its ID, light or dark mode, token overrides, and computed background color. The dashboard's `DesktopStartupAppearance` component reports it through the `setStartupAppearance` preload action whenever the shown theme changes. This record is a cache. It exists because extension theme colors are not available until the runtime and its extensions start.

The lifecycle protocol serves `index.html` with that theme's classes, `data-theme`, `data-color-mode`, `color-scheme`, and token overrides on `<html>`, so the first frame matches before any script runs. The native window background uses the saved color. After hydration, the lifecycle page gives the saved theme to `ThemePreferenceProvider` and follows later reports, so recovery and closing screens match a theme change made during the session. It reads the saved theme again after subscribing, because the workbench can report while the page hydrates. With nothing saved, the lifecycle page follows the system light or dark setting. While a chosen extension theme is still registering, `useThemePreference()` reports it as `pendingThemePreference` and the dashboard shows a fallback. The dashboard does not report that fallback, so it never replaces the saved appearance. Electron rejects an appearance with an unknown mode or an unsupported background color, and leaves out token values that could end a CSS declaration or an HTML attribute.

## Native menus and icon

On macOS, Settings appears in the Prompt Studio application menu. On Windows and Linux, Settings appears in Edit. Edit keeps native undo, redo, clipboard, and selection actions, and adds Keyboard Shortcuts. View opens Search, the project picker, notifications, and theme selection. It also offers sidebar visibility, history navigation, reload, zoom, and full screen. The menu does not expose developer tools.

App menu items send command IDs only to the workbench renderer through the preload's `onCommand` subscription. The dashboard executes its registered commands and reports failures through workbench notifications. Lifecycle state enables those items only while the workbench is ready. Settings uses Cmd/Ctrl+,; existing workbench shortcuts remain owned by the workbench so native accelerators do not override editor shortcuts.

`clients/desktop/assets/icon-mac.svg` defines the Mac icon's white rounded-square background and existing Prompt Studio mark. `bun run --cwd clients/desktop icons:generate` renders it into `icon.icns`. The same script renders Windows and Linux assets from `icon.svg`.

Run the real packaged tab flow with:

```bash
bun run --cwd clients/desktop package
bun run --cwd clients/desktop test:packaged --grep 'opens, switches, closes'
```

The flow opens two projects through the picker and restores a different page in each, including an extension page. It reorders tabs with the pointer and keyboard, cancels a move, closes the active tab without stopping its terminal, and restores the page and tab order after relaunch. It checks the expected lifecycle and workbench renderers and an unchanged runtime ID and PID, then attaches `desktop-project-tabs.png` while two tabs are visible. Source Electron checks also verify that both renderers share one native window. Canvas's `Components/Navigation/Window Tabs` covers light and dark themes, overflow, long names, keyboard selection and reordering, and close hover/focus.

BrowserWindow enables sandboxing, context isolation, web security, and disables Node integration and webviews. The bundled lifecycle renderer is served from the privileged `pstdio://lifecycle/` protocol, restricted to files under its renderer root. It does not use the broader `file://` protocol. The shell:

- allows main-frame navigation only within the exact runtime origin or the exact bundled lifecycle document;
- denies popup creation and opens validated HTTP and HTTPS links, including local preview URLs and custom ports, through the operating system; URLs with credentials and non-web schemes remain blocked;
- denies permissions by default, allowing only clipboard writes from the main runtime page; clipboard reads and requests from embedded frames remain denied;
- applies a restrictive content security policy;
- validates the expected WebContents, main frame, and exact renderer origin for every IPC handler.

The lifecycle and workbench renderers use the same hardened web preferences and memory-only session. The lifecycle renderer allows navigation only to its bundled document. Both owned WebContents are checked for IPC; the state-change subscription exposes the state payload without the Electron event object. The quit dialog uses the `@pstdio/ui` dialog recipe and an alert-dialog role, focuses the safe action first, supports keyboard-only choice, and uses the shared destructive button variant for cancellation. Startup and closing progress indicators are omitted when the operating system requests reduced motion.

## Performance monitoring

The Prompt Studio Performance Monitoring extension (`extensions/pstdio-performance`) contributes the trailing status bar meter and its details popover. Its meter holds a capture with the public `performance.read` capability. The dashboard turns monitoring on when the first extension capture starts and off when the last one ends, so monitoring runs exactly while a monitoring extension is loaded. The device switch is desktop-backed and off by default. Electron main saves it as `{ "enabled": boolean }` in `performance-monitoring.json` under its user data, next to the other host-state files. The runtime database never stores it, so a remote runtime cannot turn it on for this device. Browser dashboards save their own switch in `localStorage`. See the [Developer tools guide](../../guides/0003-developer-tools.md) for the person-facing behavior.

Measurement has one owner per process:

- Electron main owns process sampling. `DesktopPerformanceMonitor` (`clients/desktop/src/performance/`) calls `app.getAppMetrics()` every 2 seconds, keeps 15 CPU samples per live process for a 30-second warning window, and drops history for exited processes. Electron divides each process's CPU by the number of logical CPUs; the monitor multiplies it back, so one busy core reads about 100%. The legacy process fields keep Electron memory in kibibytes; schema-2 capture fields convert them to bytes.
- Main attributes renderer processes by walking the attached frames of the windows it owns. A process that hosts the workbench or startup main frame takes that role. Other renderers list the extension webviews they host, parsed with the shared `pst-api-contracts/extension-host` grammar. Main accepts frames only on the exact runtime origin. Only the installed extension and webview IDs leave main; the URL and its capability do not. Main does not verify the capability, and a webview can navigate its own frame to an error page under another extension's path, so the names describe hosted frames, not proven owners. A sample that fails because a frame was disposed during a reload is skipped.
- Extension webviews are sandboxed frames on the runtime origin, so Chromium usually runs all of them in one renderer process, separate from the workbench. That process lists every extension it hosts, and its CPU and memory are shown once for all of them, never split or repeated. GPU work for every renderer stays in the shared GPU process.
- The dashboard owns its slow-frame observer. It observes `long-animation-frame` entries, or `longtask` entries when that is all the renderer supports, sanitizes script attribution to file names, and sends at most one report per second. Main validates each report with the bounded `slowFrameReportSchema` and keeps the newest 50 frames.
- The dashboard owns its frame counter and the list of paused extensions. The counter counts `requestAnimationFrame` callbacks in 1-second buckets, keeps 30 seconds, and stops while the window is hidden. The dashboard sends both values to main with `reportRendererState` when a second completes or a pause changes. Main validates each report with the bounded `rendererStateReportSchema` and keeps only the latest one. The snapshot returns them as `frameRate` and `pausedExtensionIds`.

Nothing runs while the switch is off: no timer, observer, metrics IPC, or endpoint. Turning it on starts the collector, the slow-frame observer, and the frame counter; turning it off stops all three and clears every kept sample. The monitor applies switch changes one at a time, so an endpoint never opens while the previous one is closing. The extension's meter is always registered as a trailing status bar item. While the switch is off it shows a muted **Off** gauge that opens the switch; a status webview must never be empty, because Chromium stops laying out a hidden zero-width cross-origin frame and the host would never learn its new width. Like every status bar item, it shows only in modes that do not draw their own status bar or hide it. The meter and its details add listeners to the host's single snapshot poller, which runs every 2 seconds only while the switch is on.

Pausing an extension from the meter's popover unmounts every webview of that extension in the window. When no other extension view uses its renderer process, Chromium ends that process. The pause lives only in the dashboard's memory and does not reach the runtime, so the extension's commands, hooks, and schedules keep running.

The preload adds five sender-checked capabilities: `getPerformanceMonitoring`, `setPerformanceMonitoring(boolean)`, `getPerformanceSnapshot`, `reportSlowFrames(report)`, and `reportRendererState(report)`. The snapshot type lives in `pst-api-contracts/performance-diagnostics`.

People and agents read the same snapshot. While monitoring is on, main listens on an OS-assigned port bound only to 127.0.0.1. It creates a fresh 256-bit credential in `PSTDIO_HOME/performance/endpoint.json`. The containing directory grants access only to the current user: mode 0700 on Unix and an explicit current-user ACL on Windows. The file is created only after securing that directory. Each request must present the credential before the server reads a snapshot; request size and connection time are bounded. Closing the endpoint destroys connections and removes the descriptor. `pst performance` reads it without starting or calling a runtime, so local process data never reaches a remote server. The command accepts version-1 and version-2 desktop snapshots. An active endpoint cannot be replaced by another app; reopening after a crash replaces its stale descriptor and rotates the credential. Opening the endpoint does not delay runtime startup; if it fails, main logs `desktop.performance.endpoint.failed` and the meter keeps working.

## Recovery and diagnostics

The workbench registers file rendering without loading its editor implementation. Code and diff editor components initialize the bundled Monaco runtime when first rendered. Opening a desktop window with no file open does not download or initialize Monaco.

Desktop keeps waiting while startup is in progress. After 10 seconds, the startup screen adds “This is taking longer than usual” and a Copy logs action below the current step. Both stay visible across startup steps, and the workbench opens automatically when ready. Stale-data cleanup runs in the background after startup. After five minutes without a phase change, the startup screen says it may be stuck. Quitting cancels the pending startup. Recovery shows an error alert for confirmed failures, including a missing sidecar, port bind failure, PGlite ownership conflict, PGlite recovery failure, uncertain runtime ownership, and unexpected exit. The alert offers Retry when a restart is possible.

The runtime records each startup step as a `runtime.startup.phase` entry in the shared log file and in its output, which desktop keeps in `desktop-runtime.log`. The steps are `database_locked`, `database_engine_loaded`, `database_retiring` and `database_retired` (only when the data folder comes from a release before 0.46), `database_image_restored` (first start only), `database_opened`, `database_migrated`, `extensions_ready`, and `app_ready`. Each entry has `elapsedMs`, the time since the runtime process started. Desktop reads these entries to show progress while it prepares local data, applies updates, and loads tools. These entries are written at every log level. The runtime publishes its descriptor at `database_locked`, before the database opens; `/runtime/ready` waits for `app_ready`.

Project creation and extension installation also record `runtime.setup.phase` at every log level. Each step writes `started`, then `completed` or `failed`, with a shared `span_id` and a final `duration_ms`. Project steps include project and workspace IDs when available. The phases cover workspace creation, configuration, extension installation and sync, and provisioning. Default-extension requests include time waiting for the install queue; their `active` step begins when the queue admits them. Source checkout and dependency installation have their own steps. A started step without a finish identifies work still pending when the log was captured. These entries do not include source URLs, paths, command arguments, or environment values.

A first start that stops while it unpacks the starter database leaves the data folder empty, so Retry unpacks it again. See [Tests](../../guides/development/0002-testing.md) for the starter database image.

The runtime's `db.open.failed` event identifies database startup failures even when PGlite returns an opaque WebAssembly error. Desktop uses that event to show database recovery guidance. It leaves damaged files untouched and can retry after the user restores them.

The main thread stays available during sidecar verification. When needed, the verifier overlaps reading one chunk with hashing the preceding chunk. It supports cancellation during startup. The lifecycle protocol reads packaged files directly with their content types. It does not route local asset reads through Electron's networking service.

Open logs reveals the shared Prompt Studio log file. Copy logs includes application and runtime metadata, lifecycle state and startup phase or error code, safe loopback origin, owner PID and type, log path, and bounded process output. Runtime tokens, bearer headers, URL credentials, and named secrets are redacted.

## Packaged layout

Electron Forge builds one application target at a time. Its pre-package hook builds the dashboard and combined runtime, compiles only the matching runtime target, stages it, validates it, and then builds Electron main, preload, and lifecycle renderer bundles.

The installed application layout keeps code and native runtime concerns separate:

```text
resources/
├── app.asar
└── bin/
    ├── pstdio[.exe]
    └── pstdio.manifest.json
```

`app.asar` contains the Electron application. The architecture-matched Bun executable stays outside ASAR with executable permissions. Its manifest records the schema, platform, architecture, application version, executable name, and SHA-256 checksum. Staging verifies the executable digest and reported version before packaging. Where signing is complete, the main process bundle records the exact manifest digest. Desktop rejects an unexpected manifest, target, version or missing executable permissions. A matching digest binds the build’s version check to that binary.

The Debian configuration script checks both files on install and update. It replaces the verification record in `/var/lib/prompt-studio` atomically before exposing the CLI. Desktop reuses that check only at the packaged path when the root-owned directory chain, manifest, executable and record are protected from group and other writes. The record must match both digests, device, inode, size, modification time and change time. Removing the package removes the record. A failed configuration leaves the managed CLI link absent.

An absent or stale record requires a full executable digest check. Packages without a pinned manifest also run the version probe. Windows Squirrel verifies the runtime during installation and update before registering the CLI. Signed Windows packages retain both launch checks because signing changes the executable after bundling. User-writable packages have no trusted installation record. Explicit diagnostics always perform full verification.

macOS release staging signs the Bun runtime with the release identity, hardened runtime, a secure timestamp, and the JIT entitlement before computing its checksum. Forge preserves that nested signature when signing the enclosing application. Signing the runtime again would change its bytes and invalidate the manifest. The packaged launch suite checks the final signed application, so this ordering is part of release validation.

Release targets are Apple Silicon macOS arm64, Intel macOS x64, Linux x64, and
Windows x64. Forge produces ZIP and DMG artifacts on macOS, ZIP and DEB artifacts
on Linux, and a signed Squirrel Setup installer and update package on Windows.
The DMG opens a Finder window with a static background,
`assets/dmg-background.png` and its `@2x` Retina copy. Both are exported from
the `Desktop · macOS installer · Background` frame in
the Landing Page canvas. Forge places the real app icon and the
Applications link in the clear areas on each side of the painted arrow. Finder
owns the copy, its progress, and replace prompts. No Prompt Studio code runs
while Finder copies the app, so the window cannot report that the copy finished.
Windows signs through Azure Artifact Signing with GitHub OIDC and the Public
Trust profile. The final signed sidecar checksum is recorded before Squirrel
creates its update package. The package enables ASAR integrity and an
explicit full Electron fuse policy that disables Node execution, Node options,
CLI inspection, and privileged `file://` behavior.

## Native releases and updates

Desktop artifacts ship on the matching `pstdio@<version>` GitHub release. The
private desktop package belongs to the same Changesets fixed version group as
`pstdio`, so Changesets versions both together. Native release preparation rejects any drift between
the Electron application, compiled sidecar, installer, sidecar manifest, and
update metadata.

`.github/workflows/release-desktop.yml` runs this native matrix:

| Target | Native output | Release verification | Update path |
| --- | --- | --- | --- |
| macOS arm64 | DMG and ZIP | Developer ID signature, notarization staple, Gatekeeper, clean-home launch | Electron updater through release-owned JSON metadata |
| macOS x64 | DMG and ZIP | Developer ID signature, notarization staple, Gatekeeper, essential packaged tests | Electron updater through release-owned JSON metadata |
| Linux x64 | DEB and portable ZIP | DEB inspection and clean-home launch | Distribution package manager or GitHub release page |
| Windows x64 | Setup EXE, full nupkg, and RELEASES | Trusted Authenticode signatures and timestamps on app, sidecar, installer, and update payload; clean-home launch | Electron Squirrel updater through release-owned RELEASES metadata |

Every target audits the packaged Electron fuse wire and emits a target manifest
plus SHA-256 checksums, then uploads them as workflow artifacts. The desktop
workflow publishes nothing. The publish job of `release-packages.yml` requires the
complete target set, revalidates every checksum and component version, and attaches
the assets to the release only after every release check passed, including npm
package checks. Native jobs receive read-only repository access.

If macOS notarization returns HTTP 403 with "A required agreement is missing or
has expired", the Apple Developer Account Holder must review pending agreements
in the [developer account](https://developer.apple.com/account). Apple requires
the Account Holder to accept updated developer agreements on behalf of the
organization; see [Apple account roles](https://developer.apple.com/help/account/access/roles).
After the required agreement is in effect, re-run the failed jobs of the Release Packages run.
Keep notarization and the complete four-target publish check enabled.

The workflow builds and tests the planned release commit. Its Electron checks come
from that same commit. To fix a failed release, merge the fix to `main`; the next
release run builds the fixed commit, unless npm publishing already started. See
[Versioning and releases · RB 12.A.10](../../requirement-book/book.json).

The native updater is configured in packaged macOS and Windows apps. It resolves
the newest complete `pstdio@<version>` release on the device's update channel and
points Electron at that release's update metadata. This avoids depending on services
that require plain SemVer Git tags, which do not match the monorepo tag format.
Source builds and Linux open the release page instead. Windows uses the release
download directory as its Squirrel feed, including the `pstdio@<version>` tag.
Release assets keep explicit platform and architecture names.

`release/desktop-update-channel.ts` reads the channel from
`PSTDIO_HOME/desktop/update-channel.json` before every check. Windows and source
builds always use stable. `DesktopUpdateManager` checks after startup and every four
hours. Only a check from the menu shows the "up to date" and error dialogs. The
manager never offers a version that is not newer than the running app, so leaving
the nightly channel never downgrades. Nightlies have no Windows assets, so the
`targets` input of `release-desktop.yml` lists the targets a run builds and verifies.

## Development and tests

Run the real desktop development flow from the repository root:

```bash
bun run dev:desktop
```

This builds the Electron client, starts the Docker-isolated unified runtime, seeds its project, and attaches Electron to that authenticated external runtime. Its home is repository-local under `__test-tmp__/dev-isolated/pstdio-desktop/`; it never defaults to `~/.pstdio`. Closing Electron detaches from the externally owned runtime and tears down the Compose project and its isolated state.

Cold dependency installation and compilation can take longer than 90 seconds. The host waits while that setup container runs. After setup starts the API process, the container allows 90 seconds for API health and the desktop descriptor, aborts stalled health requests, and exits on failure. The host then reports the container logs instead of waiting indefinitely for a failed runtime.

Use `bun run dev:isolated` for the browser-oriented Docker flow. Only `dev:desktop` starts Electron.

Run focused desktop validation with:

```bash
bun run --cwd clients/desktop test
bun run --cwd clients/desktop test:electron
bun run --cwd clients/desktop package
bun run --cwd clients/desktop test:benchmark
bun run --cwd clients/desktop test:packaged
bun run --cwd clients/desktop make -- --skip-package
bun run --cwd clients/desktop verify:fuses
```

Use Node 26.7.0, the same version as CI, for Electron Forge packaging.

The desktop Playwright suites and benchmarks allow 60 seconds per test on Windows and hosted Intel macOS, and 30 seconds on other platforms. The user approved the Windows limit on 2026-09-26 after packaged tests took 20 to 24 seconds and first project creation varied from 8 to 18 seconds while cloning and installing default extensions. The user approved the Intel limit on 2026-10-10: the Intel project-tabs test passed in up to 29.2 seconds and timed out four times at about 31 seconds, while it takes 6.1 seconds on Apple Silicon. This changes the whole-test execution allowance; the startup and recovery budgets below still apply ([ADR 0067](../../adrs/0067-separate-performance-budgets-from-execution-allowances.md)).

The source Electron suite starts isolated temporary homes and a real Electron process. It checks authenticated attachment, the sandboxed/frozen preload boundary, ephemeral browser storage, denied popups and permissions, single-instance focus, persistent-runtime detach, and actionable recovery. It also relaunches with a saved dark theme on a light system, and checks that each quit confirmation reaches the visible workbench, including after the workbench renderer crashes and while the workbench is still loading. It also checks the native fallback when the person quits again during confirmation. Packaged benchmarks measure the cold-start, crash-recovery, and renderer performance budgets; see [Tests](../../guides/development/0002-testing.md#desktop-benchmarks). The packaged suite launches the produced application itself over the Chromium debugging protocol without enabling Electron's disabled Node inspector. It creates and lists a project through the browser session and descriptor-bearer CLI; promotes ownership without restarting the runtime; proves persistent detach plus project, workbench-state, and theme restoration; restores each project's Sidenav order, placement, visibility, and reset after a relaunch that changes the runtime origin; opens the quit dialog over a workbench with a running terminal; exercises intentional `pst close`; and retries an unexpected sidecar exit without relaunching Electron.

Packaged startup recovery tests start a real persistent runtime through its bundled CLI. Suspending that process proves startup keeps waiting, shows the informational notice, and preserves its descriptor. Resuming it opens the same runtime automatically in the same window. A separate test repairs a mismatched instance ID after ownership recovery, then verifies attachment to the original owner. Attached-runtime recovery kills a CLI-started backend after desktop opens a project and verifies automatic replacement in the same Electron process, with the project restored. Sidecar recovery verifies one automatic restart followed by manual Retry after a repeated crash. These flows stop the runtime through `pst close` and remove their isolated homes.

Database recovery tests use temporary homes. They verify that a competing database owner remains healthy and that desktop retries after it stops. They also damage an isolated database control file, verify that recovery preserves it, and restore its original contents before retrying. These tests use the packaged CLI and never open the database directly.

Detached-work tests install a small command-only fixture from `packages/workbench-fixture/fixtures/detached-work`. Its only dependency is the public SDK. Installation runs normally in each isolated home, and the tests verify that its process continues after either desktop quit or API shutdown.

Workbench startup and recovery measurements sample element visibility on animation frames and return the timestamp from the renderer. Startup-window timing uses the later of the native window's first `show` event and the lifecycle document's first contentful paint. The native event also verifies that the window is visible. The controller shows the prerendered startup document at DOM readiness, before remaining resources finish loading or the workbench view is created, so a fast attachment cannot cover the startup renderer while the window is still hidden. Runtime discovery and sidecar verification start after the lifecycle page loads, so checksum reads and process startup do not compete with the initial window display. Both timings are measured from process launch, including time before the debugger attaches. Assertion polling, protocol replies, and trace snapshots must not add time after the UI is visible. The former `packaged-launch.p3.bench.ts` owned these budgets; its failing quarantined cases were removed on 2026-11-14. These limits record the intended contract, not current automated coverage. The limits are 8 seconds for cold startup (10 seconds on Windows) and 500 milliseconds for crash recovery. The startup window must appear in less than 1.5 seconds on Apple Silicon macOS and less than 1 second on Linux and Windows. Hosted Intel macOS runners start the app two to three times slower, so Intel allows 28 seconds for cold startup and 10 seconds for the startup window. The user approved the Intel and Windows cold-start increases on 2026-10-10, about 20% above the slowest release rehearsal that day (23.3 seconds on Intel, 8.2 seconds on Windows). The Intel startup window includes macOS's first-launch check of the freshly signed app, which has taken up to 9 seconds on hosted runners. Intel CI disables hosted-runner indexing before dependency installation; [ADR 0032](../../adrs/0032-temporary-macos-ci-indexing.md) records the measured contention and temporary isolation.

Native runners are slow and costly, so `.github/workflows/test-and-build.yml`
limits them by stage. Scoped pull requests build no desktop app; run the local
commands above to test a desktop change before merging, or add the `ci:full`
label. The merge queue builds unsigned apps on Linux x64, Apple Silicon, Intel
macOS, and Windows x64 without running tests. The full stage, which runs after
each push to `main`, also runs the source Electron suite, the packaged renderer
benchmark, and the packaged smoke on Linux, Apple Silicon, and Windows.

Signed builds run only in `.github/workflows/release-desktop.yml`, before a
release is published. It runs both Electron suites on Linux, Apple Silicon, and
Windows, with packaged benchmarks in a separate step before the packaged suite. Intel macOS
runs only the benchmark and packaged tests tagged `@essential`: cold startup, both
transport paths, and project tabs with pages and terminals. The workflow
configures the SUID sandbox for the source and packaged executables, verifies the
packaged fuse policy, and uploads readiness and benchmark results and browser
traces. Trace export removes bearer credentials, `pstdio.bearer.` WebSocket
protocols, and browser session secrets from every text entry before artifacts are
uploaded.

Windows signing trusts the `main` branch's GitHub identity and release tags, so
desktop release builds run only from `release-packages.yml` on `main`. A failed
release resumes by re-running the failed jobs or with the next push to `main`; see
[Versioning and releases · RB 12.A.10](../../requirement-book/book.json).

The secured compiled-runtime webview suite runs Chromium and Firefox. Packaged native-settings checks also retain WebKit.
`bun run --cwd packages/e2e test:packaged` runs the compiled CLI checks with Bun and the browser checks with the Playwright runner.
It proves opaque iframe command and project-setting persistence across reloads.
Chromium also sends a terminal sentinel through the runtime's WebSocket endpoint,
which authenticates with the `pstdio.bearer.` subprotocol from
[ADR 0057](../../adrs/0057-browser-sessions-in-per-origin-storage.md), and closes
the terminal. CI requires
the browser binaries and fails instead of skipping missing engines. These
checks complement the Vite browser suite, which covers the development
transport, and signed native release tests, which cover distribution trust.

Run `bun run --cwd scripts verify:packages` whenever packaged defaults change. It verifies the compiled runtime's embedded dashboard, migrations, built-in extensions, and host-platform runtime behavior.

## Sidecar troubleshooting

Package recovery distinguishes these failures before process launch:

- `missing_sidecar`: the executable or manifest is absent;
- `unsupported_target` or `target_mismatch`: the current platform/architecture has no package or the staged manifest names another target;
- `invalid_permissions`: the POSIX executable bit was lost;
- `invalid_manifest` or `checksum_mismatch`: package metadata or bytes are corrupt;
- `version_mismatch`: Electron, the manifest, and `pst --version` disagree.

Rebuild with `bun run --cwd clients/desktop package`. If an installed package reports one of these failures, reinstall the matching package artifact; do not copy an arbitrary CLI into `resources/bin` or point source Electron at a production-home runtime.

Release-only failures are fail closed. Missing signing credentials, an invalid
native signature, a failed notarization staple, an incomplete artifact matrix,
or version/checksum drift stops the release before anything is published. See [Desktop
distribution and updates · RB 12.A.4](../../requirement-book/book.json) for credential
names, verification commands, and operator recovery.

### External runtime process capture

The schema-2 capture extends the existing device-owned performance monitor. It does not introduce another preference or public snapshot service. Main owns one capture, one bounded writer, and one packaged `pst performance-observer` child while enabled. The observer reads OS process information over private pipes and does not depend on the runtime event loop or external command-line utilities. Native adapters use macOS libproc, Windows kernel32 process APIs, and Linux procfs. Start identity prevents PID reuse from joining histories.

The existing two-second interval retains at most 150 live samples and 512 KiB of encoded sample data. Four JSONL files of at most 1 MiB each retain sanitized capture lifecycle and measurement records. Capture shutdown aborts outstanding requests and closes the observer. A stopped capture cannot publish a late response. Failed startup and failed writer shutdown still release collection and endpoint resources.

The version-2 capture preserves legacy widget fields. New measurements use bytes and nullable availability, one-core CPU percentages, and monotonic sampling gaps. Backend response time is measured by the host; timeouts are censored observations, not successful response times. See [ADR 0093](../../adrs/0093-device-owned-performance-capture.md) for ownership and release order.
