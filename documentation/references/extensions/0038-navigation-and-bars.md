# Sidenav, status bar, and action bars

Add entries to the project sidebar, widgets to the status bar, and native toolbars to a view.

## Sidenav levels

> **Deprecated.** Do not give a page its own `content` tree in new extensions. Keep the project navigation in place: own its rows with the mode, list a page's items in its main view, and show what belongs to one resource inside its view with [`<Panel>` or `<Include>`](0036-composed-views.md#compose-actions-and-panels). Existing trees keep working for now. Tickets and workspaces no longer use one.

A page-owned content navigation tree starts a sidenav level. Its sections replace the mode content while that page or any child location is open. The nearest owner in the page location parent chain wins, so levels can nest. Pages with only header or footer trees do not start a level.

This extension adds a Recipes row to the project navigation. The row opens the Recipes page. That page owns the `recipe-list` tree, so the recipes replace the project navigation. Opening a recipe keeps the level, because the Recipe page declares Recipes as its parent.

```ts
import {
  defineExtension,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";

const recipe = defineResourceKind({ id: "recipe", label: "Recipe", icon: "chef-hat" });
const recipes = [
  { id: "pancakes", title: "Pancakes" },
  { id: "ramen", title: "Ramen" },
];

const recipeView = defineView({
  id: "recipe",
  title: "Recipe",
  body: { kind: "controls", query: async () => ({ values: {} }) },
});

// Opening this page starts the Recipes level.
const recipesPage = definePage({
  id: "recipes",
  title: "Recipes",
  path: "recipes",
  mode: workbenchModes.project,
  main: { kind: "panels", empty: recipeView.ref },
  slots: [],
});

// A child page keeps the Recipes level open through its declared parent.
const recipePage = definePage({
  id: "recipe",
  title: "Recipe",
  path: "recipe",
  mode: workbenchModes.project,
  parent: recipesPage.ref,
  resource: { kinds: [recipe.ref] },
  main: { kind: "view", view: recipeView.ref, cardinality: "one" },
  slots: [],
});

const recipeList = defineView({
  id: "recipe-list",
  title: "Recipes",
  body: {
    kind: "tree",
    body: async () => [
      {
        id: "recipes",
        label: "Recipes",
        collapsible: false,
        nodes: recipes.map(({ id, title }) => {
          const resource = { type: recipe.id, id, label: title };
          return {
            id,
            label: title,
            icon: "chef-hat",
            resource,
            target: { kind: "page", page: recipePage.ref, resource },
          };
        }),
      },
    ],
  },
});

export default defineExtension({
  resourceKinds: [recipe],
  views: [recipeView, recipeList],
  pages: [recipesPage, recipePage],
  navigationItems: [
    // The main level shows one row that opens the level.
    defineNavigationItem({
      id: "recipes",
      owner: workbenchModes.project,
      slot: "content",
      label: "Recipes",
      icon: "chef-hat",
      group: "",
      action: { kind: "page", page: recipesPage.ref },
    }),
  ],
  navigationTrees: [
    // A page owner starts a level instead of adding rows to the project navigation.
    defineNavigationTree({
      id: "recipe-list",
      owner: recipesPage.ref,
      slot: "content",
      view: recipeList.ref,
      resourceScope: "project",
    }),
  ],
});
```

The header and footer keep the mode's sections, followed by the sections of every open level from the outermost inward. Header rows therefore stay visible in nested levels. Rows that users drag into the header or footer also stay there inside levels.

Inside a level, the shared Sidenav adds a fixed left-arrow button labeled Back to followed by the current mode name, such as Back to project. It is the first entry in the main navigation content, with the same padding and row spacing as other entries. It cannot be moved or hidden. Selecting it opens the last root-level page, or the configured default when no root-level page has been used. The breadcrumb and browser history also remain available.

The same action is available with **Alt+Shift+Up**, both outside and inside shortcut mode. Its shortcut hint appears on the return row in keyboard mode, and it is listed under the current mode's name in shortcut discovery and the command palette.

Users can hide and reorder a level's labeled sections, but its rows keep the order their owner gives them.

A level page without a declared parent, such as Notes, has nothing outside the level in its breadcrumb. The host then leads that breadcrumb with a project crumb. It opens the last location the user visited outside every level, or the start page when there is none. A page whose mode sets `chrome.sidenav` also hides the project rows, so it counts as a level here. Extensions need no code for this: declare a `parent` when the level belongs under another page, and leave it out when the level is a top-level page.

