import { describe, expect, spyOn, test } from "bun:test";
import { resourceKey } from "@pstdio/sdk/extensions";
import { putStatus, putTag } from "../data/collections";
import { plannerStorage } from "../data/planner-storage.fixture";
import { seedDefaultStatuses, seedDefaultTags } from "../data/seed";
import { countStorageWrites } from "../data/storage-writes.fixture";
import { putTicket } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";
import { seedPlan } from "../milestones/plan.fixture";
import { commandParamsFor, makeCommandContext } from "./command-context.fixture";
import { queryTicketRenderer, queryTickets, queryTicketsCommand } from "./query-tickets";

const makeTicket = (overrides: Partial<Ticket>): Ticket => ({
  id: "ticket-1",
  shorthand: "T-1",
  title: "Ticket",
  content: "",
  statusId: null,
  archived: false,
  sortOrder: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

test("pages and counts ordinary direct children under the current board filters", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const high = { "default-priority": "default-priority-high" };
  const low = { "default-priority": "default-priority-low" };
  const type = (await seedDefaultTags(storage)).find(({ id }) => id === "default-type")!;
  const binding = { tagId: type.id, optionId: "default-type-feature" };
  const laneTag = { ...high, [binding.tagId]: binding.optionId };
  const save = (id: string, overrides: Partial<Ticket> = {}) =>
    putTicket(
      storage,
      makeTicket({
        id,
        shorthand: `T-${id}`,
        title: "Match",
        statusId: "ready",
        position: id,
        tags: high,
        ...overrides,
      }),
    );
  await save("a", { tags: laneTag });
  await save("b", { tags: laneTag });
  await save("c", { parentId: "a", tags: { ...high, [binding.tagId]: ["default-type-bug", binding.optionId] } });
  await save("d", { parentId: "a" });
  await save("e", { parentId: "a", statusId: "blocked" });
  await save("f", { parentId: "a", tags: low });
  await save("g", { parentId: "c" });
  await save("h", { dependsOn: ["a"] });
  await save("i", { parentId: "a", tags: laneTag });
  await save("j", { parentId: "a", title: "Hidden by search" });
  await save("k", { tags: low });
  const read = (selectedParentId?: string, offset = 0, priority = "high") =>
    queryTicketRenderer(ctx, {
      page: { fields: ["title"], search: "Match", limit: 2, offset },
      filter: {
        conjunction: "and",
        rules: [
          { attributeId: "type", condition: "has-none-of", value: [binding.optionId] },
          ...(selectedParentId ? [{ attributeId: "parentId", condition: "is" as const, value: selectedParentId }] : []),
          { attributeId: "priority", condition: "is-any-of", value: [`default-priority-${priority}`] },
        ],
      },
    });
  const ids = (result: Awaited<ReturnType<typeof read>>) => result.rows.map((row) => row.resource.id);
  const first = await read("a");
  expect(ids(first)).toEqual(["c", "d"]);
  expect(first.page).toMatchObject({ total: 4, filteredTotal: 3 });
  expect(first.page?.groups.map(({ value, count }) => [value, count]).sort()).toEqual([
    ["blocked", 1],
    ["ready", 2],
  ]);
  expect(ids(await read("a", 2))).toEqual(["e"]);
  const empty = await read("b");
  expect(ids(empty)).toEqual([]);
  expect(empty.page).toMatchObject({ total: 0, filteredTotal: 0, groups: [] });
  expect((await read()).page?.filteredTotal).toBe(5);
  expect(ids(await read("a", 0, "low"))).toEqual(["f"]);
  expect(ids(await read(undefined, 0, "low"))).toEqual(["f", "k"]);
  await save("e", { parentId: "b", statusId: "blocked" });
  expect((await read("a")).page?.filteredTotal).toBe(2);
  expect(ids(await read("b"))).toEqual(["e"]);
  expect(ids(await queryTicketRenderer(ctx, {}))).toContain("i");
});

describe("queryTicketsCommand", () => {
  test("reading the board writes nothing once Planner storage is up to date", async () => {
    const { storage, counter } = countStorageWrites(plannerStorage());
    await putTicket(storage, makeTicket({ title: "Active" }));
    const ctx = makeCommandContext({ storage, params: { filter: { conjunction: "and", rules: [] } } });
    await queryTicketsCommand.run(ctx, commandParamsFor(ctx));
    counter.writes = 0;

    const result = await queryTicketsCommand.run(ctx, commandParamsFor(ctx));

    expect(result.rows.map((row) => row.title)).toEqual(["Active"]);
    expect(counter.writes).toBe(0);
  });

  test("the board opens an existing ticket in Side while the command keeps its canonical page target", async () => {
    const storage = plannerStorage();
    await putTicket(storage, makeTicket({}));
    const ctx = makeCommandContext({ storage, params: {} });

    const board = await queryTicketRenderer(ctx, {});
    const canonical = await queryTickets(ctx, {});

    expect(board.rows[0]?.target).toEqual({ ...canonical.rows[0]?.target, region: "side", open: "preview" });
    expect(canonical.rows[0]?.target).not.toHaveProperty("region");
  });

  test("reads current filter options without fetching tickets or linked resources", async () => {
    const storage = plannerStorage();
    await putTicket(storage, makeTicket({}));
    const ctx = makeCommandContext({ storage, params: {} });
    const initial = await queryTickets(ctx, {});
    await seedPlan(storage, {
      deadlines: [
        { id: "later", date: "2026-12-01" },
        { id: "earlier", date: "2026-11-20" },
      ],
      order: [],
    });
    const [firstStatus] = await seedDefaultStatuses(storage);
    await putStatus(storage, { ...firstStatus, name: "Renamed status" });
    await putTag(storage, { id: "custom", name: "Priority", type: "single_select", sortOrder: 7, options: [] });
    const full = await queryTickets(ctx, {});
    expect(full.rows).toHaveLength(1);
    expect(full.attributes).not.toEqual(initial.attributes);
    const query = spyOn(storage.records, "query");
    const reads = spyOn(storage.records, "getMany");
    const identities = spyOn(ctx.resources, "identityMany");
    const fields = await queryTicketRenderer(ctx, { fieldsOnly: true });
    expect(fields.attributes).toEqual(full.attributes);
    expect(fields.rows).toEqual([]);
    expect(fields.page).toMatchObject({ total: 0, filteredTotal: 0, cursor: null });
    expect(fields.page?.revision).toBeString();
    expect(
      query.mock.calls.filter(([request]) => request.kind === "ticket" || request.kind === "tickets"),
    ).toHaveLength(0);
    expect(reads).not.toHaveBeenCalled();
    expect(identities).not.toHaveBeenCalled();
  });

  test("passes archived filter values to the tickets query", async () => {
    const storage = plannerStorage();
    await seedDefaultStatuses(storage);
    await putTicket(storage, makeTicket({ archived: false, title: "Active" }));
    await putTicket(storage, makeTicket({ id: "ticket-2", shorthand: "T-2", archived: true, title: "Archived" }));

    const ctx = makeCommandContext({
      storage,
      params: {
        filter: {
          conjunction: "and",
          rules: [{ attributeId: "archived", condition: "is-any-of", value: ["archived"] }],
        },
      },
    });

    const result = await queryTicketsCommand.run(ctx, commandParamsFor(ctx));

    expect(result.rows.map((row) => row.title)).toEqual(["Archived"]);
  });

  test("keeps a saved GitHub review link visible before the provider imports it", async () => {
    const { storage, counter } = countStorageWrites(plannerStorage());
    const url = "https://github.com/acme/tools/pull/12";
    await putTicket(
      storage,
      makeTicket({
        reviewLinks: [
          {
            id: "legacy-12",
            url: "http://github.com/Acme/Tools/pull/0012/files?review=1",
            provider: "github",
            kind: "pull_request",
            externalId: "12",
            title: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    const ctx = makeCommandContext({ storage, params: {} });
    await queryTicketsCommand.run(ctx, commandParamsFor(ctx));
    counter.writes = 0;

    const result = await queryTicketsCommand.run(ctx, commandParamsFor(ctx));

    expect(result.rows[0]?.attributes.linkedResourceItems).toMatchObject([
      { label: "#12", action: { kind: "href", href: url } },
    ]);
    expect(counter.writes).toBe(0);

    const ticket = result.rows[0]!.resource;
    const pullRequest = {
      type: "pull-request",
      id: url,
      extensionId: "pstdio.github",
      projectId: ctx.projectId,
      label: "acme/tools #12",
    };
    await ctx.resources.addAnchors(ticket, [pullRequest]);
    const linked = await queryTicketsCommand.run(ctx, commandParamsFor(ctx));
    expect(linked.rows[0]?.attributes.linkedResourceItems).toMatchObject([
      { id: resourceKey(pullRequest), label: "acme/tools #12" },
    ]);
  });

  test.each([
    "pstdio.pstdio-planner",
    "pstdio.planner",
  ])("projects incoming workspaces and outgoing artifacts for host owner %s", async (extensionId) => {
    const storage = plannerStorage();
    await putTicket(storage, makeTicket({}));
    const ctx = makeCommandContext({ storage, params: {}, overrides: { extensionId } });
    const ticket = { type: "ticket", id: "ticket-1", extensionId, projectId: ctx.projectId };
    const workspace = {
      type: "workspace",
      id: "workspace",
      extensionId: "pstdio",
      projectId: ctx.projectId,
      label: "Working copy",
    };
    const artifact = {
      type: "artifact",
      id: "artifact",
      extensionId: "example.artifacts",
      projectId: ctx.projectId,
      label: "Prototype",
    };
    await ctx.resources.addAnchors(workspace, [ticket]);
    await ctx.resources.addAnchors(ticket, [artifact]);
    ctx.resources.resolveMany = async (refs) =>
      refs.map((resource) => ({
        resource: { ...resource, icon: "folder" },
        target: { kind: "page", page: { kind: "page", id: "resource", extensionId: resource.extensionId }, resource },
      }));
    const result = await queryTicketsCommand.run(ctx, commandParamsFor(ctx));
    expect(result.rows[0]?.attributes.linkedResourceItems).toHaveLength(2);
    expect((result.rows[0]?.attributes.linkedResourceItems as { id: string }[]).map((item) => item.id).sort()).toEqual(
      [resourceKey(workspace), resourceKey(artifact)].sort(),
    );
    expect(result.attributes?.find((field) => field.id === "workspace")?.display).toEqual({
      kind: "badge-list",
      itemsAttributeId: "linkedResourceItems",
    });
  });
});
