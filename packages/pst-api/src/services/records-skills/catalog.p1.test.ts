import { expect, spyOn, test } from "bun:test";
import { skillCatalogFixture } from "./catalog.fixture";

const skill = (name: string) => ({ name, description: name, files: { "SKILL.md": `# ${name}` } });

test("a skill continuation accepts its own cursor when an admitted record has a long identity", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install("skills", ["records"]);
    await installed.records.commit({
      operationId: "long-identity",
      edits: [
        { id: "a".repeat(20_000), kind: "skill", replace: skill("first") },
        { id: "b", kind: "skill", replace: skill("second") },
      ],
    });
    const first = await f.service.query("p", { limit: 1 });
    expect(first.items.map((row) => row.name)).toEqual(["first"]);
    expect(first.nextCursor).toBeString();
    const second = await f.service.query("p", { limit: 1, cursor: first.nextCursor! });
    expect(second.items.map((row) => row.name)).toEqual(["second"]);
    expect(second.nextCursor).toBeNull();
  } finally {
    await f.close();
  }
});

test("the actual admitted catalog pages one bounded source, keeps immutable IDs and does not expose undeclared kinds", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install();
    await installed.records.commit({
      operationId: "seed",
      edits: [
        ...["a", "b", "c"].map((id) => ({ id, kind: "skill", replace: skill(id) })),
        { id: "private-kind", kind: "hidden", replace: skill("hidden") },
      ],
    });
    const assets = spyOn(f.state.records, "forAssets");
    const pages = [];
    let cursor: string | undefined;
    do {
      const page = await f.service.query("p", { limit: 1, cursor });
      expect(page.items.length).toBeLessThanOrEqual(1);
      pages.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(pages.map((row) => row.id)).toEqual(pages.map((row) => row.id).sort());
    expect(pages.map((row) => row.name).sort()).toEqual(["a", "b", "c", "static"]);
    expect(await f.service.getByName("p", "hidden")).toBeNull();
    expect(assets.mock.calls.every(([owner]) => owner.space === undefined && owner.ownerId === "example.skills")).toBe(
      true,
    );
  } finally {
    await f.close();
  }
});

test("invalid and duplicate records remain bounded pages with visible generation-fenced diagnostics", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install("skills", ["records"]);
    await installed.records.commit({
      operationId: "seed",
      edits: [
        { id: "a", kind: "skill", replace: { name: "bad", description: "Bad", files: {} } },
        { id: "b", kind: "skill", replace: skill("duplicate") },
        { id: "c", kind: "skill", replace: skill("duplicate") },
        { id: "d", kind: "skill", replace: skill("healthy") },
      ],
    });
    const first = await f.service.query("p", { limit: 1 });
    expect(first.items).toEqual([]);
    expect(first.nextCursor).toBeString();
    expect(f.catalog.readContributionDiagnostics("p").map((row) => row.code)).toEqual(["invalid_skill_record"]);
    const next = await f.service.query("p", { limit: 2, cursor: first.nextCursor! });
    expect(next.items).toEqual([]);
    expect(f.catalog.readContributionDiagnostics("p")).toHaveLength(3);
    const last = await f.service.query("p", { cursor: next.nextCursor! });
    expect(last.items.map((row) => row.name)).toEqual(["healthy"]);
    await f.instances.update(installed.instance.id, { enabled: false });
    f.catalog.invalidate({ projectId: "p", reason: "enablement_changed" });
    expect(f.catalog.readContributionDiagnostics("p")).toEqual([]);
    await expect(f.service.query("p", { cursor: first.nextCursor! })).rejects.toThrow("changed");
  } finally {
    await f.close();
  }
});

