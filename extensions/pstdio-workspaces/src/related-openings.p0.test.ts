import { expect, test } from "bun:test";
import { relatedOpenings } from "./related-openings";

test("Workspaces declares its latest scoped session as an optional Side preview", async () => {
  const queries: unknown[] = [];
  const ctx = {
    project: { id: "project" },
    resource: { type: "workspace", extensionId: "pstdio", projectId: "project", id: "workspace" },
    workspaces: { get: async () => ({ id: "workspace", isDefault: false }) },
    sessions: {
      query: async (input: unknown) => {
        queries.push(input);
        return { items: [{ id: "latest", title: "Latest session" }], nextCursor: null };
      },
    },
  } as unknown as Parameters<typeof relatedOpenings.run>[0];
  expect(await relatedOpenings.run(ctx, {})).toEqual([
    {
      resource: { type: "session", extensionId: "pstdio", projectId: "project", id: "latest", label: "Latest session" },
      autoOpen: true,
      region: "side",
      open: "preview",
    },
  ]);
  expect(queries).toEqual([{ workspaceId: "workspace", limit: 1, orderBy: "lastActivity" }]);
  expect(await relatedOpenings.run({ ...ctx, resource: undefined }, {})).toEqual([]);
});

test("project Files stays free of session previews while foreign folder history keeps its preview", async () => {
  const ctx = {
    project: { id: "project" },
    resource: { type: "workspace", extensionId: "pstdio", projectId: "project", id: "root" },
    workspaces: { get: async () => ({ id: "root", isDefault: true }) },
    sessions: { query: async () => ({ items: [{ id: "latest", title: "Latest session" }], nextCursor: null }) },
  } as unknown as Parameters<typeof relatedOpenings.run>[0];
  expect(await relatedOpenings.run(ctx, {})).toEqual([]);
  const foreign = { ...ctx, resource: { ...ctx.resource!, device: { id: "other", ownerId: "owner", name: "Other" } } };
  expect(await relatedOpenings.run(foreign, {})).toMatchObject([
    { resource: { type: "session", id: "latest" }, autoOpen: true, region: "side", open: "preview" },
  ]);
});

test("opens Related resources in Bottom when the workspace has attachments", async () => {
  const ctx = {
    project: { id: "project" },
    resource: { type: "workspace", extensionId: "pstdio", projectId: "project", id: "workspace" },
    workspaces: {
      get: async () => ({ id: "workspace", executionKind: "local", capabilities: { diff: true } }),
      attachments: { list: async () => [{ id: "preview" }] },
    },
    sessions: { query: async () => ({ items: [] }) },
  } as unknown as Parameters<typeof relatedOpenings.run>[0];

  expect(await relatedOpenings.run(ctx, {})).toMatchObject([
    {
      resource: {
        type: "workspace-related-resources",
        extensionId: "pstdio.workspaces",
        id: "workspace",
        projectId: "project",
      },
      autoOpen: true,
      region: "secondary",
      open: "preview",
    },
  ]);
});

test("only opens the Related resources tab in the default folder when it has attachments", async () => {
  const project = { id: "project" };
  const resource = { type: "workspace", extensionId: "pstdio", projectId: project.id, id: "root" };
  const get = async () => ({ id: resource.id, isDefault: true });
  const context = (present: boolean) =>
    ({
      project,
      resource,
      workspaces: { get, attachments: { list: async () => (present ? [{ id: "output" }] : []) } },
    }) as unknown as Parameters<typeof relatedOpenings.run>[0];

  expect(await relatedOpenings.run(context(false), {})).toEqual([]);
  expect(await relatedOpenings.run(context(true), {})).toMatchObject([
    { resource: { id: "root", type: "workspace-related-resources" }, region: "secondary", autoOpen: true },
  ]);
});

test("keeps the session preview available when attachment data cannot be read", async () => {
  const ctx = {
    project: { id: "project" },
    resource: { type: "workspace", extensionId: "pstdio", projectId: "project", id: "workspace" },
    logger: { warn: () => {} },
    workspaces: {
      get: async () => ({ id: "workspace" }),
      attachments: {
        async list() {
          throw new Error("Ledger is unavailable");
        },
      },
    },
    sessions: { query: async () => ({ items: [{ id: "latest", title: "Latest session" }] }) },
  } as unknown as Parameters<typeof relatedOpenings.run>[0];

  expect(await relatedOpenings.run(ctx, {})).toMatchObject([
    { resource: { type: "session", id: "latest" }, autoOpen: true, region: "side" },
  ]);
});
