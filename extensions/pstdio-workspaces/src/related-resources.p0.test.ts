import { expect, test } from "bun:test";
import type { ExtensionContextBase, NavigationTarget, ResourceRef } from "@pstdio/sdk/extensions";
import { viewDataEvents } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { files, folder, history, overview, workspace as workspacePage } from "./pages";
import { queryWorkspaceResources } from "./related-resources";

const related = extension.views.find((view) => view.id === "related-resources")?.body;
if (related?.kind !== "resourceList") throw new Error("Expected the related-resources view");

const workspace: ResourceRef = { type: "workspace", extensionId: "pstdio", projectId: "project", id: "workspace" };
const container: ResourceRef = {
  type: "isolated-preview-resource",
  extensionId: "pstdio.dev",
  projectId: "project",
  id: "container",
  label: "old-label",
  icon: "component",
};
const volume: ResourceRef = { ...container, id: "volume", label: "Named volume", icon: "archive" };

const noSessions = { project: { id: "project" }, sessions: { query: async () => ({ items: [], nextCursor: null }) } };

test("lists each session of the workspace once, linked or not", async () => {
  const session = (id: string) => ({ id, title: id, status: "completed", createdAt: "2026-12-01T10:00:00.000Z" });
  const linked = { type: "session", extensionId: "pstdio", projectId: "project", id: "linked", label: "linked" };
  const queries: unknown[] = [];
  const ctx = {
    project: { id: "project" },
    sessions: {
      query: async (query: unknown) => {
        queries.push(query);
        return { items: [session("linked"), session("started-here")], nextCursor: null };
      },
    },
    resources: {
      queryRelated: async () => ({ items: [linked], nextCursor: null }),
      resolveOpenings: async () => [],
      resolveMany: async () => [],
    },
  } as unknown as ExtensionContextBase;
  const rows = await queryWorkspaceResources(ctx, workspace);
  expect(queries).toMatchObject([{ workspaceId: "workspace" }]);
  expect(rows.map(({ resource }) => resource?.id)).toEqual(["linked", "started-here"]);
  expect(rows.map(({ attributes }) => attributes.resourceType)).toEqual(["session", "session"]);
  expect(rows[1].resource?.metadata).toEqual({ status: "completed" });
});

test("the old files page can register with Workspaces alone", () => {
  expect(files.main.view).toEqual(folder.main.view);
});

test("Related resources is reachable from the workspace views", () => {
  expect(related.refreshEvents).toContainEqual(viewDataEvents.sessionsChanged);
  for (const page of [folder, history, overview, workspacePage]) {
    const { body, content } = extension.views.find((view) => view.id === page.main.view.id)!;
    expect(content).toContainEqual({
      id: "workspace.resources",
      side: "right",
      kind: "panel",
      view: { kind: "view", id: "related-resources" },
    });
    if (body.kind === "tabs") expect(body.tabs.map(({ id }) => id)).not.toContain("related-resources");
  }
});

test("reads both link directions with pagination and keeps the owner-provided icons", async () => {
  const calls: unknown[] = [];
  const ctx = {
    ...noSessions,
    resources: {
      queryRelated: async (query: { cursor?: string }) => {
        calls.push(query);
        return query.cursor ? { items: [volume], nextCursor: null } : { items: [container], nextCursor: "next" };
      },
      resolveOpenings: async () => [],
      resolveMany: async (items: ResourceRef[]) =>
        items[0] === container
          ? [
              {
                resource: {
                  type: container.type,
                  id: container.id,
                  extensionId: container.extensionId,
                  projectId: container.projectId,
                  label: "Running container",
                },
              },
            ]
          : [],
    },
  } as unknown as ExtensionContextBase;
  expect(await queryWorkspaceResources(ctx, workspace)).toMatchObject([
    { title: "Running container", icon: "component", attributes: { owner: "pstdio.dev" } },
    { title: "Named volume", icon: "archive" },
  ]);
  expect(calls).toEqual([
    { resources: [workspace], direction: "both", limit: 100, cursor: undefined },
    { resources: [workspace], direction: "both", limit: 100, cursor: "next" },
  ]);
});

