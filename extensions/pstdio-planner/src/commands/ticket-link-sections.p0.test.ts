import { expect, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";
import { loadTicketLinkedResources } from "../data/ticket-linked-resources";
import type { Ticket } from "../data/types";
import { makeCommandContext } from "./command-context.fixture";
import { sessionRecord } from "./session-record.fixture";
import {
  mergeTicketLinkSections,
  ticketLinkGroup,
  ticketLinkTypeNodes,
  ticketRelationshipSections,
} from "./ticket-link-sections";

const ticket = (id: string, extra: Partial<Ticket> = {}): Ticket => ({
  id,
  shorthand: `PS-${id}`,
  title: id,
  content: "",
  statusId: null,
  archived: false,
  sortOrder: 0,
  createdAt: "2026-11-11",
  updatedAt: "2026-11-11",
  ...extra,
});
test("parent and dependencies navigate to tickets and dependencies link back", () => {
  const parent = ticket("parent");
  const dependency = ticket("dependency");
  const child = ticket("child", { parentId: parent.id, dependsOn: [dependency.shorthand] });
  const tickets = [parent, dependency, child];
  const sections = ticketRelationshipSections(child, tickets);
  expect(sections.map((section) => section.id)).toEqual(["parent", "depends-on"]);
  expect(sections[0].nodes[0].target).toMatchObject({ resource: { id: parent.id } });
  expect(sections[1].nodes[0].target).toMatchObject({ resource: { id: dependency.id } });
  expect(ticketRelationshipSections(dependency, tickets)[0].nodes[0].resource?.id).toBe(child.id);
  expect(ticketRelationshipSections(parent, tickets)).toEqual([]);
});
test("ticket resource navigation merges bidirectional session links without empty groups or duplicates", async () => {
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: { extensionId: "pstdio.planner" },
  });
  const ticket = { type: "ticket", id: "ticket", extensionId: ctx.extensionId, projectId: ctx.projectId };
  const session = { type: "session", id: "session", extensionId: "pstdio", projectId: ctx.projectId, label: "Review" };
  ctx.resources.resolveOpenings = async (refs) =>
    refs.map((resource) => ({
      resource,
      target: {
        kind: "page",
        page: { kind: "page", extensionId: "pstdio.session-browser", id: "conversation" },
        resource,
      },
    }));
  await ctx.resources.addAnchors(ticket, [session]);
  await ctx.resources.addAnchors(session, [ticket]);
  const links = (await loadTicketLinkedResources(ctx.resources, [ticket])).get(ticket.id)!;
  const sections = mergeTicketLinkSections(
    [
      { id: "sessions", resourceType: "session", nodes: [] },
      { id: "parent", nodes: [] },
    ],
    links,
  );
  expect(sections.map((section) => section.id)).toEqual(["sessions"]);
  expect(sections[0].nodes[0].target).toMatchObject({ resource: session, region: "side", open: "preview" });
  expect(mergeTicketLinkSections(sections, links)[0].nodes).toHaveLength(1);
});

test("ticket navigation queries canonical project-scoped links", async () => {
  const extensionId = "pstdio.planner";
  const { createTicketCommand } = await import("./create-ticket");
  const { listTicketFilesTree } = await import("./ticket-files");
  const { makeCommandContext: plannerContext } = await import("./command-context.fixture");
  const ctx = plannerContext({
    storage: plannerStorage(),
    params: { title: "Ticket" },
    overrides: { extensionId },
  });
  const ticket = await createTicketCommand.run(ctx, { title: "Ticket" });
  const resource = { type: "ticket", id: ticket.id, extensionId: ctx.extensionId, projectId: ctx.projectId };
  const session = {
    type: "session",
    id: "session",
    label: "Linked session",
    extensionId: "pstdio",
    projectId: ctx.projectId,
  };
  await ctx.resources.addAnchors(resource, [session]);
  ctx.resources.resolveOpenings = async (refs) =>
    refs.map((resource) => ({
      resource,
      target: {
        kind: "page",
        page: { kind: "page", id: "conversation", extensionId: "pstdio.session-browser" },
        resource,
      },
    }));
  ctx.sessions.query = async (input) => {
    expect(input?.anchor).toMatchObject(resource);
    expect(input?.includeWorkspaceAnchors).toBe(true);
    return {
      items: [sessionRecord({ id: "session", title: "Linked session", status: "completed" })],
      nextCursor: null,
    };
  };
  const sections = await listTicketFilesTree(ctx, { renderer: { rendererId: "ticket-files", resource } });
  expect(sections.find((section) => section.id === "sessions")?.nodes[0].resource?.id).toBe("session");
});

