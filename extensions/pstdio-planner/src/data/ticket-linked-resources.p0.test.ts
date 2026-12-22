import { expect, test } from "bun:test";
import { type CollectionBadgeItem, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "../commands/command-context.fixture";
import { mergeTicketLinkSections } from "../commands/ticket-link-sections";
import { plannerStorage } from "./planner-storage.fixture";
import { loadTicketLinkedResources, readTicketLinkedResourcePage } from "./ticket-linked-resources";

const ticket = (id: string): ResourceRef => ({
  type: "ticket",
  id,
  extensionId: "pstdio.planner",
  projectId: "proj-1",
});
const workspace: ResourceRef = {
  type: "workspace",
  id: "same",
  extensionId: "pstdio",
  projectId: "proj-1",
  label: "Saved workspace",
};
const artifact: ResourceRef = {
  type: "artifact",
  id: "same",
  extensionId: "example.artifacts",
  projectId: "proj-1",
  label: "Saved artifact",
};

test("unlinked ticket pages establish empty badges with bounded batch queries", async () => {
  const ctx = makeCommandContext({ storage: plannerStorage(), params: {} });
  const queryRelated = ctx.resources.queryRelated.bind(ctx.resources);
  const reads: { size: number; limit?: number }[] = [];
  ctx.resources.queryRelated = (query) => {
    reads.push({ size: query.resources.length, limit: query.limit });
    return queryRelated(query);
  };
  const lookup = await loadTicketLinkedResources(
    ctx.resources,
    Array.from({ length: 205 }, (_, index) => ticket(String(index))),
  );
  expect(lookup.size).toBe(205);
  expect([...lookup.values()].every((badges) => badges.length === 0)).toBe(true);
  expect(reads).toEqual([
    { size: 100, limit: 1 },
    { size: 100, limit: 1 },
    { size: 5, limit: 1 },
  ]);
});

test("one resource list deduplicates incoming and outgoing links while keeping owner identities distinct", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner", resources: { resolveOpenings: async () => [] } },
  });
  await ctx.resources.addAnchors(ticket("one"), [workspace, artifact]);
  await ctx.resources.addAnchors(workspace, [ticket("one"), ticket("two")]);
  let label = "Current artifact";
  const batches: ResourceRef[][] = [];
  ctx.resources.resolveOpenings = async (refs) => {
    batches.push(refs);
    return refs.map((resource) => ({
      resource: {
        ...resource,
        label: resource.type === "artifact" ? label : "Current workspace",
        icon: resource.type === "artifact" ? "file-code" : "folder",
      },
      target: { kind: "page", page: { kind: "page", id: "resource", extensionId: resource.extensionId }, resource },
    }));
  };
  const read = () => loadTicketLinkedResources(ctx.resources, [ticket("one"), ticket("two")]);
  const first = await read();
  expect(
    first
      .get("one")
      ?.map((item) => item.id)
      .sort(),
  ).toEqual([resourceKey(workspace), resourceKey(artifact)].sort());
  expect(first.get("two")).toHaveLength(1);
  expect(batches).toHaveLength(1);
  expect(batches[0]).toHaveLength(2);
  expect(first.get("one")).toContainEqual(
    expect.objectContaining({
      label: "Current artifact",
      icon: "file-code",
      action: expect.objectContaining({ kind: "page" }),
    }),
  );
  label = "Renamed artifact";
  expect((await read()).get("one")?.find((item) => item.id === resourceKey(artifact))?.label).toBe(label);
  await ctx.resources.removeAnchors(ticket("one"), [artifact]);
  expect((await read()).get("one")).toHaveLength(1);
});

test("unavailable resources retain saved labels without an activation fallback; empty tickets have no badges", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner", resources: { resolveOpenings: async () => [] } },
  });
  await ctx.resources.addAnchors(ticket("one"), [artifact]);
  const lookup = await loadTicketLinkedResources(ctx.resources, [ticket("one"), ticket("empty")]);
  const item: CollectionBadgeItem = lookup.get("one")![0]!;
  expect(item).toMatchObject({
    label: "Saved artifact",
    icon: "circle-alert",
    tooltip: expect.stringContaining("Unavailable"),
  });
  expect(item.action).toBeUndefined();
  expect(item.resource).toBeUndefined();
  expect(lookup.get("empty")).toEqual([]);
});

test("resources without a saved or resolved label are hidden instead of showing their id", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner", resources: { resolveOpenings: async () => [] } },
  });
  const unlabeled: ResourceRef = {
    type: "artifact",
    id: "8d4a6a4e-3f0e-4f5a-9d55-2f8f4b1f0a11",
    extensionId: "example.artifacts",
    projectId: "proj-1",
  };
  await ctx.resources.addAnchors(ticket("one"), [unlabeled]);
  const lookup = await loadTicketLinkedResources(ctx.resources, [ticket("one")]);
  expect(lookup.get("one")).toEqual([]);
});

test("overflowing relationships use a bounded preview with a continuation in Side", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner", resources: { resolveOpenings: async () => [] } },
  });
  const refs = Array.from({ length: 105 }, (_, index) => ({ ...artifact, id: String(index) }));
  await ctx.resources.addAnchors(ticket("one"), refs);
  const sizes: number[] = [];
  ctx.resources.resolveOpenings = async (refs) => {
    sizes.push(refs.length);
    return [];
  };
  const lookup = await loadTicketLinkedResources(ctx.resources, [ticket("one")]);
  expect(lookup.get("one")).toHaveLength(9);
  expect(lookup.get("one")!.at(-1)?.action).toMatchObject({
    kind: "page",
    resource: ticket("one"),
    region: "side",
    open: "preview",
  });
  expect(sizes).toEqual([8]);
});

test("unavailable labeled notes remain visible but disabled in the sidepanel", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner", resources: { resolveOpenings: async () => [] } },
  });
  const note = { ...artifact, type: "note", extensionId: "pstdio.notes", label: "Saved note" };
  await ctx.resources.addAnchors(ticket("one"), [note]);
  const page = await readTicketLinkedResourcePage(ctx.resources, ticket("one"));
  const sections = mergeTicketLinkSections([], page.items);
  expect(sections.flatMap((section) => section.nodes)).toMatchObject([
    { label: "Saved note", resource: note, disabled: true, tooltip: expect.stringContaining("Unavailable") },
  ]);
  expect(sections[0]?.nodes[0]?.target).toBeUndefined();
});
