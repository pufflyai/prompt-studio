# Tables and boards

Configure data tables, kanban boards, and resource lists: actions, filters, saved views, charts, and paging.

## Views: filter, sort, and display

`Kanban` and `Table` share one view model. A view stores:

- `filter`: a rule is `{ attributeId, condition, value }`. Normal rules join with `"and"`. Optional `groups` contain one level of advanced rules, each with `conjunction: "and" | "or"` and `rules`. Normal rules and groups combine using AND. Whole-view OR filters remain supported and appear as one Advanced filter bubble in the dashboard. Groups cannot contain other groups.
- `sorts`: zero or one field and direction pair. Display settings and table headers edit this same single sort. An empty list keeps the board's manual order, or the query's order for a table.
- `settings`: board display settings (view mode, grouping, sub-grouping, visible properties), or table display settings (`grouping`, `rowNumbers`, `wrapRows`, `showStats`, `hiddenColumns`, `columnOrder`).

Search is screen state. It narrows what is on screen, is never saved, and is never sent to a query.

Boolean fields hold real `true` or `false` values. Their controls read as predicates, such as "Ticket is Archived" or "Ticket is not Archived". Set the component's `resourceKind` to a resource-kind ref to use its singular label as the subject; otherwise the subject is "Item". The property label supplies the predicate. `is false` and `is-not true` show the same negative predicate; `is-not` also includes rows with no value. In the CLI, use `--filter "archived is false"`. Data-table columns opt in with `type: "boolean"`; undeclared columns keep their existing text filters.

When changing an enum field to a boolean, declare its old stored IDs in `type.legacyValues`, for example `{ kind: "boolean", legacyValues: { active: false, archived: true } }`. The host normalizes saved rules before cleanup, and the renderer normalizes local view state before edits. This map never coerces row values or allows old option lists in new API writes. Keep the map while saved views may still use those IDs.

Each field kind accepts a fixed list of conditions. `VIEW_FILTER_CONDITIONS` in `@pstdio/sdk/extensions` is the only copy, and the dashboard, the views API, and `pst views` all read it.

| Field kind | Conditions | Sortable |
| --- | --- | --- |
| `string` | `contains`, `does-not-contain`, `is`, `is-not`, `is-empty`, `is-not-empty` | yes |
| `boolean` | `is`, `is-not`, `is-empty`, `is-not-empty` | yes |
| `number` | `is`, `is-not`, `gt`, `gte`, `lt`, `lte`, `is-empty`, `is-not-empty` | yes |
| `date` | `is`, `is-before`, `is-after`, `is-on-or-before`, `is-on-or-after`, `is-empty`, `is-not-empty` | yes |
| `enum`, `status`, `user` | `is-any-of`, `is-none-of`, `is-empty`, `is-not-empty` | yes |
| `enum-multi` | `has-any-of`, `has-all-of`, `has-none-of`, `is-empty`, `is-not-empty` | no |

A date value is a day (`2026-10-02`) or a day relative to today (`today`, `today-7`, `today+7`). Relative days resolve against the viewer's date each time the view renders. Option values are compared by value ID. The board title is a built-in `string` field with ID `title`.

Declare the starting view with `defaultFilter`, `defaultSorts`, and `defaultSettings`, and multiple starting views with `defaultViews`:

```tsx
defineView({
  id: "tickets",
  title: "Tickets",
  body: {
    kind: "composed",
    render: () => (
      <Kanban
        attributes={attributes}
        query={queryTickets}
        defaultFilter={{
          conjunction: "and",
          rules: [{ attributeId: "archived", condition: "is-any-of", value: ["active"] }],
        }}
        defaultSorts={[{ attributeId: "created", direction: "desc" }]}
        defaultViews={[
          {
            id: "urgent",
            title: "Urgent",
            settings: { viewMode: "board", columnGrouping: "status", rowGrouping: "none", displayProperties: ["id"] },
            filter: { conjunction: "and", rules: [{ attributeId: "priority", condition: "is-any-of", value: ["urgent"] }] },
            sorts: [{ attributeId: "updated", direction: "desc" }],
          },
        ]}
      />
    ),
  },
});
```

