import { expect, test } from "bun:test";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";

const projectId = "p";
const session = { projectId, extensionId: "pstdio", type: "session", id: "s" };
const item = (id: string) => ({ projectId, extensionId: "example.notes", type: "note", id });
const setup = async () => {
  const f = createSqliteRecordsFixture();
  const owner = { projectId, ownerId: "example.notes" };
  await f.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
  const records = f.records.forOwner(owner);
  await records.commit({
    operationId: "seed",
    edits: [
      { id: "a", kind: "note", replace: { links: { "context:b": true, "result:c": true, "internal:d": true } } },
      { id: "b", kind: "note", replace: { links: { "primary:c": true } } },
      { id: "c", kind: "note", replace: {} },
      { id: "d", kind: "note", replace: {} },
    ],
  });
  return f;
};
test("shared resource pages filter before limiting and deduplicate endpoints across sources, roles and directions", async () => {
  const f = await setup();
  try {
    const resources = [item("a"), item("b")];
    const links = f.core.resourceEdges;
    const first = await links.related({ resources, limit: 1 });
    expect(first.items).toMatchObject([item("b")]);
    expect(first.nextCursor).toBeTruthy();
    const second = await links.related({ resources, cursor: first.nextCursor!, limit: 1 });
    expect(second.items).toMatchObject([item("c")]);
    expect(second.nextCursor).toBeNull();
    await expect(links.related({ resources, role: "result", cursor: first.nextCursor! })).rejects.toThrow("cursor");
    expect((await links.related({ resources, excludeKinds: ["note"] })).items).toEqual([]);
    expect((await links.listMany({ resources, direction: "both" })).items).toHaveLength(3);
    expect((await links.list({ resource: item("c"), direction: "incoming", role: "primary" })).items).toMatchObject([
      { source: item("b"), target: { ...item("c"), role: "primary" } },
    ]);
    await expect(links.listMany({ resources: [item("a"), { ...item("b"), projectId: "q" }] })).rejects.toThrow(
      "project",
    );
  } finally {
    await f.close();
  }
});

test("mirrored local pointers preserve direction without disclosing session details or trusting forged identity", async () => {
  const f = await setup();
  try {
    f.local.sessions.create({ project_id: "p", id: "s", title: "private" });
    await f.core.links.add(session, [{ ...item("a"), role: "source", label: "One" }]);
    const links = f.core.resourceEdges;
    expect((await links.list({ resource: item("a"), direction: "incoming" })).items).toEqual([
      { source: session, target: { ...item("a"), role: "source", label: "One" } },
    ]);
    expect((await links.related({ resources: [session] })).items).toMatchObject([{ ...item("a"), label: "One" }]);
    expect((await links.related({ resources: [item("a")], owner: "pstdio", direction: "both" })).items).toEqual([
      session,
    ]);
    await f.records.forOwner({ projectId: "p", ownerId: "example.notes" }).commit({
      operationId: "spoof",
      edits: [
        {
          id: "b",
          kind: "note",
          replace: {
            links: { "result:c": { item: { ...item("d"), extensionId: "someone.else" }, target: session } },
          },
        },
      ],
    });
    expect((await links.list({ resource: item("b") })).items).toEqual([
      { source: item("b"), target: { ...item("c"), role: "result" } },
    ]);
  } finally {
    await f.close();
  }
});

test("host edits refresh the public relation, retain presentation and retry a stale validation batch", async () => {
  const f = await setup();
  try {
    const links = f.core.resourceEdges;
    const source = { ...item("a"), label: "Source" };
    const b = { ...item("b"), label: "Target", role: "primary" as const };
    await expect(links.add(source, [b, item("missing")])).rejects.toThrow("not found");
    expect((await links.find(source, [b]))[0]?.target.role).toBe("context");
    expect(await links.add(source, [b], undefined, true)).toEqual([]);
    await links.add(source, [b]);
    const validated = await links.find(source, [item("c"), b]);
    expect(validated).toHaveLength(2);
    await links.add(item("a"), [{ ...item("b"), role: "result" }]);
    expect(await links.removeValidated(source, [item("c"), b], validated)).toBeNull();
    const current = await links.find(source, [b]);
    expect(current).toEqual([{ source, target: { ...b, role: "result" } }]);
    expect(await links.removeValidated(source, [b], current)).toEqual(current);
    await f.restart();
    expect((await f.core.resourceEdges.list({ resource: source })).items).toEqual([
      { source: item("a"), target: { ...item("c"), role: "result" } },
    ]);
  } finally {
    await f.close();
  }
});

