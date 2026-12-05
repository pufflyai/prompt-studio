import { expect, test } from "bun:test";
import { createScopedQueryClient, type ResourceRef, type ViewFilterGroup } from "@pstdio/sdk/extensions";
import type { KanbanRendererSettings } from "../../../core";
import {
  getWorkbenchOperations,
  operationSubject,
  resourceOperationSubject,
} from "../../../core/registries/mutations/operations";
import type { ResourcePreviewChanges } from "../../../core/registries/resources/resource-preview";
import { archiveColumnDomain, settlingOperations } from "../collection-operation-projection";
import {
  kanbanBoardAwaitsSettling,
  projectKanbanBoard,
  projectKanbanColumnArchive,
  projectKanbanResourceChange,
} from "./project-kanban-resource-change";

const ticket: ResourceRef = { type: "ticket", extensionId: "pstdio.planner", projectId: "project", id: "ticket" };
const archive = { archived: true, attributeId: "archived", value: "archived" } as const;
const active: ViewFilterGroup = {
  conjunction: "and",
  rules: [{ attributeId: "archived", condition: "is-any-of", value: ["active"] }],
};
const otherRow = { id: "other", title: "Other", attributes: { status: "backlog", archived: "active" } };
const snapshot = {
  rows: [
    { id: ticket.id, title: "Ticket", resource: ticket, attributes: { status: "done", archived: "active" } },
    otherRow,
  ],
  attributes: [
    {
      id: "archived",
      label: "Archived",
      filterable: true,
      type: {
        kind: "enum" as const,
        options: [
          { value: "active", label: "Active" },
          { value: "archived", label: "Archived" },
        ],
      },
    },
  ],
  page: {
    revision: "r1",
    cursor: "next",
    total: 9,
    filteredTotal: 9,
    groups: [
      { field: "status", value: "done", count: 4 },
      { field: "status", value: "backlog", count: 5 },
    ],
  },
};

test("archive and delete remove one card from active results and preserve other cards", () => {
  for (const change of [archive, { removed: true } as const]) {
    const projected = projectKanbanResourceChange(snapshot, ticket, change, active);
    expect(projected.rows).toEqual([otherRow]);
    expect(projected.rows[0]).toBe(otherRow);
    expect(projected.page).toMatchObject({ total: 8, groups: [{ count: 3 }, { count: 5 }] });
    expect(projectKanbanResourceChange(snapshot, { ...ticket, projectId: "other" }, change, active)).toBe(snapshot);
  }
  expect(snapshot.rows[0].attributes.archived).toBe("active");
});

test("archive changes an all-tickets view in place and clears a whole active column count", () => {
  const all = projectKanbanResourceChange(snapshot, ticket, archive, { conjunction: "and", rules: [] });
  expect(all.rows[0].attributes.archived).toBe("archived");
  expect(all.rows[1]).toBe(otherRow);
  expect(all.page).toBe(snapshot.page);

  const cleared = projectKanbanColumnArchive(snapshot, "done", active);
  expect(cleared.rows).toEqual([otherRow]);
  expect(cleared.page).toMatchObject({ total: 5, groups: [{ count: 0 }, { count: 5 }] });
  const unloaded = { ...snapshot, rows: [otherRow] };
  const clearedUnloaded = projectKanbanColumnArchive(unloaded, "done", active);
  expect(clearedUnloaded.rows).toEqual([otherRow]);
  expect(clearedUnloaded.page).toEqual(cleared.page);
});

const settings: KanbanRendererSettings = {
  viewMode: "board",
  columnGrouping: "status",
  rowGrouping: "none",
  displayProperties: [],
};
const query = { sourceId: "pstdio.planner.view.tickets", queryScope: { projectId: "project" }, projectionKey: "board" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const boardOperations = () => {
  const operations = getWorkbenchOperations(createScopedQueryClient({ runtimeId: "desktop", extensionId: "pstdio" }));
  const changes = (): ResourcePreviewChanges =>
    new Map(
      operations
        .getSnapshot()
        .pending.flatMap((entry) =>
          entry.domain === "resource.presentation" ? [[entry.id, entry.intent as never] as const] : [],
        ),
    );
  const awaits = () => {
    const { pending } = operations.getSnapshot();
    const settling = settlingOperations(pending);
    return kanbanBoardAwaitsSettling(snapshot, changes(), { pending, settling }, settings, active, query);
  };
  const archiveDone = (reconcile: () => void | Promise<void>) =>
    operations.submit({
      domain: archiveColumnDomain,
      projectId: "project",
      subjects: [operationSubject(archiveColumnDomain, "project", query.sourceId, "done")],
      title: "Archive column",
      intent: { columnId: "done", projectionKey: query.projectionKey },
      write: () => {},
      reconcile,
    });
  const editTicket = (change: object, reconcile?: () => void | Promise<void>) =>
    operations.submit({
      domain: "resource.presentation",
      projectId: "project",
      subjects: [resourceOperationSubject(ticket)],
      title: "Edit ticket",
      intent: { resource: ticket, change },
      write: () => {},
      reconcile,
    });
  return { operations, awaits, archiveDone, editTicket };
};

test("board paging waits for an archive that is settling but not for one the user must check", async () => {
  const { operations, awaits, archiveDone } = boardOperations();
  const read = Promise.withResolvers<void>();
  const column = archiveDone(() => read.promise);
  await settle();
  expect(awaits()).toBe(true);
  read.reject(new Error("The connection was closed."));
  await expect(column.result).rejects.toThrow("The connection was closed.");
  const { pending, recovery } = operations.getSnapshot();
  expect(recovery.map(({ status }) => status)).toEqual(["unconfirmed"]);
  // The unconfirmed archive still shows, but paging no longer waits for it.
  expect(projectKanbanBoard(snapshot, new Map(), pending, settings, active, query)).not.toBe(snapshot);
  expect(awaits()).toBe(false);
});

test("board paging does not wait for card changes or queued writes held by a Check", async () => {
  const { operations, awaits, archiveDone, editTicket } = boardOperations();
  const column = archiveDone(() => {
    throw new Error("The connection was closed.");
  });
  const unconfirmed = editTicket(archive, () => {
    throw new Error("The connection was closed.");
  });
  // Archive all again: it queues behind the unconfirmed archive of the same column.
  archiveDone(() => {});
  const results = await Promise.allSettled([column.result, unconfirmed.result]);
  expect(results.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
  expect(operations.getSnapshot().pending.map(({ status }) => status)).toEqual([
    "unconfirmed",
    "unconfirmed",
    "queued",
  ]);
  expect(awaits()).toBe(false);
});

test("board paging still waits for a card change that is settling", async () => {
  const { awaits, editTicket } = boardOperations();
  const read = Promise.withResolvers<void>();
  const change = editTicket(archive, () => read.promise);
  await settle();
  expect(awaits()).toBe(true);
  read.resolve();
  await change.result;
  expect(awaits()).toBe(false);
});
