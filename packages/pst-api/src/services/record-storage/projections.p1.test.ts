import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as Y from "yjs";
import { createProjectWork } from "../project-work";
import { createRecordProjectionStore, recordProjectionId } from "./projections";
import { recordStorageFixture } from "./storage.fixture";

const digest = (content: string | Uint8Array) => createHash("sha256").update(content).digest("hex");
const checkpoint = (text: string, revision: string) => {
  const document = new Y.Doc();
  try {
    document.getText("content").insert(0, text);
    return {
      state: new Uint8Array(Y.encodeStateAsUpdate(document)),
      contentSha256: digest(text),
      generation: "first",
      revision,
    };
  } finally {
    document.destroy();
  }
};
const checkpointFiles = async (directory: string): Promise<string[]> => {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await checkpointFiles(path)));
    else found.push(path);
  }
  return found;
};
const setup = async () => {
  const fixture = await recordStorageFixture();
  await fixture.records.registerKinds({ ...fixture.owner, kinds: { note: { text: ["/body"] } } });
  const records = fixture.records.forOwner(fixture.owner);
  await records.commit({ operationId: "seed", edits: [{ id: "note", kind: "note", replace: { body: "initial" } }] });
  const source = (await records.get("note"))!;
  const root = join(fixture.root, "worktree");
  await mkdir(root);
  await writeFile(join(root, "one.md"), "initial");
  await writeFile(join(root, "two.md"), "initial");
  const projectWork = createProjectWork();
  const storageRoot = join(fixture.root, "projection-bytes");
  const create = () => createRecordProjectionStore({ metadata: fixture.local.projections, storageRoot, projectWork });
  return {
    ...fixture,
    root,
    storageRoot,
    projectWork,
    create,
    store: create(),
    address: { owner: fixture.owner, itemId: source.id, textPath: "/body", root, path: "one.md" },
    initial: checkpoint("initial", source.at),
  };
};

test("declared text projections keep independent checkpoints for two physical copies and private owners", async () => {
  const state = await setup();
  try {
    const second = { ...state.address, path: "two.md" };
    const privateCopy = {
      ...state.address,
      owner: { ...state.owner, space: { type: "private" as const, userId: "a" } },
    };
    const otherField = { ...state.address, textPath: "/summary" };
    const ids = [state.address, second, privateCopy, otherField].map(recordProjectionId);
    expect(new Set(ids).size).toBe(4);
    for (const address of [state.address, second, privateCopy]) await state.store.initialize(address, state.initial);
    const pending = await state.store.begin(state.address, checkpoint("new", "next"));
    expect((await state.store.read(second))?.pending).toBeNull();
    expect((await state.store.read(privateCopy))?.baseline.state).toEqual(state.initial.state);
    expect((await state.store.read(state.address))?.pending?.sha256).toBe(pending.sha256);
    const reopened = state.create();
    expect((await reopened.read(state.address))?.baseline.state).toEqual(state.initial.state);
    expect((await reopened.read(second))?.baseline.contentSha256).toBe(digest("initial"));
    expect(state.local.projections.get("p", ids[0]!)).toMatchObject({ root: state.root, path: "one.md" });
  } finally {
    await state.close();
  }
});

test("an interrupted projected write retains both checkpoints and completes only after matching physical bytes", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    const next = checkpoint("projected", "next");
    const pending = await state.store.begin(state.address, next);
    await writeFile(join(state.root, "one.md"), "outside edit");
    const restarted = state.create();
    const observed = digest(await readFile(join(state.root, "one.md")));
    expect(await restarted.recover(state.address, observed)).toBe("conflict");
    expect((await restarted.read(state.address))?.baseline.state).toEqual(state.initial.state);
    expect((await restarted.read(state.address))?.pending?.state).toEqual(next.state);
    expect(await readFile(join(state.root, "one.md"), "utf8")).toBe("outside edit");
    await writeFile(join(state.root, "one.md"), "projected");
    expect(await restarted.recover(state.address, digest(await readFile(join(state.root, "one.md"))))).toBe(
      "completed",
    );
    expect((await restarted.read(state.address))?.baseline.sha256).toBe(pending.sha256);
    expect((await restarted.read(state.address))?.pending).toBeNull();
  } finally {
    await state.close();
  }
});

