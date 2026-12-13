import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";

let fixture: Awaited<ReturnType<typeof createTestApp>>;
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "project-composition-"));
  fixture = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
});
afterAll(async () => {
  await fixture?.close();
  if (root) await rm(root, { recursive: true, force: true });
});
const project = async () => {
  const response = await fixture.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Composition" })),
  });
  expect(response.status).toBe(201);
  return response.json();
};
const save = (id: string, value: unknown) =>
  fixture.app.request(`/v1/projects/${id}/composition`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });

test("project composition stores explicit ordinary references in the existing synced project info", async () => {
  const p = await project();
  const configured = {
    defaultPage: { kind: "page", extensionId: "example.space", id: "desk" },
    resourceOpeners: [
      {
        resourceKind: { kind: "resource-kind", extensionId: "pstdio", id: "workspace" },
        opener: { kind: "command", extensionId: "example.space", id: "inspect" },
      },
    ],
  };
  const sequence = fixture.deps.eventBus.seq;
  expect((await save(p.id, configured)).status).toBe(200);
  expect(fixture.deps.eventBus.getSince(sequence)).toContainEqual(
    expect.objectContaining({
      table: "extension_events",
      data: expect.objectContaining({ projectId: p.id, eventId: "pstdio.event.project-composition-changed" }),
    }),
  );
  const read = await fixture.app.request(`/v1/projects/${p.id}/composition`);
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual(configured);
  expect(JSON.parse((await fixture.deps.projectInfoService.read(p.id)).composition!)).toEqual(configured);
  await fixture.deps.projectInfoService.write(p.id, { name: "Renamed" });
  expect(await (await fixture.app.request(`/v1/projects/${p.id}/composition`)).json()).toEqual(configured);
  const other = await project();
  const defaults = await (await fixture.app.request(`/v1/projects/${other.id}/composition`)).json();
  expect(defaults).not.toEqual(configured);
  expect(defaults.resourceOpeners).toContainEqual({
    resourceKind: { kind: "resource-kind", extensionId: "pstdio.planner", id: "ticket" },
    opener: { kind: "command", extensionId: "pstdio.planner", id: "resolve-ticket-opening" },
    relatedOpenings: { kind: "command", extensionId: "pstdio.planner", id: "ticket-related-openings" },
  });
  expect(defaults.resourceOpeners).toContainEqual({
    resourceKind: { kind: "resource-kind", extensionId: "pstdio.workspaces", id: "workspace-related-resources" },
    opener: { kind: "page", extensionId: "pstdio.workspaces", id: "attachments" },
  });
});

test("an explicit empty configuration persists instead of restoring distribution defaults", async () => {
  const p = await project();
  expect((await save(p.id, { defaultPage: null, resourceOpeners: [] })).status).toBe(200);
  expect(await (await fixture.app.request(`/v1/projects/${p.id}/composition`)).json()).toEqual({
    defaultPage: null,
    resourceOpeners: [],
  });
});

test("saved Workspaces automatic openings gain their related resources target", async () => {
  const p = await project();
  const workspaceBinding = {
    resourceKind: { kind: "resource-kind", extensionId: "pstdio", id: "workspace" },
    opener: { kind: "command", extensionId: "pstdio.workspaces", id: "resolve-opening" },
    relatedOpenings: { kind: "command", extensionId: "pstdio.workspaces", id: "related-openings" },
  };
  const defaultRelatedBinding = {
    resourceKind: { kind: "resource-kind", extensionId: "pstdio.workspaces", id: "workspace-related-resources" },
    opener: { kind: "page", extensionId: "pstdio.workspaces", id: "attachments" },
  };
  const composition = { defaultPage: null, resourceOpeners: [workspaceBinding] };
  const url = `/v1/projects/${p.id}/composition`;
  expect((await save(p.id, composition)).status).toBe(200);
  expect(await (await fixture.app.request(url)).json()).toEqual({
    ...composition,
    resourceOpeners: [workspaceBinding, defaultRelatedBinding],
  });
  expect(JSON.parse((await fixture.deps.projectInfoService.read(p.id)).composition!)).toEqual(composition);

  const custom = {
    ...defaultRelatedBinding,
    opener: { kind: "page", extensionId: "example.tool", id: "custom" },
  };
  const customComposition = { ...composition, resourceOpeners: [workspaceBinding, custom] };
  expect((await save(p.id, customComposition)).status).toBe(200);
  expect(await (await fixture.app.request(url)).json()).toEqual(customComposition);
});

test("composition requires fully qualified references and one configured opener per resource kind", async () => {
  const p = await project();
  expect((await save(p.id, { defaultPage: { kind: "page", id: "desk" } })).status).toBe(400);
  const binding = {
    resourceKind: { kind: "resource-kind", extensionId: "example.data", id: "entry" },
    opener: { kind: "page", extensionId: "example.reader", id: "read" },
  };
  expect((await save(p.id, { resourceOpeners: [binding, binding] })).status).toBe(400);
  expect((await save("missing", {})).status).toBe(404);
});

for (const value of ["{broken", JSON.stringify({ defaultPage: { kind: "page", id: "unqualified" } })]) {
  test(`invalid synced composition preserves metadata and stored data: ${value}`, async () => {
    const p = await project();
    await fixture.deps.projectInfoService.write(p.id, { composition: value });
    const metadata = await fixture.app.request(`/v1/projects/${p.id}/extensions/ui`);
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({ composition: { defaultPage: null, resourceOpeners: [] } });
    const composition = await fixture.app.request(`/v1/projects/${p.id}/composition`);
    expect(composition.status).toBe(200);
    expect(await composition.json()).toEqual({ defaultPage: null, resourceOpeners: [] });
    expect((await fixture.deps.projectInfoService.read(p.id)).composition).toBe(value);
  });
}