test("host links to another extension survive restart while local endpoints leave only an opaque pointer", async () => {
  const f = await setup();
  try {
    const owner = { projectId, ownerId: "other.notes" };
    await f.records.registerKinds({ ...owner, kinds: { note: {} } });
    await f.records.forOwner(owner).commit({ operationId: "other", edits: [{ id: "b", kind: "note", replace: {} }] });
    const other = { ...item("b"), extensionId: owner.ownerId };
    f.local.sessions.create({ project_id: projectId, id: "s", title: "secret" });
    const links = f.core.resourceEdges;
    await links.add(item("a"), [other, { ...session, label: "secret", metadata: { text: "confidential" } }]);
    await links.add(session, [item("a")]);
    await f.restart();
    const reopened = f.core.resourceEdges;
    expect((await reopened.related({ resources: [other], direction: "incoming" })).items).toEqual([item("a")]);
    const current = await reopened.find(item("a"), [session]);
    expect(current).toEqual([{ source: item("a"), target: { ...session, role: "context" } }]);
    const record = await f.records.forOwner({ projectId, ownerId: "example.notes" }).get("a");
    expect(JSON.stringify(record)).not.toMatch(/secret|confidential/);
    await reopened.removeValidated(item("a"), [session], current);
    expect((await reopened.list({ resource: session, direction: "both" })).items).toEqual([
      { source: session, target: { ...item("a"), role: "context" } },
    ]);
  } finally {
    await f.close();
  }
});

test("device relations support incoming anchors without entering shared related-resource pages", async () => {
  const f = await setup();
  try {
    const links = f.core.resourceEdges;
    const second = { ...session, id: "s2" };
    for (const ref of [session, second]) f.local.sessions.create({ project_id: projectId, id: ref.id, title: ref.id });
    await links.add(session, [second]);
    await expect(links.add({ ...session, device: { ownerId: "other", name: "B", id: "B" } }, [second])).rejects.toThrow(
      "device",
    );
    expect((await links.list({ resource: second, direction: "incoming" })).items).toMatchObject([
      { source: session, target: { ...second, role: "context" } },
    ]);
    expect((await links.related({ resources: [session] })).items).toEqual([]);
    await links.add(session, [{ ...second, role: "source" }]);
    await links.add(session, [{ ...second, role: "primary" }], undefined, true);
    const current = await links.find(session, [second]);
    expect(current).toMatchObject([{ target: { ...second, role: "source" } }]);
    await links.removeValidated(session, [second], current);
    expect((await links.list({ resource: second, direction: "both" })).items).toEqual([]);
  } finally {
    await f.close();
  }
});

