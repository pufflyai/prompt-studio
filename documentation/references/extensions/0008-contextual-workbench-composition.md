# Workbench composition

Extension UI is built from views, pages, and modes. This page explains what each one owns and how they share the workbench's panel regions.

## Views, pages, and modes

A view supplies content. A page owns its route and names the resource and the view it shows. A mode owns shared panels, chrome, and region policy. A resource identifies data. Its owner resolves its normal presentation and can select [related resources to open](0019-related-resource-openings.md).

Define each view body once with `defineView`. Native tree, file, controls, table, and Kanban views follow the same placement rules as webviews.

A page declares `resource: { kinds }` and one `view`. Sections and panels that belong to the page go in that view, as [`Tabs`](0036-composed-views.md#tabs) and [`Panel`](0036-composed-views.md#panels). A mode placement holds a static view or a resource binding. A binding declares `kinds`, `view`, and an optional `add` action.

## Regions and targets

Main, Side, and Secondary are the three panel regions. Main shows pages. Mode placements fill the other two.

Use page targets to change location and panel targets for auxiliary content. A page target can name a section with `tab`. A panel target names a placement, and opens it without changing the page location. A compound page-and-panel target enters a page before opening a panel, and commits only when all steps resolve.

Sessions consumers use `sessionBrowser.commands.create` from `@pstdio/sdk/extensions`.
Use `side: true` to create a draft beside the current page. Its optional `panel`
is a declared `PlacementRef`; omitting it selects the Sessions Project placement.
Compatibility callers can supply an existing placement in another mode without
owning draft identity or persistence. Normal placement availability and resource
binding checks still apply. `replace: true` instead switches the invoking viewer;
the captured Main or Side placement remains the navigation owner.

Current-view keyboard commands receive the selected target's resource, region and
placement. That placement is captured before awaiting an extension response, so
a returned viewer action cannot accidentally act on another focused panel.

## Mode chrome and navigation

Navigation items and trees contribute to the default host sidebar, including in custom modes. When a mode omits a chrome key, the host keeps its own navigation there, including custom-mode navigation items. A declared view replaces that chrome; `false` hides it. Mode placements keep their identity across pages in the same mode and are removed when their owner is removed.

## Status details

From API 0.3.0, a status bar item can declare `popover: details.ref`
alongside its `view` and `slot`. The dashboard advertises
`status-bar-item.popover.v1`. Hosts without that capability reject the contribution.
Both references must name registered views.

The host opens the detail view above the item, aligned with its leading or trailing
slot. Its content can extend beyond the status bar iframe. Webviews use their
intrinsic height, and long details scroll inside the shared popover. Details
preload before the first click. Closing hides them and keeps their state and
webview, so reopening reuses the loaded view. Removing the status item
or unmounting the workbench releases the detail view. The status view remains
mounted while the details are closed. Existing items without `popover` keep their
current behavior.

Native view effects pause while hidden. Webviews keep their bridge connected and receive
`document.hidden`, `document.visibilityState`, and `visibilitychange` updates for their
host presentation as well as the browser document. Webviews should suspend subscriptions
and timers while hidden; React views can place their content inside an `Activity` driven
by document visibility. The visibility listener must sit outside that Activity so it can
resume the content. Performance Monitoring follows this contract and prepares one snapshot
without retaining a live subscription while closed.

## Examples

The [workbench cookbook](../../guides/extensions/0002-workbench-cookbook.md) links working examples for editable pages, inspectors, shared panels, editor collections, provider refs, and webview lifecycle. See also [Contributions](0004-contribution-api.md), [Modes and layout](0009-modes-and-layout.md), and [Navigation and layout state](0010-navigation-and-layout-state.md).

*Updated at: 2026-12-28*
