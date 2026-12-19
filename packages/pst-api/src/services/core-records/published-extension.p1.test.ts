import { expect, spyOn, test } from "bun:test";
import type { AssetReference } from "pstdio-api-contracts";
import type { TeamExtensionPolicy } from "pstdio-sync-contracts";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { createCorePublishedExtensions } from "./published-extension";

const serviceFor = (
  state: ReturnType<typeof createSqliteRecordsFixture>,
  access: { authorizeWrite?: () => Promise<void>; readPolicy?: () => Promise<TeamExtensionPolicy[]> } = {},
) =>
  createCorePublishedExtensions({
    records: state.records,
    projectId: "p",
    serial: (key, run) => state.records.withProjectAdmission("p", key, run),
    authorizeWrite: access.authorizeWrite ?? (async () => {}),
    readPolicy: access.readPolicy ?? (async () => []),
  });
const publication = async (
  state: ReturnType<typeof createSqliteRecordsFixture>,
  extensionId: string,
  version: string,
) => {
  const asset = await state.records
    .forAssets({ projectId: "p", ownerId: "core" })
    .stage({ operationId: `${extensionId}:${version}`, source: new Blob([`${extensionId}@${version}`]) });
  return { asset, value: { extensionId, version, revision: asset.sha256, enabled: true } };
};

test("core published selectors page, preserve immutable packages, roll back and undo logical removal after restart", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let catalog = serviceFor(state);
    const first = await publication(state, "alice.tool", "1.0.0");
    const absent = await catalog.read("alice.tool");
    expect(absent).toMatchObject({ exists: false, removed: false, publication: null, damaged: false });
    await catalog.select(first.value, first.asset, { expectedRevision: absent.revision });
    const selected = await catalog.read("alice.tool");
    expect(selected.publication).toEqual(first.value);
    const other = await publication(state, "bob.tool", "1.0.0");
    await catalog.select(other.value, other.asset);
    expect((await catalog.read("alice.tool")).revision).toBe(selected.revision);
    const page = await catalog.list({ limit: 1 });
    expect(page.rows.map((row) => row.extensionId)).toEqual(["alice.tool"]);
    expect((await catalog.list({ limit: 1, after: page.next! })).rows.map((row) => row.extensionId)).toEqual([
      "bob.tool",
    ]);
    await catalog.setEnabled("alice.tool", false, { expectedRevision: selected.revision });
    await expect(catalog.setEnabled("alice.tool", true, { expectedRevision: selected.revision })).rejects.toThrow(
      "changed",
    );
    const next = await publication(state, "alice.tool", "2.0.0");
    await catalog.select(next.value, next.asset);
    await catalog.rollback("alice.tool", first.asset.sha256);
    expect((await catalog.read("alice.tool")).publication?.version).toBe("1.0.0");
    const undo = await catalog.remove("alice.tool");
    expect((await catalog.read("alice.tool")).removed).toBe(true);
    expect((await catalog.list({ limit: 100 })).rows.map((row) => row.extensionId)).toEqual(["bob.tool"]);
    await state.restart();
    catalog = serviceFor(state);
    expect(await catalog.restore(undo!)).toBe(true);
    expect((await catalog.read("alice.tool")).publication?.version).toBe("1.0.0");
    const staleUndo = await catalog.remove("alice.tool");
    await catalog.select(next.value, next.asset);
    expect(await catalog.restore(staleUndo!)).toBe(false);
    expect((await catalog.read("alice.tool")).publication?.version).toBe("2.0.0");
  } finally {
    await state.close();
  }
});

test("published replacement compares both selectors and commits the replacement package and choices together", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const catalog = serviceFor(state);
    const previous = await publication(state, "alice.old", "1.0.0");
    await catalog.select(previous.value, previous.asset);
    const selected = await catalog.read("alice.old");
    const next = await publication(state, "alice.new", "1.0.0");
    await expect(
      catalog.select(next.value, next.asset, { replacement: { extensionId: "alice.old", expectedRevision: "stale" } }),
    ).rejects.toThrow("changed");
    expect((await catalog.read("alice.new")).exists).toBe(false);
    expect((await catalog.read("alice.old")).removed).toBe(false);
    await catalog.select(next.value, next.asset, {
      replacement: { extensionId: "alice.old", expectedRevision: selected.revision },
    });
    expect((await catalog.read("alice.new")).publication).toEqual(next.value);
    expect((await catalog.read("alice.old")).removed).toBe(true);
    await expect(catalog.select({ ...next.value, version: "changed metadata" }, next.asset)).rejects.toThrow(
      "identity mismatch",
    );
    expect((await catalog.read("alice.new")).publication?.version).toBe("1.0.0");
  } finally {
    await state.close();
  }
});

