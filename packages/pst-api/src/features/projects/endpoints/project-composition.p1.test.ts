import { expect } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { type EndpointApp, testEndpoint } from "../../../test-utils/test-with-app";

const project = async (fixture: EndpointApp) => {
  const response = await fixture.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Composition" })),
  });
  expect(response.status).toBe(201);
  return response.json();
};
const save = (fixture: EndpointApp, id: string, value: unknown) =>
  fixture.app.request(`/v1/projects/${id}/composition`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(value),
  });

testEndpoint(
  "project composition stores explicit ordinary references in the existing synced project info",
  async (fixture) => {
    const p = await project(fixture);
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
    expect((await save(fixture, p.id, configured)).status).toBe(200);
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
    const other = await project(fixture);
    const defaults = await (await fixture.app.request(`/v1/projects/${other.id}/composition`)).json();
    expect(defaults).not.toEqual(configured);
    expect(defaults.resourceOpeners).toContainEqual({
      resourceKind: { kind: "resource-kind", extensionId: "pstdio.planner", id: "ticket" },
      opener: { kind: "command", extensionId: "pstdio.planner", id: "resolve-ticket-opening" },
      relatedOpenings: { kind: "command", extensionId: "pstdio.planner", id: "ticket-related-openings" },
    });
  },
);

testEndpoint("an explicit empty configuration persists instead of restoring distribution defaults", async (fixture) => {
  const p = await project(fixture);
  expect((await save(fixture, p.id, { defaultPage: null, resourceOpeners: [] })).status).toBe(200);
  expect(await (await fixture.app.request(`/v1/projects/${p.id}/composition`)).json()).toEqual({
    defaultPage: null,
    resourceOpeners: [],
  });
});

testEndpoint(
  "composition requires fully qualified references and one configured opener per resource kind",
  async (fixture) => {
    const p = await project(fixture);
    expect((await save(fixture, p.id, { defaultPage: { kind: "page", id: "desk" } })).status).toBe(400);
    const binding = {
      resourceKind: { kind: "resource-kind", extensionId: "example.data", id: "entry" },
      opener: { kind: "page", extensionId: "example.reader", id: "read" },
    };
    expect((await save(fixture, p.id, { resourceOpeners: [binding, binding] })).status).toBe(400);
    expect((await save(fixture, "missing", {})).status).toBe(404);
  },
);

for (const value of ["{broken", JSON.stringify({ defaultPage: { kind: "page", id: "unqualified" } })]) {
  testEndpoint(`invalid synced composition preserves metadata and stored data: ${value}`, async (fixture) => {
    const p = await project(fixture);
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
