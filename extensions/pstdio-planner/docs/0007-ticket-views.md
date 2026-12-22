# Switching ticket views

In **Project Planner → Workflow & automation**, turn on **Enable React Tickets**. Open **Tickets (React)** in Project Planning. A normal card click opens its ticket. With **Review in place** selected, a click shows pending requests beside the board. Select another card and return to resume an unfinished answer. Drafts are local to the mounted page. Submit them before closing the page or changing projects.

The original **Tickets** page and its shortcut stay available. Use it for workbench selection passed to an agent and for host-specific actions during rollout. The **Review Queue** shows pending tickets across the project independently of board filters.

## One collection

The extension entry composes `plannerData` from `src/planner-data.ts` with its UI contributions. Exporting `plannerData` alone registers the same storage, commands, hooks and ticket resource kind. The following commands work without opening a page.

| Operation | Purpose |
| --- | --- |
| `tickets.fields`, `tickets.page` | Read fields and a bounded projection with filter, sort, search and count information. |
| `tickets.details`, `tickets.parents` | Read the ticket hierarchy and optional relationships. The client maps the result to links, badges and cards. |
| `tickets.move` | Change status, tags or milestone. Omit order to keep position, pass an empty order to append, or specify `beforeTicketId`. |
| `tickets.views`, `tickets.views.edit` | List, create, update, reorder or remove saved views, or change the project default. |

Both of these commands return the same saved IDs and default.

```sh
pst views list --board pstdio.planner.collection.tickets
pst views list --board pstdio.planner.view.tickets
```

With only the collection installed, use `pst views update --id <saved-id> --filter "title contains rollout"` to change the query. Existing presentation settings survive the edit. The SDK and host must support collection registration before installing this version of Planner.

## Rollback and retirement

1. Save a filter, set the view as default and move a ticket. Record the view ID, ticket ID, status, order and milestone.
2. Turn off **Enable React Tickets**, open **Tickets** and repeat the two CLI reads. Confirm the same values. Re-enable the setting and verify each record appears once. No export or copy is needed.
3. Keep the original route through the rollback window. Before switching defaults, check agent selection, shortcuts, attachments, menus, reconnects and access changes. Compare production load time, transfer size, reads, idle work, two-panel memory and time to an actionable request using one project.

The React page requires no new workbench renderer. Both paths use the same ticket selection, movement and relationship code. Shared controls and queries can outlive a specific host renderer.

Keep the native adapters until their consumers migrate. Social Radar still uses a board. Cloud Control and development insights use tables. Workspaces uses resource lists. Notes, Session Browser, Agents, Channels and other extensions use trees or controls. Keep the native workspace views, extension examples and existing external contracts supported. Migrate each caller and publish the replacement and deprecation window before removing dispatch, registration, schema validation or compatibility tests for a renderer kind. Retain the shared UI exports, permissions, storage, navigation and editing lifecycle.

*Updated at: 2026-12-22*
