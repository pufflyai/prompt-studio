# Dashboard Workbench

The dashboard owns the project shell. Each open project has a headless model, a React shell and its own persistence scope. The browser and desktop use the same composition entry. Extensions contribute views and actions through the public SDK.

| Dashboard source | Owns |
| --- | --- |
| [create-dashboard-workbench.tsx](../../../packages/pstdio-dashboard/src/workbench/create-dashboard-workbench.tsx) | Project startup, module registration and teardown |
| [model](../../../packages/pstdio-dashboard/src/workbench/model) | Placement identity, navigation transactions, commands and view lifetime |
| [shell](../../../packages/pstdio-dashboard/src/workbench/shell) | Regions, panels, tabs, menus and focus |
| [renderers](../../../packages/pstdio-dashboard/src/workbench/renderers) | Native views for contributed content |
| [extension-host](../../../packages/pstdio-dashboard/src/workbench/extension-host) | Registration and webview bridges |
| [persistence](../../../packages/pstdio-dashboard/src/workbench/persistence) | Browser storage adapters and existing saved-layout formats |
| [navigation](../../../packages/pstdio-dashboard/src/workbench/navigation) and [integration](../../../packages/pstdio-dashboard/src/workbench/integration) | Dashboard routes, host preferences and project scope |

Product features live in dashboard modules. The headless model runs without React. Use the existing extension runtime for guest HTML and scripts. For extension authoring, see [Workbench composition](../extensions/0008-contextual-workbench-composition.md).

## Pages

- [API](0002-api.md) covers core services, panel registration, composition queries, resources, modes, persistence, and extension placement.
- [Contribution ownership](0003-contribution-ownership.md) explains module and extension attribution, lifecycle, and instance ownership.
- [Navigation](0004-navigation.md) explains explicit targets, canonical locations, breadcrumbs, and history.

Runnable examples live in the workbench's Canvas stories under `packages/pstdio-dashboard/src/workbench/examples`. Start with the [panels and pages stories](../../../packages/pstdio-dashboard/src/workbench/examples/api/api.canvas.tsx).

## Tabs

Adding a tab creates it directly in the panel whose **+** was selected and keeps
other empty panels open. Closing or moving the last existing
tab out of Side or Bottom closes that panel.

Host Add commands receive the destination in `WorkbenchCommandExecutionContext.region`.
Pass it to the placement open call or panel navigation target. Placement open calls
use it for that open, including reuse of an existing tab. Omit it on ordinary opens
to retain the live layout's placement. Extension command navigation
results inherit the destination from the Add action.

Tabbed Main pages keep the standard page header with breadcrumbs and page actions.
Their tab tray sits inside Main, above the selected view and its menu header.
Main tabs and their selection persist separately for each tabbed page. Resource
routes under a tabbed collection share that collection's Main tray. Side and
Bottom stay shared within the mode. A static page browser declared in Main
is offered only in that collection's Main. Resource viewers with an Add command
remain available in other eligible pages. Independent panel views declared in
Side or Bottom remain available across pages. These Add rules do not restrict
where an existing tab can move.

A resource binding with an Add command uses the command's label and icon in the
**+** menu and default placeholder cards. The opened resource keeps the view's
own tab presentation.

A host tab provider can expose `WorkbenchWidgetTab.isDisposed()` when its owner
retires. Layout restoration replaces retired providers with the current registered
contribution, preserving live per-placement overrides. Retired providers must stop
their subscriptions and must not start new reads when an older snapshot calls them.
Reading a snapshot prepares its identity; subscribing admits optional query work.
Hosts pass a stable `presentationLocale` (requested locale and fallback hierarchy)
to `registerWorkbenchExtensionContributions`. Localized tab queries retain separate
locale results and depend on catalog and accepted translation changes. Returning
to an unchanged project or locale reuses its accepted presentation.

Hover over a tab or focus it with the keyboard to see its full title in a tooltip.
The tooltip appears below the tab after 300 ms.

Views in tab panels have closable tabs. The Main header shows history and page breadcrumbs with a resource-action dropdown. Tabbed pages place their tab tray and the selected view’s menu row below it. A page with `main.presentation: "page"` owns Main directly and has no tab or close action. Its `main.tab` presentation supplies the breadcrumb label, icon and resource actions. Tabbed pages keep their single scrolling tab row even when one tab remains.

Drag empty page-header space to transfer that individual live view to an auxiliary panel or its tab strip. It becomes a tab there. The same Move actions are available in its resource dropdown and header context menu. Moving out of a dedicated Main page returns Main to its configured default. Whole tabbed panels retain their existing layout-position gestures and never become tabs or merge groups. When Side is closed, move the Bottom panel to the left or right to open its complete tray in Side. The two trays swap, preserving the former Side tabs in the closed Bottom panel. Header Move actions offer the same destinations, subject to the mode's movement and panel policies.