For example, Notes contributes one mode-owned navigation item opening its Notes page. Its note-list tree is owned by that page. Notes are top-level rows in a section with a New note action. A compound target opens the Notes page and pins the chosen note panel; the location remains in the Notes level. To add sections at the main level, own them with the mode instead of a page.

The conversation view composes its session controls in JSX. Session rows set `resource` explicitly. Visibility and execution use the clicked session. New session and Switch session are in the menu of the conversation's tab. Switch session opens a scoped resource search.

## Status bar widgets

Status widgets use `workbenchSlots.statusBarLeading`, `statusBarCenter` or
`statusBarTrailing` as their initial alignment. People can drag the widget
surface or use its alignment menu. Inline iframe controls keep their pointer
input, so their surrounding padding is the drag surface. The host retains the
chosen alignment and order when an extension reloads. An optional `popover` view
makes the host own the indicator's click and keyboard activation. Inline controls
remain available in status widgets without a popover. Keep the indicator's
background transparent so the host can paint one surface across the widget,
including its hover and focus states.

From API 0.7.0, a widget with a `popover` can omit its own `view` and declare a `label`, an `icon`
and an optional `activity`, like a navigation item. The host then draws the
indicator and shows the unseen-activity dot. To open the popover from a
keybinding, command result or link, use the navigation target
`{ kind: "status", item: statusItem.ref }`. Only one status popover is open at a
time. The target fails when the item has no popover or the current mode hides it.

Status-bar webviews and their popovers receive optional `WebviewHostProps.statusBarContext` through
the reactive `propsStore`. It contains the active mode, the routed Main page, and the focused or
selected content view with its region and instance ID. A widget keeps its own placement and resource
binding. Context resources contain identity fields for the current project. Use the corresponding
public resource or command APIs to read their data.

Subscribe to the store to update the widget in place as people switch pages or tabs. On hosts that
omit the status-bar context, use the widget’s normal fallback.

## Native action bars

A view can declare `body.kind: "actionBar"`. Use it for tool rails and
compact command bars whose labels and menus must remain readable beside isolated
webviews. The workbench renders the buttons, tooltips and menus in its document.
Canvas, inspector and other custom content keep their iframe isolation.

An action bar in the activity region follows its dock: top and bottom use a
horizontal row and left and right use a vertical rail. Tooltips, menu placement
and arrow-key navigation follow that axis. Other placements use the view body's
optional `orientation`.

```ts
const tools = defineView({
  id: "tools",
  title: "Tools",
  body: {
    kind: "actionBar",
    refreshEvents: [documentChanged],
    query: async (ctx, { renderer }) => {
      const state = await readDocument(ctx, renderer.resource);
      const move = {
        id: "move",
        label: "Move tool",
        icon: "Move",
        selected: state.tool === "move",
        action: { kind: "command" as const, target: {
          command: selectTool.ref, params: { tool: "move" },
        } },
      };
      return { items: [
        move,
        { id: "document", label: "Document actions", icon: "Ellipsis",
          items: [{ ...move, selected: false }] },
      ] };
    },
  },
});
```

Set `mode.chrome.activity` to the view's ref for a native rail. The same view can
be placed in a page or panel. Outside the activity region, orientation defaults
to `vertical`; use `horizontal` for a command row. Snapshot order sets the
default order. People can drag top-level buttons or reorder the focused button
with Alt and the arrow keys along the bar. The host saves their order per
project and view using the item IDs. Menu actions can declare `group` to separate
related commands.

Queries return actions with stable IDs, labels, icons, navigation targets and
optional `selected` and `disabled` state. A menu has an `items` array of actions
instead of an `action`. Return only actions available in the current context.
Set a menu's `includeResourceActions: true` to append the current primary resource's
actions, including live `registerWebviewResourceAction` callbacks. The host uses
that resource's exact placement, project and lifecycle. It refreshes registered
actions as they change, retains shared menu focus handling, and drops stale
callbacks when their view disconnects. This needs API 0.5.1 or later.
The host resolves local command refs against the contributing extension and
shows hints from the shared keybinding system. Bound command parameters stay
the same for people and agents.

Chrome follows the active page's primary resource. A resource-bound placement
uses its own resource. Declared refresh events update the snapshot; changing the
resource releases the old read and closes its menus. Disabling or removing the
contribution disposes its view. Arrow keys, Home and End move through enabled
buttons. Escape, outside click and clicking the open trigger dismiss a menu.

Action bars need API 0.5.0 or later. The host advertises the
`view.actionBar.v1` capability. Older view kinds and activity items stay supported.

*Updated at: 2026-12-27*