test("a stale completion or cancellation cannot clear a newer projected write or an ambiguous result", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    const first = await state.store.begin(state.address, checkpoint("first", "first-revision"));
    expect(await state.store.cancel(state.address, first.sha256, digest("initial"))).toBe(true);
    const next = await state.store.begin(state.address, checkpoint("next", "next-revision"));
    expect(await state.store.complete(state.address, first.sha256, digest("first"))).toBe(false);
    expect(await state.store.cancel(state.address, first.sha256, digest("initial"))).toBe(false);
    expect(await state.store.cancel(state.address, next.sha256, digest("unrecognized"))).toBe(false);
    await expect(state.store.begin(state.address, checkpoint("overwrite", "later"))).rejects.toThrow("pending");
    await expect(state.store.begin(state.address, { ...state.initial, generation: "replacement" })).rejects.toThrow();
    expect((await state.store.read(state.address))?.pending?.sha256).toBe(next.sha256);
    expect(await state.store.cancel(state.address, next.sha256, digest("initial"))).toBe(true);
    await expect(state.store.begin(state.address, { ...state.initial, generation: "replacement" })).rejects.toThrow(
      "generation changed",
    );
    await expect(
      state.store.initialize(state.address, { ...state.initial, generation: "replacement" }),
    ).rejects.toThrow("generation changed");
    expect((await state.store.read(state.address))?.baseline.state).toEqual(state.initial.state);
  } finally {
    await state.close();
  }
});

test("projection bytes are durable before SQLite admission and a failed metadata write is repaired without losing the baseline", async () => {
  const state = await setup();
  const sqlite = new Database(join(state.home, "app.db"));
  try {
    await state.store.initialize(state.address, state.initial);
    const baseline = state.local.projections.get("p", recordProjectionId(state.address))!.baseline_sha256;
    sqlite.exec(
      "CREATE TRIGGER deny_projection BEFORE UPDATE ON projections BEGIN SELECT RAISE(ABORT, 'projection metadata denied'); END",
    );
    await expect(state.store.begin(state.address, checkpoint("durable pending", "next"))).rejects.toThrow(
      "projection metadata denied",
    );
    expect((await checkpointFiles(state.storageRoot)).filter((path) => path.endsWith(".checkpoint"))).toHaveLength(2);
    expect(state.local.projections.get("p", recordProjectionId(state.address))).toMatchObject({
      baseline_sha256: baseline,
      pending_sha256: null,
    });
    sqlite.exec("DROP TRIGGER deny_projection");
    await state.create().repairProject("p");
    expect((await checkpointFiles(state.storageRoot)).filter((path) => path.endsWith(".checkpoint"))).toHaveLength(1);
    expect((await state.store.read(state.address))?.baseline.state).toEqual(state.initial.state);
  } finally {
    sqlite.close();
    await state.close();
  }
});

test("bounded projection recovery and project teardown keep other projects and aborted work intact", async () => {
  const state = await setup();
  try {
    const second = { ...state.address, path: "two.md" };
    const other = { ...state.address, owner: { ...state.owner, projectId: "q" } };
    for (const address of [state.address, second, other]) {
      await state.store.initialize(address, state.initial);
      await state.store.begin(address, checkpoint("next", "next"));
    }
    const found = [];
    for await (const pending of state.store.pending("p")) found.push(pending.address.path);
    expect(found.sort()).toEqual(["one.md", "two.md"]);
    const aborted = AbortSignal.abort();
    await expect(
      state.store.initialize({ ...state.address, path: "aborted.md" }, state.initial, aborted),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(state.local.projections.page({ projectId: "p", limit: 200 })).toHaveLength(2);
    state.projectWork.freeze("p");
    await expect(state.store.begin(state.address, checkpoint("blocked", "blocked"))).rejects.toThrow("removing");
    await state.store.removeProject("p");
    expect(state.local.projections.page({ projectId: "p", limit: 200 })).toHaveLength(0);
    expect((await state.store.read(other))?.pending?.contentSha256).toBe(digest("next"));
    expect((await checkpointFiles(state.storageRoot)).filter((path) => path.endsWith(".checkpoint"))).toHaveLength(2);
  } finally {
    await state.close();
  }
});

test("projection shutdown drains admitted file work and refuses later writes", async () => {
  const state = await setup();
  try {
    const writing = state.store.initialize(state.address, state.initial);
    await state.store.close();
    try {
      expect(state.local.projections.get("p", recordProjectionId(state.address))?.baseline_sha256).toBeString();
    } finally {
      await writing;
    }
    await expect(state.store.begin(state.address, checkpoint("late", "late"))).rejects.toThrow("closed");
    expect((await state.create().read(state.address))?.baseline.state).toEqual(state.initial.state);
  } finally {
    await state.close();
  }
});

test("corrupt projection bytes fail closed while preserving their SQLite recovery pointers", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    const pending = await state.store.begin(state.address, checkpoint("next", "next"));
    const row = state.local.projections.get("p", recordProjectionId(state.address))!;
    const path = (await checkpointFiles(state.storageRoot)).find((path) =>
      path.endsWith(`${pending.sha256}.checkpoint`),
    )!;
    await writeFile(path, "corrupted bytes");
    await expect(state.create().read(state.address)).rejects.toThrow("checksum mismatch");
    await expect(state.store.recover(state.address, digest("next"))).rejects.toThrow("checksum mismatch");
    expect(state.local.projections.get("p", recordProjectionId(state.address))).toEqual(row);
    expect(await readFile(join(state.root, "one.md"), "utf8")).toBe("initial");
  } finally {
    await state.close();
  }
});