test("cross-contribution equal names preserve legacy declaration winner and canonical preferences across source replacement", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install("skills", ["static", "records"]);
    await installed.records.commit({
      operationId: "seed",
      edits: [{ id: "record", kind: "skill", replace: { ...skill("static"), description: "Record" } }],
    });
    expect((await f.service.list("p")).map((row) => row.description)).toEqual(["", "Record"]);
    expect((await f.service.getByName("p", "static"))?.key).toBe("static");
    await f.service.setPreference("p", "static", { title: "Retained title", enabled: false });
    expect((await f.service.getByName("p", "static"))?.description).toBe("Record");
    expect(await f.service.list("p")).toHaveLength(1);
    await f.service.setPreference("p", "static", { enabled: true });
    expect((await f.service.getByName("p", "static"))?.title).toBe("Retained title");
    await f.instances.update(installed.instance.id, { enabled: false });
    const replacement = await f.install("skills-copy", ["static", "records"], "skills");
    expect((await f.service.getByName("p", "static"))?.extension_instance_id).toBe(replacement.instance.id);
    expect((await f.service.getByName("p", "static"))?.title).toBe("Retained title");
    await f.restart();
    expect((await f.service.getByName("p", "static"))?.title).toBe("Retained title");
  } finally {
    await f.close();
  }
});

test("Records-first declaration order wins equal names while immutable IDs cannot collide with arbitrary legacy static keys", async () => {
  const f = await skillCatalogFixture();
  try {
    const collidingKey = "records:6465636c61726564:61";
    const installed = await f.install("skills", ["records", "static"], "skills", collidingKey);
    await installed.records.commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "skill", replace: skill(collidingKey) }],
    });
    const all = await f.service.list("p");
    expect(all).toHaveLength(2);
    expect(all.map((row) => row.id)).toEqual([
      `record-skill:${installed.instance.id}:records:6465636c61726564:61`,
      `extension:skill:${installed.instance.id}:${collidingKey}`,
    ]);
    expect((await f.service.getByName("p", collidingKey))?.files[0]?.content).toBe(`# ${collidingKey}`);
    const first = await f.service.query("p", { limit: 1 });
    const second = await f.service.query("p", { limit: 1, cursor: first.nextCursor! });
    expect([first.items[0]!.id, second.items[0]!.id]).toEqual(all.map((row) => row.id).sort());
    expect(second.nextCursor).toBeNull();
    await f.state.core.preferences.set({
      scope: "project",
      scopeId: "p",
      projectId: "p",
      extensionId: "example.skills",
      key: `skill:${collidingKey}`,
      sync: "team",
      value: { display_name_override: "Static title" },
    });
    expect((await f.service.list("p")).map((row) => row.title)).toEqual([collidingKey, "Static title"]);
    await f.service.setPreference("p", collidingKey, { title: "Record title", enabled: false });
    expect((await f.service.list("p")).map((row) => ({ id: row.id, title: row.title }))).toEqual([
      { id: all[1]!.id, title: "Static title" },
    ]);
    expect((await f.service.getByName("p", collidingKey))?.id).toBe(all[1]!.id);
    await f.restart();
    expect((await f.service.list("p")).map((row) => row.id)).toEqual([all[1]!.id]);
    await f.service.setPreference("p", collidingKey, { enabled: true });
    expect((await f.service.list("p")).map((row) => row.title)).toEqual(["Record title", "Static title"]);
  } finally {
    await f.close();
  }
});

test("skill pages share one candidate limit across sources and resume within each Records contribution", async () => {
  const f = await skillCatalogFixture();
  try {
    await f.install("package", ["static"]);
    for (const owner of ["alpha", "beta"]) {
      const installed = await f.install(owner, ["records"]);
      await installed.records.commit({
        operationId: "seed",
        edits: ["a", "b", "c"].map((id) => ({ id, kind: "skill", replace: skill(id) })),
      });
    }
    const combined = await f.service.query("p", { limit: 2 });
    expect(combined.items.map((row) => row.name)).toEqual(["static", "a"]);
    await f.service.setPreference("p", "static", { enabled: false });
    const filtered = await f.service.query("p", { limit: 2 });
    expect(filtered.items.map((row) => row.name)).toEqual(["a"]);
    expect(filtered.nextCursor).toBeString();
    const middle = await f.service.query("p", { limit: 3, cursor: filtered.nextCursor! });
    expect(middle.items.map((row) => row.name)).toEqual(["b", "c", "a"]);
    expect(middle.nextCursor).toBeString();
    const last = await f.service.query("p", { limit: 2, cursor: middle.nextCursor! });
    expect(last.items.map((row) => row.name)).toEqual(["b", "c"]);
    expect(last.nextCursor).toBeNull();
    expect(new Set([...filtered.items, ...middle.items, ...last.items].map((row) => row.id)).size).toBe(6);
  } finally {
    await f.close();
  }
});
