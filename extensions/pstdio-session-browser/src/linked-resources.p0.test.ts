import { expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { listSessionLinks } from "./linked-resources";
import { sessionStorage } from "./session-storage.test-fixture";

const outgoing = (source: ResourceRef, ...targets: ResourceRef[]) => targets.map((target) => ({ source, target }));

test("sessions show incoming and outgoing ticket links once and hide empty groups", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  const session = { type: "session", extensionId: "pstdio", id: "session", projectId: ctx.projectId };
  const ticket = {
    type: "ticket",
    extensionId: "pstdio.pstdio-planner",
    id: "ticket",
    projectId: ctx.projectId,
    label: "Implement navigation",
  };
  ctx.resources.resolveMany = async (refs) =>
    refs.map((resource) => ({
      resource,
      target: { kind: "page", page: { kind: "page", extensionId: resource.extensionId, id: "detail" }, resource },
    }));
  const read = () => listSessionLinks(ctx, { renderer: { rendererId: "links", resource: session } });
  expect(await read()).toEqual([]);
  const items = outgoing(ticket, session);
  ctx.resources.queryAnchors = async (input) => {
    expect(input.resource).toMatchObject(session);
    expect(input.direction).toBe("both");
    return { items, nextCursor: null };
  };
  expect((await read()).map((section) => section.id)).toEqual(["resource-type:ticket"]);
  expect((await read())[0].nodes[0].target).toMatchObject({ resource: ticket });
  const expected = {
    kind: "page" as const,
    page: { kind: "page" as const, extensionId: ticket.extensionId, id: "detail" },
    resource: ticket,
    region: "side" as const,
    open: "preview" as const,
  };
  expect((await read())[0].nodes[0].target).toEqual(expected);
  items.push(...outgoing(session, ticket));
  expect((await read())[0].nodes).toHaveLength(1);
  items.shift();
  expect((await read())[0].nodes).toHaveLength(1);
  items.pop();
  expect(await read()).toEqual([]);
});

test("session links group by type across directions and providers, including unfamiliar kinds", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  const ref = (type: string, id: string, extensionId = "pstdio.github") => ({
    type,
    id,
    extensionId,
    projectId: ctx.projectId,
    label: id,
  });
  const session = ref("session", "work", "pstdio");
  const ticket = ref("ticket", "fix", "pstdio.planner");
  const run = ref("ci-run", "test");
  const pr = ref("pull-request", "change");
  const build = ref("release-build", "mac", "tools");
  ctx.resources.queryAnchors = async ({ cursor }) =>
    cursor
      ? {
          items: outgoing(
            session,
            run,
            pr,
            ref("ci-run", "lint"),
            ticket,
            build,
            ref("release-build", "linux", "other"),
            ref("design-file", "spec", "tools"),
          ),
          nextCursor: null,
        }
      : { items: [...outgoing(ticket, session), ...outgoing(run, session)], nextCursor: "outgoing" };
  ctx.resources.resolveMany = async (refs) => refs.map((resource) => ({ resource }));
  const sections = await listSessionLinks(ctx, { renderer: { rendererId: "links", resource: session } });
  expect(sections.map((s) => s.nodes.map((node) => node.resource?.id).sort()).sort()).toEqual([
    ["change"],
    ["fix"],
    ["lint", "test"],
    ["linux", "mac"],
    ["spec"],
  ]);
  for (const section of sections) {
    expect(section.id).toBe(`resource-type:${section.nodes[0].resource?.type}`);
    expect(section).toMatchObject({ collapsible: true, defaultExpanded: true });
  }
  expect(new Set(sections.map((s) => JSON.stringify(s.label))).size).toBe(5);
});

test("links keep saved labels when a provider only offers a configured opener or is unavailable", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  const source = { type: "draft", extensionId: "studio", id: "s", projectId: ctx.projectId };
  const doc = { type: "design-file", id: "d", label: "Design", extensionId: "tools", projectId: ctx.projectId };
  ctx.resources.queryAnchors = async () => ({
    items: outgoing(source, doc, { ...doc, id: "e", label: "Unavailable design" }),
    nextCursor: null,
  });
  ctx.resources.resolveMany = async () => [];
  ctx.resources.resolveOpenings = async () => [
    {
      resource: doc,
      target: { kind: "page", page: { kind: "page", extensionId: "tools", id: "detail" }, resource: doc },
    },
  ];
  const sections = await listSessionLinks(ctx, { renderer: { rendererId: "links", resource: source } });
  expect(sections).toHaveLength(1);
  expect(sections[0].nodes).toMatchObject([
    { label: "Design", disabled: false },
    { label: "Unavailable design", disabled: true },
  ]);
});

test("links keep all steps of a configured opener ahead of the owner's destination", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  const source = { type: "session", extensionId: "pstdio", id: "s", projectId: ctx.projectId };
  const item = { type: "build", id: "d", extensionId: "tools", projectId: ctx.projectId };
  ctx.resources.queryAnchors = async () => ({ items: outgoing(source, item), nextCursor: null });
  const page = { kind: "page", page: { kind: "page", extensionId: "tools", id: "board" } } as const;
  const detail = { ...page, resource: item, page: { ...page.page, id: "detail" } };
  ctx.resources.resolveMany = async () => [{ resource: item, target: detail }];
  ctx.resources.resolveOpenings = async () => [
    { resource: item, target: { kind: "compound", targets: [page, detail] } },
  ];
  const [section] = await listSessionLinks(ctx, { renderer: { rendererId: "links", resource: source } });
  expect(section.nodes[0].target).toMatchObject({ kind: "compound", targets: [page, { ...detail, region: "side" }] });
});

test("new session drafts show no links without querying anchors", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  ctx.resources.queryAnchors = async () => {
    throw new Error('Unknown host resource kind "session-draft".');
  };
  const draft = { type: "session-draft", extensionId: "pstdio", id: "new-draft", projectId: ctx.projectId };
  expect(await listSessionLinks(ctx, { renderer: { rendererId: "links", resource: draft } })).toEqual([]);
});

test("an extension's own session-draft record keeps its saved links", async () => {
  const ctx = makeCommandContext({ storage: sessionStorage(), params: {} });
  const resource = { type: "session-draft", extensionId: "studio", id: "s", projectId: ctx.projectId };
  const doc = { type: "design-file", id: "d", label: "Design", extensionId: "tools", projectId: ctx.projectId };
  ctx.resources.queryAnchors = async () => ({ items: outgoing(resource, doc), nextCursor: null });
  const sections = await listSessionLinks(ctx, { renderer: { rendererId: "links", resource } });
  expect(sections[0]?.nodes[0]?.resource).toMatchObject(doc);
});