### Board swimlanes

In a board view, set `settings.swimlanes` to `{ field: "track", values: ["web", "mobile"] }` to show one horizontal lane per selected option. Use a groupable, single-select enum field different from `columnGrouping` and `rowGrouping`. Omit `values` to follow all options in field order. Views default to **None**. Set `swimlanes` to `null` to turn lanes off. Choose **Extension lane** (`"extension"`) to show the optional extension row under the same status grouping.

In **Display settings**, choose **Swimlanes** and the field. Drag a lane by its name or grip to move it up or down. On a touch screen, press and hold before dragging. Use **×** to remove a lane and **+** beside its name to add it back. Removing the last lane turns swimlanes off. Select the field again to restore its lanes. **Other** collects options without a dedicated lane. Tickets without a value have a separate lane. **Save view** remembers the layout. List mode keeps the setting for the next switch to the board.

Each cell retains its own sub-groups. A drop into a named lane updates the lane field together with the destination column and any targeted sub-group. **Other** accepts moves only within that lane. Lane counts reflect loaded cards, with a plus sign while another page is available. The board uses the view's existing filters and sorting. A configured swimlane layout replaces the optional compact extension lane in that view.

Data table columns can declare `type` (`"string"`, `"number"`, `"boolean"`, or `"date"`) and `groupable: true`. Without a type, a column whose values are all numbers is a number field and every other column is text. Columns are filterable by default. Declare `filterable: false` on a column to exclude it from Filter and reject saved rules for it. Query-returned columns use the same option and take precedence over declared columns. Disabling filtering keeps display, sorting, and grouping available. Only groupable columns appear under Grouping in the table's Display menu. Tables group by exact value; empty values form a last "No <column>" group.

### Extension lane example

A companion can supply a compact row above the board. Select **Extension lane** in **Display settings** to show it. This example targets a board with a `ready` status and a string field named `team`. Selecting **Design** filters the cards by team.

```ts
import { defineCommand, defineExtension } from "@pstdio/sdk/extensions";

const teams = defineCommand({
  id: "teams",
  title: "Teams",
  readOnly: true,
  run: async (_ctx, params: Record<string, unknown>) => {
    const design = {
      id: "design",
      title: "Design",
      columnKey: "ready",
      rule: { attributeId: "team", condition: "is", value: "design" },
    };
    const visible = Array.isArray(params.columnKeys) && params.columnKeys.includes("ready");
    const matches = !params.rowId || params.rowId === design.id;
    return { rows: visible && matches ? [design] : [], nextCursor: null };
  },
});

export default defineExtension({
  commands: [teams],
  boardLanes: [{
    target: { kind: "view", extensionId: "example.tasks", id: "tickets" },
    columnGrouping: "status",
    query: teams.ref,
  }],
});
```