test("can open an owner-provided resource page without a configured host opener", async () => {
  const target: NavigationTarget = {
    kind: "page",
    page: { kind: "page", id: "preview", extensionId: "pstdio.dev" },
    resource: container,
  };
  const requests: NavigationTarget[] = [];
  const ctx = {
    resources: {
      resolveOpenings: async () => [{ resource: container }],
      resolveMany: async () => [{ resource: container, target }],
    },
    navigation: { open: (request: NavigationTarget) => requests.push(request) },
  } as unknown as ExtensionContextBase;
  await related.onRowActivate?.(ctx, {
    renderer: { rendererId: "related-resources", resource: workspace },
    row: { id: "container", title: "Container", resource: container, attributes: {} },
  });
  expect(requests).toEqual([{ ...target, region: "side", open: "preview" }]);
});

test("opens a configured page beside the workspace and preserves an explicit destination", async () => {
  const target = {
    kind: "page",
    page: { kind: "page", id: "preview", extensionId: "pstdio.dev" },
    resource: container,
  } as const;
  const requests: NavigationTarget[] = [];
  const input = {
    renderer: { rendererId: "related-resources", resource: workspace },
    row: { id: "container", title: "Container", resource: container, attributes: {} },
  };
  const pinned = { ...target, region: "main", open: "pin" } as const;
  const another = { ...target, resource: volume };
  for (const opening of [
    target,
    pinned,
    { kind: "compound", targets: [target, pinned] } as const,
    { kind: "compound", targets: [target, another] } as const,
  ]) {
    const ctx = {
      resources: { resolveOpenings: async () => [{ resource: container, target: opening }] },
      navigation: { open: (request: NavigationTarget) => requests.push(request) },
    } as unknown as ExtensionContextBase;
    await related.onRowActivate?.(ctx, input);
  }
  expect(requests).toEqual([
    { ...target, region: "side", open: "preview" },
    pinned,
    { kind: "compound", targets: [{ ...target, region: "side", open: "preview" }, pinned] },
    {
      kind: "compound",
      targets: [
        { ...target, region: "side", open: "pin" },
        { ...another, region: "side", open: "pin" },
      ],
    },
  ]);
});

test("workspace links show status and mark only the effective external destinations", async () => {
  const web = { ...volume, icon: "circle-x", iconLabel: "Failed", iconColor: "fg.error" };
  const local = { kind: "page", page: { kind: "page", id: "preview" } };
  const href = { kind: "href", href: "https://example.org/run/42" };
  const ctx = {
    ...noSessions,
    resources: {
      queryRelated: async () => ({ items: [volume, container] }),
      resolveOpenings: async () => [
        { resource: web, target: href },
        { resource: container, target: local },
      ],
      resolveMany: async () => [{ resource: web }, { resource: container, target: href }],
    },
  } as unknown as ExtensionContextBase;
  const [run, other] = await queryWorkspaceResources(ctx, workspace);
  expect(run).toMatchObject({
    title: "↗ Named volume · Failed",
    icon: "circle-x",
    resource: { iconColor: "fg.error" },
  });
  expect(other.title).toBe("old-label");
});

test("workspace links use a collapsible list group per distinct resource type", async () => {
  const items = [container, volume, { ...container, type: "build-result", id: "run" }];
  const ctx = {
    ...noSessions,
    resources: {
      queryRelated: async () => ({ items, nextCursor: null }),
      resolveOpenings: async () => [],
      resolveMany: async () => [],
    },
  } as unknown as ExtensionContextBase;
  const result = await related.query(ctx, {
    filter: { conjunction: "and", rules: [] },
    sorts: [],
    settings: { columnGrouping: "resourceType", displayProperties: ["owner"] },
    renderer: { rendererId: "links", resource: workspace },
  });
  expect(related.defaultSettings?.columnGrouping).toBe("resourceType");
  expect(result.rows.map((row) => row.attributes.resourceType)).toEqual(items.map((item) => item.type));
  expect(result.attributes).toContainEqual(
    expect.objectContaining({
      id: "resourceType",
      groupable: true,
      type: {
        kind: "enum",
        options: [
          { value: container.type, label: "Isolated preview resources" },
          { value: "build-result", label: "Build results" },
        ],
      },
    }),
  );
});