test("project anchors stay private and preserve both directions and roles across restart", async () => {
  const f = await setup();
  const project = { type: "project", extensionId: "pstdio", id: projectId, projectId };
  try {
    f.local.sessions.create({ project_id: projectId, id: "s", title: "secret" });
    await f.core.resourceEdges.add(session, [project]);
    await f.core.resourceEdges.add(project, [session]);
    await f.restart();
    const links = f.core.resourceEdges;
    const outgoing = { source: project, target: { ...session, role: "context" } } as const;
    const incoming = { source: session, target: { ...project, role: "context" } } as const;
    expect((await links.list({ resource: project })).items).toEqual([outgoing]);
    expect((await links.list({ resource: session, direction: "incoming" })).items).toEqual([outgoing]);
    expect((await links.list({ resource: project, direction: "incoming" })).items).toEqual([incoming]);
    expect((await links.related({ resources: [project], direction: "both" })).items).toEqual([]);
    await links.add(project, [{ ...session, role: "primary" }]);
    expect(await links.removeValidated(project, [session], [outgoing])).toBeNull();
    expect(await links.find(session, [project])).toEqual([incoming]);
    const current = await links.find(project, [session]);
    expect(current).toEqual([{ source: project, target: { ...session, role: "primary" } }]);
    await links.removeValidated(project, [session], current);
    expect((await links.list({ resource: project, direction: "both" })).items).toEqual([incoming]);
    await expect(links.add({ ...project, id: "wrong" }, [session])).rejects.toThrow("project");
    await expect(
      links.add(project, [{ ...session, device: { ownerId: "other", name: "B", id: "B" } }]),
    ).rejects.toThrow("device");
    await links.removeResource(session);
    expect((await links.list({ resource: project, direction: "both" })).items).toEqual([]);
  } finally {
    await f.close();
  }
});

test("review queries and stale removals cannot cross review IDs or affect project links", async () => {
  const f = await setup();
  try {
    f.local.sessions.create({ project_id: projectId, id: session.id, title: "private" });
    const review = { type: "extension-upgrade-review", extensionId: "pstdio", projectId, id: "first" };
    const other = { ...review, id: "second" };
    const project = { ...review, type: "project", id: projectId };
    for (const host of [review, other, project]) await f.core.resourceEdges.add(host, [session]);
    await f.restart();
    const links = f.core.resourceEdges;
    const current = await links.find(review, [session]);
    expect(current).toEqual([{ source: review, target: { ...session, role: "context" } }]);
    expect(await links.removeValidated(other, [session], current)).toBeNull();
    expect(await links.removeValidated(review, [session], current)).toEqual(current);
    expect((await links.list({ resource: review, direction: "both" })).items).toEqual([]);
    expect(
      (await links.list({ resource: session, direction: "incoming" })).items.map((edge) => edge.source.id).sort(),
    ).toEqual([projectId, other.id].sort());
  } finally {
    await f.close();
  }
});

test("local project anchors retain their display fields across restart while edge queries use canonical identities", async () => {
  const f = await setup();
  const anchor = {
    type: "project",
    id: projectId,
    label: "Project",
    role: "primary",
    metadata: { section: "intro" },
  } as const;
  const project = { type: "project", extensionId: "pstdio", id: projectId, projectId };
  const canonical = { ...project, ...anchor };
  try {
    f.local.sessions.create({ project_id: projectId, id: "s", title: "notes" });
    await expect(f.core.links.add(session, [{ ...anchor, id: "other" }])).rejects.toThrow("project");
    await expect(f.core.links.add(session, [{ ...anchor, projectId: "other" }])).rejects.toThrow("project");
    await f.core.links.add(session, [anchor]);
    await f.restart();
    expect(await f.core.links.readAnchors("session", projectId, session.id)).toEqual([anchor]);
    expect((await f.core.links.relatedLocalIds("session", projectId, anchor, { limit: 10 })).ids).toEqual(["s"]);
    const edge = { source: session, target: canonical };
    expect(await f.core.resourceEdges.find(session, [project])).toEqual([edge]);
    await f.core.resourceEdges.add(project, [{ ...session, role: "primary" }]);
    expect(await f.core.links.readAnchors("session", projectId, session.id)).toEqual([anchor]);
    expect((await f.core.resourceEdges.list({ resource: session, direction: "incoming" })).items).toEqual([
      { source: project, target: { ...session, role: "primary" } },
    ]);
    await f.core.links.remove(session, [anchor]);
    expect(await f.core.links.readAnchors("session", projectId, session.id)).toEqual([]);
    expect((await f.core.resourceEdges.list({ resource: project })).items).toEqual([
      { source: project, target: { ...session, role: "primary" } },
    ]);
  } finally {
    await f.close();
  }
});