test("project recovery reaches pending copies beyond its first bounded page", async () => {
  const state = await setup();
  try {
    const paths = Array.from({ length: 103 }, (_, index) => `copy-${index}.md`);
    for (const path of paths) {
      const address = { ...state.address, path };
      await state.store.initialize(address, state.initial);
      await state.store.begin(address, checkpoint("next", "next"));
    }
    const found = [];
    for await (const pending of state.store.pending("p")) found.push(pending.address.path);
    expect(found.sort()).toEqual(paths.sort());
    const aborted = AbortSignal.abort();
    const iterator = state.store.pending("p", aborted);
    await expect(iterator.next()).rejects.toMatchObject({ name: "AbortError" });
    expect(state.local.projections.page({ projectId: "p", pendingOnly: true, limit: 200 })).toHaveLength(103);
  } finally {
    await state.close();
  }
});

test("detaching one projected copy removes its checkpoints while retaining another copy's baseline", async () => {
  const state = await setup();
  try {
    const second = { ...state.address, path: "two.md" };
    await state.store.initialize(state.address, state.initial);
    await state.store.initialize(second, state.initial);
    await state.store.begin(state.address, checkpoint("pending", "next"));
    await state.store.remove(state.address);
    expect(await state.store.read(state.address)).toBeUndefined();
    expect((await state.store.read(second))?.baseline.state).toEqual(state.initial.state);
    expect(await checkpointFiles(state.storageRoot)).toHaveLength(1);
    expect(await readFile(join(state.root, "one.md"), "utf8")).toBe("initial");
    await state.store.remove(state.address);
  } finally {
    await state.close();
  }
});

test("closed projection capabilities reject new reads, writes and project removal without deleting recovery state", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    const pending = await state.store.begin(state.address, checkpoint("next", "next"));
    const row = state.local.projections.get("p", recordProjectionId(state.address));
    const files = await checkpointFiles(state.storageRoot);
    const recovery = state.store.pending("p");
    state.projectWork.freeze("p");
    await state.store.close();
    const operations = [
      () => state.store.read(state.address),
      () => state.store.initialize(state.address, state.initial),
      () => state.store.begin(state.address, checkpoint("late", "late")),
      () => state.store.complete(state.address, pending.sha256, digest("next")),
      () => state.store.cancel(state.address, pending.sha256, digest("initial")),
      () => state.store.recover(state.address, digest("next")),
      () => recovery.next(),
      () => state.store.repairProject("p"),
      () => state.store.remove(state.address),
      () => state.store.removeProject("p"),
    ];
    for (const operation of operations) await expect(operation()).rejects.toThrow("closed");
    expect(state.local.projections.get("p", recordProjectionId(state.address))).toEqual(row);
    expect(await checkpointFiles(state.storageRoot)).toEqual(files);
    await state.store.close();
  } finally {
    await state.close();
  }
});

test("project removal admitted before projection shutdown drains its real metadata and checkpoint deletion", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    state.projectWork.freeze("p");
    const removing = state.store.removeProject("p");
    await state.store.close();
    try {
      expect(state.local.projections.get("p", recordProjectionId(state.address))).toBeNull();
      expect(await checkpointFiles(state.storageRoot)).toHaveLength(0);
    } finally {
      await removing;
    }
  } finally {
    await state.close();
  }
});

test("frozen projects reject ordinary projection work while their owned cleanup remains available", async () => {
  const state = await setup();
  try {
    await state.store.initialize(state.address, state.initial);
    const pending = await state.store.begin(state.address, checkpoint("next", "next"));
    const row = state.local.projections.get("p", recordProjectionId(state.address));
    const files = await checkpointFiles(state.storageRoot);
    await expect(state.store.removeProject("p")).rejects.toThrow("Freeze the project");
    state.projectWork.freeze("p");
    const operations = [
      () => state.store.read(state.address),
      () => state.store.initialize(state.address, state.initial),
      () => state.store.begin(state.address, checkpoint("late", "late")),
      () => state.store.complete(state.address, pending.sha256, digest("next")),
      () => state.store.cancel(state.address, pending.sha256, digest("initial")),
      () => state.store.recover(state.address, digest("next")),
      () => state.store.pending("p").next(),
      () => state.store.repairProject("p"),
      () => state.store.remove(state.address),
    ];
    for (const operation of operations) await expect(operation()).rejects.toThrow("removing");
    expect(state.local.projections.get("p", recordProjectionId(state.address))).toEqual(row);
    expect(await checkpointFiles(state.storageRoot)).toEqual(files);
    await state.store.removeProject("p");
    expect(state.local.projections.get("p", recordProjectionId(state.address))).toBeNull();
  } finally {
    await state.close();
  }
});