test("published lifecycle checks access, complete bytes, managed policy epochs and damaged selectors", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let policy: TeamExtensionPolicy[] = [];
    const catalog = serviceFor(state, { readPolicy: async () => policy });
    const first = await publication(state, "alice.tool", "1.0.0");
    const refused = serviceFor(state, {
      authorizeWrite: async () => {
        throw new Error("Access denied");
      },
    });
    await expect(refused.select(first.value, first.asset)).rejects.toThrow("Access denied");
    await expect(
      catalog.select(first.value, { ...first.asset, sha256: "f".repeat(64) } as AssetReference),
    ).rejects.toThrow("identity mismatch");
    await expect(
      catalog.select(first.value, { ...first.asset, byteLength: first.asset.byteLength + 1 }),
    ).rejects.toThrow();
    expect((await catalog.read("alice.tool")).exists).toBe(false);
    policy = [{ extensionId: "alice.tool", selectionId: "epoch-one", required: null }];
    await catalog.select(first.value, first.asset);
    expect((await catalog.read("alice.tool")).publication?.teamPolicyRevision).toBe("epoch-one");
    policy = [{ extensionId: "alice.tool", selectionId: "epoch-two", required: null }];
    expect((await catalog.list({ limit: 100 })).rows).toEqual([]);
    await catalog.setEnabled("alice.tool", false);
    expect((await catalog.list({ limit: 100 })).rows[0]?.publication?.teamPolicyRevision).toBe("epoch-two");
    policy = [
      {
        extensionId: "alice.tool",
        selectionId: "managed",
        required: {
          extensionId: "alice.tool",
          selectionId: "managed",
          version: "1.0.0",
          revision: first.asset.sha256,
          name: "Required tool",
        },
      },
    ];
    await expect(catalog.remove("alice.tool")).rejects.toThrow("managed");
    policy = [];
    const core = state.records.forOwner({ projectId: "p", ownerId: "core" });
    await core.commit({
      operationId: "damage-selector",
      edits: [
        { id: "published:selection:alice.tool", kind: "published-extension", set: { "/revision": "e".repeat(64) } },
      ],
    });
    expect(await catalog.read("alice.tool")).toMatchObject({ damaged: true, publication: null });
    await catalog.rollback("alice.tool", first.asset.sha256);
    expect((await catalog.read("alice.tool")).damaged).toBe(false);
  } finally {
    await state.close();
  }
});

test("a conditional replacement refuses a write that changed after both selector checks without saving a partial package", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const forOwner = state.records.forOwner;
    const core = forOwner({ projectId: "p", ownerId: "core" });
    spyOn(state.records, "forOwner").mockImplementation((owner) => (owner.ownerId === "core" ? core : forOwner(owner)));
    const catalog = serviceFor(state);
    const first = await publication(state, "alice.old", "1.0.0");
    await catalog.select(first.value, first.asset);
    const previous = await catalog.read("alice.old");
    const next = await publication(state, "alice.new", "1.0.0");
    const commit = core.commit;
    let interfered = false;
    spyOn(core, "commit").mockImplementation(async (request) => {
      if (!interfered && request.edits.some((edit) => edit.id === "published:selection:alice.new")) {
        interfered = true;
        await commit({
          operationId: "interfering-selector",
          edits: [{ id: "published:selection:alice.old", kind: "published-extension", set: { "/enabled": false } }],
        });
      }
      return commit(request);
    });
    await expect(
      catalog.select(next.value, next.asset, {
        replacement: { extensionId: "alice.old", expectedRevision: previous.revision },
      }),
    ).rejects.toThrow("changed");
    expect(interfered).toBe(true);
    expect((await catalog.read("alice.new")).exists).toBe(false);
    expect(await core.get(`published:package:${next.asset.sha256}`)).toBeUndefined();
    expect((await catalog.read("alice.old")).publication?.enabled).toBe(false);
    expect((await catalog.read("alice.old")).removed).toBe(false);
  } finally {
    await state.close();
  }
});