test("resource links with matching ids retain distinct extension owners", () => {
  const links = ["a.notes", "b.notes"].map((extensionId) => ({
    id: extensionId,
    label: extensionId,
    resource: { type: "note", id: "same", extensionId, projectId: "project" },
  }));
  const sections = mergeTicketLinkSections([], links);
  expect(sections.flatMap((section) => section.nodes)).toHaveLength(2);
  expect(sections.map((section) => section.id)).toEqual(["resource-type:note"]);
  expect(sections[0].nodes.map((node) => node.resource?.extensionId)).toEqual(["a.notes", "b.notes"]);
});

test("linked resources are grouped by their type without a catch-all section", () => {
  const links = [
    { type: "pull-request", extensionId: "pstdio.github" },
    { type: "note", extensionId: "pstdio.notes" },
    { type: "design-file", extensionId: "example.design" },
  ].map((resource) => ({ id: resource.type, label: resource.type, resource: { ...resource, id: resource.type } }));
  const sections = mergeTicketLinkSections([], links);
  expect(sections).toHaveLength(3);
  for (const group of ticketLinkTypeNodes(sections)) expect(group.collapsible).toBe(true);
  expect(sections.map(({ label }) => typeof label === "object" && label !== null && "$l10n" in label)).toEqual([
    true,
    true,
    true,
  ]);
  expect(mergeTicketLinkSections(sections, links).flatMap((section) => section.nodes)).toHaveLength(3);
});

test("canonical ticket links retain their hierarchy and deduplicate domain relationships", () => {
  const owner = "pstdio.planner";
  const parent = ticket("parent");
  const dependency = ticket("dependency");
  const child = ticket("child", { parentId: parent.id, dependsOn: [dependency.id] });
  const sections = ticketRelationshipSections(child, [parent, dependency, child], owner);
  for (const section of sections)
    for (const node of section.nodes) {
      expect(node.resource?.metadata).toMatchObject({ resourceParent: { viewId: "pstdio.planner.view.tickets" } });
      expect(node.target).toMatchObject({ page: { extensionId: owner } });
    }
  const links = [
    { id: "parent", label: "Parent", resource: { type: "ticket", id: parent.id, extensionId: owner } },
    { id: "dependency", label: "Dependency", resource: { type: "ticket", id: dependency.id, extensionId: owner } },
    {
      id: "foreign",
      label: "Foreign parent",
      resource: { type: "ticket", id: parent.id, extensionId: "alice.planner" },
    },
  ];
  const merged = mergeTicketLinkSections(sections, links, "proj-1", owner);
  expect(
    merged
      .flatMap((section) => section.nodes)
      .filter((node) => node.resource?.extensionId === "alice.planner")
      .map((node) => node.resource?.extensionId),
  ).toEqual(["alice.planner"]);
});

test("unknown resource kind IDs keep readable headings even when they match object properties", () => {
  expect(ticketLinkGroup({ type: "ci-run", id: "42" }).label).toMatchObject({ default: "CI runs" });
  expect(ticketLinkGroup({ type: "status", id: "42" }).label).toMatchObject({ default: "Status" });
  for (const type of ["constructor", "toString"]) {
    const group = ticketLinkGroup({ type, id: "resource", extensionId: "example.resources" });
    expect(group.label).toMatchObject({ default: expect.any(String) });
  }
});

test("a link type cannot collide with an unrelated ticket section id", () => {
  const groups = mergeTicketLinkSections(
    [{ id: "files", nodes: [{ id: "file", label: "Attachment" }] }],
    [{ id: "one", label: "Shared file", resource: { type: "file", id: "one", extensionId: "tools" } }],
  );
  expect(groups.map((group) => group.id)).toEqual(["files", "resource-type:file"]);
});

test("the ticket panel keeps empty sections that people can add to", () => {
  const actions = [
    { id: "create", label: "New file", command: { kind: "command" as const, id: "create-ticket-file" } },
  ];
  const sections = [
    { id: "files", label: "Files", nodes: [], actions },
    { id: "sessions", label: "Sessions", nodes: [] },
  ];
  expect(mergeTicketLinkSections(sections, []).map(({ id }) => id)).toEqual(["files"]);
});