Use dedicated read-only commands for the query and optional disclosure. For paged boards, the target query must apply the supplied lane rules before computing counts and pages. See [Compact board lanes](0014-api-versioning.md#compact-board-lanes-api-067) for compatibility and request limits.

### Inline charts and row height

Native table columns and the React `DataTable` support `renderer: { type: "sparkline" }`
and `renderer: { type: "bar-chart" }`. Supply a cell value as
`{ values: [12, null, 8], labels: ["Run 1", "Run 2", "Run 3"] }`.
Labels are optional. A null is an unmeasured gap; zero is a measurement.
Sparklines leave gaps and bar charts share a zero baseline, including signed values.
Entirely unmeasured cells show “No data”.

Both renderers accept an optional numeric `domain: [minimum, maximum]` to compare
cells on one scale, and a `unit` suffix such as `"ms"` or `"MB"`. Without a domain,
each sparkline fits its data. Bar charts always expand their scale to include zero, even with an explicit domain. Chart columns sort
and filter by the last non-null measurement. Their accessible name includes the
labels and values. Hover a bar or sparkline position to see its measurement; focus
a chart with the keyboard to see all its labels and values. Tooltips also identify
unmeasured sparkline positions.

Set `defaultSettings: { rowHeight: "tall" }` to start with taller rows. The Display
menu offers Compact, Comfortable, and Tall; the selected height belongs to the
saved view. Bar labels and values stay in tooltips at every row height; larger rows show thicker bars.
The default stays compact for existing views. Row wrapping remains independent.
Inline charts and row height need API 0.4.0 or later.

### Image columns

Native table columns and the React `DataTable` support `renderer: { type: "image" }`. A cell value is an image URL, `{ src, alt }`, or an array of either for a gallery. `src` is any image URL the dashboard can load, such as an `https:` or `data:image/` URL; the host does not check the scheme. Prefer alt text: search, sorting, filtering and screen readers use it, falling back to the file name.

```tsx
<Table
  query={queryShoes}
  columns={[
    { id: "photo", label: "Photo", renderer: { type: "image" } },
    { id: "brand", label: "Brand", renderer: { type: "image", shape: "circle", fit: "contain", showLabel: true } },
  ]}
/>
// A row value: { photo: { src: "https://cdn.example.com/shoe.png", alt: "Trail shoe, side view" } }
```

Thumbnails fill the row, so Comfortable and Tall row heights show larger previews. A gallery shows three thumbnails and counts the rest. Clicking a thumbnail opens the shared image viewer without activating the row; a gallery opens as a carousel. An image that fails to load shows a placeholder, and an empty value shows a dash. `fit` is `cover` (default) or `contain`; `shape` is `square` (default) or `circle`; `showLabel` shows the first image's alt text beside it. Image columns are text fields for filters. Image columns need API 0.5.0 or later.

The query receives `filter`, `sorts`, and the display `settings`. The new indexed collection query helpers infer [paged providers](#paged-tables-and-boards), which apply these controls before returning a bounded page. Custom providers without an explicit query mode retain the full-result contract: the renderer applies filtering and sorting to their returned rows.

API 0.2.0 removed these fields. Use the replacements below.

| Removed | Replacement |
| --- | --- |
| `defaultFilters: { status: ["todo"] }` | `defaultFilter` with an `is-any-of` rule (`has-any-of` for `enum-multi`) |
| `defaultSettings.ordering`, `settings.ordering` in `defaultViews` | `defaultSorts`, `sorts`; manual ordering is an empty list |
| `filters` in `defaultViews` | `filter` |
| `params.filters` and `params.settings.ordering` in a kanban query | `params.filter` and `params.sorts` |

The host sends only `params.filter`, `params.sorts`, and display settings. Historical saved-view migration still converts old stored filters and ordering; new declarations and requests must use the current fields.

## Native view toolbar actions

Write an `Action` with `subject="view"` in the toolbar of a `Table`, `Kanban` or `List`. It stays visible when the query returns no rows, so use it for commands such as creating a record or starting an experiment. The `Filters` and `Views` parts are the component's own controls.

```tsx
const experiments = defineView({
  id: "experiments",
  title: "Experiments",
  body: {
    kind: "composed",
    render: () => (
      <Table query={queryExperiments}>
        <Table.Toolbar>
          <Table.Filters />
          <Table.Views />
          <Spacer />
          <Action
            subject="view"
            variant="primary"
            label="Start experiment"
            icon="play"
            command={runExperiment.ref}
            params={{ source: "experiments" }}
          />
        </Table.Toolbar>
        <Table.Content />
        <Table.Pagination />
      </Table>
    ),
  },
});
```

A command with parameters opens a form, and the values from the form go to the command together with `params`. The form supports [command-backed choices](0003-command-and-process-api.md#command-backed-choices). An unknown command produces an error when the extension loads.

See [Compose actions and panels](0036-composed-views.md#compose-actions-and-panels) for `when`, `disabledWhen` and the other options of `Action`.

## Actions on rows

`Action` with `subject="row"` adds an entry to the menu of every row of a `Table`, `Kanban` or `List`. `subject="rows"` lets people select rows of a `Table` and shows the action above it while rows are selected. Write both beside the component, not in its toolbar.

```tsx
<>
  <Table columns={columns} query={queryArticles} onRowActivate={openArticle} />
  <Action subject="row" command={toggleRead.ref} icon="check" />
  <Action subject="rows" command={deleteArticles.ref} icon="trash-2" destructive />
</>
```

| Declaration | What the host passes |
| --- | --- |
| `Action subject="row"` | Command params `{ rowId }`: the row's `id` string |
| `Action subject="rows"` | Command params `{ rowIds }`: an array of the selected rows' `id` strings |
| `onRowActivate` | `{ row }`: the row object. For a table, this is the row your `query` returned, `{ id, values, resource? }`. |

Declare the parameter on the action's command, such as `rowId: params.text({ required: true })` or `rowIds: params.json<string[]>({ required: true })`. Load the item by its ID in the handler. An action command does not receive `row` or `values`.

A table runs a row action at once and then refreshes the view. On a board, a row action whose command declares parameters first opens the shared parameter form with `rowId` filled in. A command with no parameters runs at once.

Use `onRowActivate` to open the row. Request navigation with `ctx.navigation.open(target)` and return nothing. A returned target does not navigate.

## Kanban create results

A successful `createRow` result with string `id` and `title` is passed to the renderer's declared `onRowActivate` callback. That callback owns navigation through `ctx.navigation.open` with an explicit page or panel target. Creating a resource does not choose its presentation. Use the same activation callback for opening an existing row and a newly created row.

Do not return `metadata.resourceParent` or infer a view from a resource type. Resource hierarchy and page destinations are separate contracts. See the [Kanban host](../../../packages/pst-dashboard/src/workbench/extension-host/contributions/kanban-renderer-contributions.ts) and the [workbench cookbook](../../guides/extensions/0002-workbench-cookbook.md).

## Shared views

`defaultViews` defines the starting views for a collection with no saved views. The host saves them as ordinary project views that people and agents can edit, rename, reorder, and delete. At least one view must remain. `defaultActiveViewId` chooses the initial default. Saved project views and their shared default take precedence after initialization. Do not store a second copy in extension storage.

The host saves user-created views for kanban, resource list and data table views per project, extension instance and local view ID. Query-returned attributes, columns, and status options are used to validate settings, rules, and sorts. Keep field IDs stable across releases. A successful query can clean rules for removed fields and options from saved views; a failed query never removes them.

Use [board view commands and APIs](../cli/0009-board-views.md) for agent workflows. `KanbanRendererViewsSource` and `DataTableViewsSource` supply shared views and asynchronous mutations to the UI renderers. The workbench accepts a subscribable views provider from its host. Standalone callers need a views source to persist view changes.

## Resource lists

`List` shows resources in rows, with the same view bar, filters, ordering and properties as a board. It has one display, a grouping with any number of sub-groupings, and no row dragging.

```tsx
import { defineView } from "@pstdio/sdk/extensions";
import { List } from "@pstdio/sdk/extensions/components";

const resources = defineView({
  id: "resources",
  title: "Resources",
  body: {
    kind: "composed",
    render: () => (
      <List
        attributes={[{
          id: "device", label: "Device", groupable: true, filterable: true,
          type: { kind: "enum", options: [
            { value: "local", label: "This device", color: "green", note: "Online", canCreate: true },
          ] },
        }]}
        defaultSettings={{ columnGrouping: "device", showChildren: true }}
        query={async () => ({ rows: [{
          id: "workspace", title: "Improve search", icon: "folder",
          attributes: { id: "WS-12", device: "local" },
          children: [{ id: "session", title: "Check results", icon: "message-square", attributes: {} }],
        }] })}
      />
    ),
  },
});
```

Enum options define group labels, dot colors and optional short `note` text. `canCreate: true` shows an Add action when the list also declares `createRow`. Its `columnParam` receives the group value, using the same creation form as kanban. Groups count parent resources and collapse independently. Children can have their own `children`; each level nests one indent further and collapses independently. Row IDs must be unique across parents and all levels of children.

Set `subGroupings` to further groupable attributes, outermost first, to split each group again, such as rules grouped by region, then channel, then severity. Each level uses a different attribute. Sub-groups count the loaded resources they contain and collapse independently; sub-groups without resources are absent. Add actions stay on the top-level groups. Without a grouping there are no sub-groupings. `rowGrouping` stays `"none"` for resource lists. Sub-groupings and deeper children need API 0.5.0 or later.

Groups without source resources are absent, so their Add actions are also absent. Supply a creation toolbar action for a new empty collection or to create the first resource in an unused group.

Rows reuse kanban shorthand (`attributes.id`), property chips, badges, dates and resource menus. Each row can declare an optional icon and navigation target. The Display menu offers Grouping, then Sub-grouping, Sub-grouping 2 and so on (added with **Add sub-grouping**), Child rows (Show or Hide), ordering and visible properties. `defaultViews` uses `ResourceListRendererSettings`: `columnGrouping`, `displayProperties` and optional `subGroupings` and `showChildren`. The host persists these alongside the filter and sorts using the existing collection-view store. Its wire settings also contain the fixed `viewMode: "list"` and `rowGrouping: "none"` fields.

Give an attribute `display: { kind: "text", position, width }` to show plain text instead of a badge. In a list, `position: "lead"` makes a column before the title, `"title"` puts muted text after the title, and `"end"`, the default, puts it at the end of the row. `width` sets the column width in pixels. A board shows the text with the card's other properties. Set `emphasized: true` on a row or card that should stand out, such as an unread message.

See the [example extension](../../../packages/pst-dashboard/src/workbench/canvases/examples/onboarding/extensions/resource-list-extension.tsx) and the **ResourceList** onboarding Canvas preview. The shared list skeleton and empty state cover first load and empty queries. `queryMode: "paged"`, refresh events, `Action` and activation callbacks work as on a board.

## Paged tables and boards

From API 0.5.0, `defineView` defaults queries created by
`collectionViewQuery` or `collectionTableQuery` to `queryMode: "paged"`. Existing
custom callbacks retain their full-result contract when rebuilt with the new SDK;
custom bounded providers explicitly set `queryMode: "paged"`. For a genuinely small fixed list,
declare `queryMode: "static"` and `maxRows` between 1 and 500. The host checks
the bound, including nested rows. Both modes reject complete collection reads
through storage or workspace APIs, including nested command calls. Query only
the required projections and use database aggregates for counts. Providers without an explicit bounded mode retain their existing full-result contract.

Kanban and resource-list views can set `supportsFieldsOnly: true` when their
filter options can be read independently of their rows. For saved-view validation
the host then invokes `query` with `fieldsOnly: true`. Return all current
`attributes`, including dynamic enum options. The result may use `rows: []`.
Paged providers still return their usual page metadata. The host preserves saved
filters when field discovery fails or the attributes are missing. Older hosts
continue to request rows.

For a new resource, use `collectionViewQuery({ index, attributes, resourceKind })`
from `@pstdio/sdk/extensions`, or `collectionTableQuery({ index, columns,
resourceKind })`. `defineExtension` installs their collection-scoped index before
queries run. These helpers translate filters, search, the first supported sort,
grouping and collapsed groups before selection. Table helpers also return
requested statistics for scalar projections. Date controls use the viewer's
calendar; option search uses resolved display labels and text sorting uses the
viewer locale with numeric, case-insensitive ordering. Custom display values
need explicit query projections and matching search predicates through `fields`.
Dynamic computed or related date values must supply `date.dayField`,
`date.textField`, and `orderField` projections for the controls they expose.
Declared local dates and literal or conditional computed dates are formatted by
the helper using the viewer's locale and time zone.

To share a projection between a command and several views, define the source
once in a data module. This SDK helper adds no host contribution.

```ts
import { defineCollectionSource } from "@pstdio/sdk/data"

export const items = defineCollectionSource({
  index: {
    name: "items",
    collection: "items",
    fields: {
      id: { type: "string", derive: { kind: "collectionKey" } },
      title: { type: "string", path: ["title"] },
      phase: { type: "string", path: ["phase"] },
    },
  },
  fields: { state: { field: "phase", kind: "string" } },
})
```

In a command, call `items.read(ctx.storage, { page, filter, sorts, groups })`.
The result contains `records` and `page`. Each record includes the indexed ID,
title and requested fields under their storage names. For example, requesting
`state` selects `phase`. Use `idField` and `titleField` for custom index keys.
A direct read defaults to ID and title. Declare `storageIndexes: [items.index]`
in the extension when using the source without a native view.

In the UI module, pass `{ ...items, attributes }` to `collectionViewQuery` or
`{ ...items, columns }` to `collectionTableQuery`. Keep the existing view ID
and settings. Both adapters share the projection and install its index once.
The source stays local to the extension. A webview can use the existing typed
command client to read the data its command exposes.

The host passes `params.page` with a limit of at most 500, a zero-based offset,
optional cursor and expected revision, search text, selected field IDs, and
collapsed table group keys. `page.presentation` supplies resolved option labels
and empty-group keys so query search and collapse match the native controls.
Set `initialPageSize` on a paged table or board to
request a larger page; tables can also offer `pageSizeOptions`. Fields include
visible columns/properties and active grouping fields. `page.searchFields`
separately names the displayed searchable fields. Badge-list displays also
request their companion item field. Apply `params.filter`, `params.sorts`, and
search to the complete indexed collection before selecting a page. Return the
requested fields and only the bounded rows.
Do not load every record to calculate a page, group count, badge, or total.

Preserve the controls' filter semantics. Scalar string `is` and `is-not` use
locale-independent JavaScript lowercase matching, as do `contains` and
`does-not-contain`. Map them to the public `equalsIgnoreCase`, `contains`, and
`not` storage predicates. An empty text rule is incomplete and does not filter
rows; use `empty` and `notEmpty` for the explicit empty-value controls.

Search trims surrounding whitespace and uses the same locale-independent
lowercase rule. It matches displayed text: visible table columns, or the board's
title and displayed properties. A selected grouping field can still be hidden
and must not become searchable only because it occurs in `page.fields`.
`textContains` supports ordinary string, number, and boolean display text.
Providers with date labels, custom display labels, diff summaries, or other
formatted cells must translate searches to those display semantics before
paging; matching their raw stored value is not equivalent.

Return `{ rows, page }`, where `page` contains:

- `revision`: the committed owner/query revision shared by rows and aggregates.
- `cursor`: the next opaque cursor, or `null` at the end.
- `total`: rows matching the view filter before search.
- `filteredTotal`: rows matching filter and search, excluding collapsed table groups.
- `groups`: complete grouping counts, each with `field`, `value`, and `count`.
  Subgroups also identify their parent field/value. Missing values use `null`.
  At most 500 grouped combinations produce at most 1,000 parent/subgroup summaries.
- `statistics`: requested table column summaries, keyed by field ID, when a
  visible statistics control requests them. Never calculate these from one page.

Use `storageIndexes` to declare query fields and orderings. The host registers
them as metadata. Use `ctx.storage.records.query` and `aggregate` with the
definition matching the requested ordering, including
a stable tie order. Check that every aggregate revision matches the selected page.
When `page.cursor` is present, pass it to storage and omit `offset`; otherwise
pass `offset`. Pass `page.revision` in either case. Direct page navigation therefore
uses one query for the selected page. See
[direct page navigation](../sdk/0004-storage.md#direct-page-navigation).

Resolve related records only for returned rows, using `readMany` or
`ctx.resources.identityMany` batches of at most 100. Keep full bodies out of row
responses unless those bodies are the explicitly selected content. Row and
selection actions receive the selected row IDs and can read their details when
the action runs. Selection retains explicitly chosen rows across table pages;
Select all selects loaded rows, not unseen records.

Table page controls and board scrolling request new pages. Board columns and
lists also provide a keyboard-accessible Load more action. A column can have a
positive complete count before any of its cards occur in the loaded page; the
load action requests the next bounded page rather than fetching the whole group.
During table navigation, the visible page label and row numbers stay with the
accepted rows, while a loading status names the requested page. Changing search,
filters, ordering, display fields, or grouping starts from the first page. An
obsolete request is cancelled and cannot replace a newer page. Refresh events
remain scoped to the renderer; after an edit they reset its page sequence while
keeping the previous rows visible until the replacement arrives. A stale revision
keeps those rows and shows Retry, which reloads from the first page.

*Updated at: 2026-12-28*
