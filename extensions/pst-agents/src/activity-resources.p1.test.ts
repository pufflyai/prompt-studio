import { expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { activityResources } from "./activity-resources";
import { plannerActivity, routineFixture } from "./routine.test-fixture";

const projectId = "test-project";
const ref = (extensionId: string, type: string, id: string): ResourceRef => ({ projectId, extensionId, type, id });
const session = ref("pstdio", "session", "s1");
const ticket = ref("pstdio.planner", "ticket", "ticket-id");
const preview = ref("pstdio.cloud-control", "preview", "run");
const deleted = ref("pstdio.notes", "note", "gone");

async function fixture() {
  const { ctx, agent } = await routineFixture();
  const saved = (await ctx.sessions.get("s1"))!;
  ctx.sessions.query = async (input) => {
    expect(input?.anchor?.id).toBe(agent.id);
    return { items: (input?.ids ?? []).filter((id) => id === "s1").map((id) => ({ ...saved, id })), nextCursor: null };
  };
  ctx.sessions.listActivity = async (id) => plannerActivity(id);
  ctx.resources.resolveOpenings = async (refs: ResourceRef[]) =>
    refs
      .filter(({ type }) => type !== "note")
      .map((resource) => ({
        resource: { ...resource, shorthand: type(resource), label: `Open ${resource.id}` },
        target: { kind: "page" as const, page: { kind: "page" as const, id: resource.type }, resource },
      }));
  return { ctx, agentId: agent.id };
}
const type = (resource: ResourceRef) => (resource.type === "ticket" ? "PS-7" : undefined);

test("a conversation shows its linked resources and changed tickets once, without Supervisor records", async () => {
  const { ctx, agentId } = await fixture();
  await ctx.resources.addAnchors(session, [
    preview,
    ticket,
    deleted,
    ref("pstdio.agents", "persistent-agent", agentId),
  ]);
  // A resource can also link to the session.
  await ctx.resources.addAnchors(ref("pstdio", "session", "worker"), [session]);
  const [row] = await activityResources.run(ctx, { agentId, sessionIds: ["s1"] });
  expect(row.sessionId).toBe("s1");
  expect(row.resources!.map(({ type, label }) => [type, label]).sort()).toEqual([
    ["preview", "Open run"],
    ["session", "Open worker"],
    ["ticket", "PS-7 Open ticket-id"],
  ]);
  expect(row.resources!.every(({ target }) => target.kind === "page")).toBe(true);
});

test("a resource without a readable name stays hidden instead of showing its ID", async () => {
  const { ctx, agentId } = await fixture();
  await ctx.resources.addAnchors(session, [ref("pstdio", "session", "other-device"), preview]);
  const resolve = ctx.resources.resolveOpenings;
  ctx.resources.resolveOpenings = async (refs: ResourceRef[]) =>
    (await resolve(refs)).map((item) =>
      item.resource.id === "other-device" ? { ...item, resource: { ...item.resource, label: undefined } } : item,
    );
  const [row] = await activityResources.run(ctx, { agentId, sessionIds: ["s1"] });
  expect(row.resources!.map(({ type }) => type).sort()).toEqual(["preview", "ticket"]);
});

test("a conversation with more than one page of links shows all of them", async () => {
  const { ctx, agentId } = await fixture();
  const previews = Array.from({ length: 101 }, (_, index) => ref("pstdio.cloud-control", "preview", `run-${index}`));
  for (let offset = 0; offset < previews.length; offset += 50)
    await ctx.resources.addAnchors(session, previews.slice(offset, offset + 50));
  const [row] = await activityResources.run(ctx, { agentId, sessionIds: ["s1"] });
  expect(row.resources!.filter(({ type }) => type === "preview")).toHaveLength(101);
});

test("every ticket a session changed is listed, even beyond the first page of its activity", async () => {
  const { ctx, agentId } = await fixture();
  ctx.sessions.listActivity = async (id, input) => {
    const page = plannerActivity(id);
    if (!input?.cursor) return { ...page, nextCursor: "older" };
    const [event] = page.items;
    const related = [{ ...event.payloadJson.related[0], id: "earlier" }];
    return { ...page, items: [{ ...event, payloadJson: { ...event.payloadJson, related } }] };
  };
  const [row] = await activityResources.run(ctx, { agentId, sessionIds: ["s1"] });
  expect(row.resources?.map(({ label }) => label).sort()).toEqual(["PS-7 Open earlier", "PS-7 Open ticket-id"]);
});

test("a session whose activity cannot be read reports that, and others keep their links", async () => {
  const { ctx, agentId } = await fixture();
  const saved = (await ctx.sessions.get("s1"))!;
  ctx.sessions.query = async (input) => ({
    items: (input?.ids ?? []).map((id) => ({ ...saved, id })),
    nextCursor: null,
  });
  ctx.sessions.listActivity = async (id) => {
    if (id === "s2") throw new Error("Unavailable");
    return plannerActivity(id);
  };
  const rows = await activityResources.run(ctx, { agentId, sessionIds: ["s1", "s2"] });
  expect(rows.map(({ sessionId, resources }) => [sessionId, resources?.length ?? null])).toEqual([
    ["s1", 1],
    ["s2", null],
  ]);
});

test("a session on another device still shows its saved links", async () => {
  const { ctx, agentId } = await fixture();
  const saved = (await ctx.sessions.get("s1"))!;
  ctx.sessions.query = async () => ({
    items: [{ ...saved, id: "s1", device: { id: "laptop", name: "Laptop", ownerId: "owner" } }],
    nextCursor: null,
  });
  ctx.sessions.listActivity = async () => {
    throw new Error("Session not found");
  };
  await ctx.resources.addAnchors(session, [ticket]);
  const [row] = await activityResources.run(ctx, { agentId, sessionIds: ["s1"] });
  expect(row.resources?.map(({ label }) => label)).toEqual(["PS-7 Open ticket-id"]);
});

test("sessions of another profile return no links", async () => {
  const { ctx, agentId } = await fixture();
  expect(await activityResources.run(ctx, { agentId, sessionIds: ["other"] })).toEqual([]);
});
