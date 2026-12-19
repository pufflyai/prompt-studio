import { afterEach, expect, test } from "bun:test";
import { getCollection, getWriter } from "@/lib/sync/collections";
import { toDashboardExtensionResource, toDashboardRowResource } from "./extension-kanban-adapter";

const workspaceId = "tree-resource-workspace";
const projectId = "tree-resource-project";
afterEach(() => getWriter("workspaces")?.remove(workspaceId));

test("extension resource rows inherit their owner's icon and retain document overrides", () => {
  const kinds = [
    { id: "other.ticket", localId: "ticket", extensionId: "other", icon: "bookmark" },
    { id: "pstdio.planner.ticket", localId: "ticket", extensionId: "pstdio.planner", icon: "component" },
  ];
  const ticket = { type: "ticket", id: "ticket-1", extensionId: "pstdio.planner" };
  expect(toDashboardExtensionResource(ticket, projectId, kinds)?.icon).toBe("component");
  expect(toDashboardExtensionResource({ ...ticket, icon: "file-text" }, projectId, kinds)?.icon).toBe("file-text");
  expect(toDashboardExtensionResource({ type: "ticket", id: "ticket-2" }, projectId, kinds.slice(1))).toMatchObject({
    extensionId: "pstdio.planner",
    icon: "component",
  });
});

test("resolving an extension resource preserves its document metadata", () => {
  const resource = {
    type: "ticket",
    id: "ticket-1",
    extensionId: "pstdio.planner",
    projectId,
    metadata: { documentId: "notes" },
  };
  const resolved = toDashboardExtensionResource(resource, projectId);
  expect(resolved?.projectId).toBe(projectId);
  expect(resolved?.metadata).toEqual(resource.metadata);
  expect(toDashboardExtensionResource({ ...resource, metadata: undefined }, projectId)?.metadata).toBeUndefined();
});

test("extension workspace resources use current host capabilities and keep their ticket parent", () => {
  getCollection("workspaces");
  const row = {
    id: workspaceId,
    project_id: projectId,
    name: "Current workspace name",
    workspace_shorthand: "WS-1",
    provider_state: "ready",
    execution_kind: "local",
    is_default: false,
    provider_capabilities_json: { delete: true, files: "write", diff: true },
  };
  const parent = { type: "ticket", id: "parent-ticket", label: "Parent ticket" };
  const resource = { type: "workspace", id: workspaceId, metadata: { resourceParent: parent } };
  getWriter("workspaces")!.upsert(row);

  expect(toDashboardExtensionResource(resource, projectId)).toMatchObject({
    type: "workspace",
    id: workspaceId,
    label: row.name,
    metadata: {
      resourceParent: parent,
      workspaceSupportsDelete: true,
      workspaceIsDefault: false,
    },
  });

  getWriter("workspaces")!.upsert({ ...row, is_default: true, provider_capabilities_json: { delete: false } });
  expect(toDashboardExtensionResource(resource, projectId)?.metadata).toMatchObject({
    workspaceSupportsDelete: false,
    workspaceIsDefault: true,
  });
});

test("bare resources leave the tree node icon intact and only table rows use the table fallback", () => {
  for (const type of ["session", "unknown-kind"]) {
    const resource = { type, id: "bare", extensionId: "pstdio" };
    expect(toDashboardExtensionResource(resource, projectId, [])?.icon).toBeUndefined();
    expect(toDashboardRowResource(resource, projectId, [])?.icon).toBe("table-properties");
  }
});