Opening a resource explicitly uses its requested destination. An existing view in that panel is selected; a compatible view elsewhere moves there. A requested different renderer is opened as that semantic view while the conflicting independent representation is retired. Main page navigation brings a resource out of Side when necessary. Panel opens with no explicit host region retain that declared placement's existing location. Passive restoration and background completion preserve placement.

Tabs can be dragged onto other tab panels, including webview content. A dedicated page has no tab-insertion strip; a resolvable resource drop can open its page. During dragging, host pointer handling keeps iframe content from interrupting a drop. Outside dragging, webviews receive normal pointer and native file events.

## Panel menus

The header controls open and close panel menus. Page and tab presentations keep these controls in the same Main header. The opener attaches the menu directly when its panel is wider than 580 px and has room
for the menu, other attached menus, resize handles, and at least 120 px of content.
Menu minimum widths come from their contributions. Panels 580 px wide or narrower
keep their full width for content, so their menus float even when a menu would fit.
Menus that cannot be closed stay attached.

When attachment is not allowed, the opener shows a floating menu below the button.
The floating menu is as tall as its content. Taller content stops at the bottom
of the viewport, and the menu body scrolls under its title. It is a temporary view.
Opening or dismissing it does not change whether the menu is open.

An open menu attaches again as soon as its panel is wide enough. When space is
short, menus that cannot be closed attach first, then open menus from left to
right. Main, Secondary, and Side panel menus use the same rule.

## Menu selection and the floating launcher

Selection in shared menus uses a checkmark at the far right. Icons and labels stay
together on the left. Selection has no background fill; pointer hover and keyboard
focus keep their own feedback. Tree and navigation rows keep their selected backgrounds.
Use `SearchableMenu` or resource actions with `isSelected` for shared selection rows.
Native Chakra menu choices use `Menu.ItemText` and `Menu.ItemIndicator` with the shared recipe.

The floating Side Panel hides its launcher while open and restores it when closed.
Drag the bubble or unused floating header space to the left, center, or right.
Both share their saved alignment and move visibly while dragging. During a snap drag,
three destination indicators appear above the status area, with the pointer's
destination highlighted. Bubble indicators use the same small dots as widget drops,
centered on the bubble's resting positions. The dots match the thickness of panel
drop indicators. Floating-panel indicators are short markers at the
bottom-left, center and bottom-right anchors, using the same gap as the panel's
bottom edge. Releasing saves that alignment. Right-click either surface for
**Align left**, **Align center**, or **Align right**. While the bubble has focus,
Alt+Shift+Left/Right changes alignment. The floating header uses that shortcut in
snap mode. These user preferences
persist across projects and reloads.

Choose **Snap to alignment** or **Move freely** under **Floating panel movement**
in Appearance or the floating header context menu. Snap is the default. Free
movement follows the pointer horizontally and vertically without snap indicators;
Alt+Shift+arrow keys move a focused floating header. The bubble keeps its alignment.
Resize from the top-left corner when aligned right, the top-right corner when aligned left,
or either top corner when centered. Muted corner strokes appear on close hover,
keyboard focus or while resizing. Docking targets use short borderless marks with
the floating-panel highlight color, and reserve narrow strips at panel edges.
Dropping onto an existing panel outlines that panel while it is the active target.
In snap mode, its left and right gaps
match its bottom gap. Resizing retains the selected horizontal anchor throughout
the gesture and after release; free resizing keeps the opposite corner fixed. Focus a resize handle and use arrow keys to resize; Shift uses larger steps. Size and free position persist
across close/reopen and reload. Escape cancels an active move or resize.
A smaller viewport fits the panel temporarily
without replacing its saved frame. Panel policy can disable resizing.
The public `floatingSidePanelPreferences` keys store movement (`snap` or `free`)
and the user frame (`x`, `y`, `width`, `height`); an empty frame uses the default size.

**Settings → Workbench → Appearance** contains **Show Side Panel bubble** and
**Default Side Panel**. The picker offers the Side Panel's available tabs and a generic
**Side Panel** option. Changing the default does not require clearing existing tabs.
Clicking the bubble activates the chosen tab when present.
Existing Side tabs keep their own resource when Main navigates elsewhere.
If a panel allows only one tab, choosing it restores its default view while keeping its resource.
An unavailable saved choice opens the generic shell and stays saved for when its
extension is enabled again. The dashboard defaults to **New session** only while
Sessions is enabled. Hiding the bubble leaves the regular panel controls
available. Fullscreen uses its temporary Side overlay without changing the saved layout.

The hidden launcher is inert and outside the accessibility tree. Panel content stays
mounted while closed, so minimizing and reopening preserves drafts. See the
[menu selection story](../../../packages/ui/src/components/overlays/menu-selection.canvas.tsx)
and [Side Panel stories](../../../packages/pstdio-dashboard/src/workbench/examples/side-panel/side-panel.canvas.tsx).

*Updated at: 2026-11-23*
