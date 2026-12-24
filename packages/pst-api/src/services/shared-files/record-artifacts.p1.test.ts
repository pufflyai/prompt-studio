import { expect, test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createArtifactsApi } from "../../features/extensions/command-environment/artifacts";
import { recordRuntimeFixture } from "../../features/extensions/project-runtime-record-models.fixture";
import { createProjectWork } from "../project-work";
import { createRecordAssetTransferService } from "../record-storage/asset-service";
import { createRecordProjectionStore } from "../record-storage/projections";
import { recordStorageFixture } from "../record-storage/storage.fixture";
import { bindArtifactDocument } from "./../records-native/artifact-source";
import { createSharedArtifactMount } from "./artifact-mount";
import { artifactDocumentKind, artifactRecordKind, openRecordArtifacts } from "./artifact-storage";
import { fileRecordId } from "./file-tree";
import { withStorageObservation } from "./storage-observation";

const fixture = async () => {
  const f = await recordStorageFixture();
  await f.records.registerKinds({
    ...f.owner,
    kinds: { [artifactRecordKind]: {}, [artifactDocumentKind]: { text: ["/text"] } },
  });
  const storageRoot = join(f.root, "bytes");
  const projectWork = createProjectWork();
  const recordProjections = createRecordProjectionStore({ metadata: f.local.projections, storageRoot, projectWork });
  const mount = (repo = "one") =>
    createSharedArtifactMount(
      {
        extensionApiMode: recordsExtensionApi,
        recordsService: f.records,
        recordProjections,
        assetTransferService: createRecordAssetTransferService({ records: f.records, storageRoot, projectWork }),
      },
      {
        projectId: f.owner.projectId,
        extensionId: f.owner.ownerId,
        repoRoot: join(f.root, repo),
        name: "files",
        mountPath: "docs",
      },
    );
  return {
    ...f,
    mount,
    close: async () => {
      await recordProjections.close();
      await f.close();
    },
  };
};
test("SQLite artifact mounts keep bytes in storage and reconcile two worktrees after restarting Records", async () => {
  const f = await fixture();
  try {
    const first = f.mount();
    const other = f.mount("two");
    const large = "📝".repeat(340000);
    await first.writeText("reports/a.md", large);
    expect((await first.list())[0]?.size).toBe(1360000);
    expect(await first.listDirs()).toContain("reports");
    expect(await other.readText("reports/a.md")).toBe(large);
    const external = join(first.root, "reports/a.md");
    await writeFile(external, "external");
    await f.reopen();
    expect(await f.mount().readText("reports/a.md")).toBe("external");
    expect(await f.mount("two").readText("reports/a.md")).toBe("external");
    await f.mount("two").delete("reports");
    expect(await f.mount().exists("reports/a.md")).toBe(false);
    await expect(readFile(external)).rejects.toMatchObject({ code: "ENOENT" });
    const bytes = new Uint8Array([0, 255, 1]);
    await f.mount().writeBytes("reports/a.md", bytes);
    expect(await f.mount("two").readBytes("reports/a.md")).toEqual(bytes);
    await rm(external);
    await f.mount().refresh();
    expect(await f.mount("two").list()).toHaveLength(0);
  } finally {
    await f.close();
  }
});
test("SQLite artifact mounts retain a competing external edit without overwriting shared bytes", async () => {
  const f = await fixture();
  try {
    const a = f.mount(),
      b = f.mount("two");
    await a.writeText("item", "first");
    expect(await b.readText("item")).toBe("first");
    await a.updateText("item", "second");
    await writeFile(join(b.root, "item"), "competing");
    await expect(b.refresh()).rejects.toThrow("changed");
    expect(await readFile(join(b.root, "item"), "utf8")).toBe("competing");
    expect(await a.readText("item")).toBe("second");
  } finally {
    await f.close();
  }
});

test("the mounted artifact command keeps the published read model declaration admitted", async () => {
  const f = await recordRuntimeFixture();
  try {
    f.source.definition.artifactMounts = [
      { id: "docs", ref: { kind: "artifact-mount", id: "docs" }, path: "docs", label: "Documents" },
    ];
    const snapshot = await f.catalog.get("p");
    const proof = await f.catalog.recordModelDeclarations.capture(f.owner);
    try {
      const api = createArtifactsApi(
        async () => f.source.packagePath,
        {
          projectId: "p",
          extensionId: f.owner.ownerId,
          name: "planner",
          artifactMounts: snapshot.runtime.artifactMounts,
          onWrite: () => {},
        },
        {
          extensionApiMode: recordsExtensionApi,
          recordsService: f.records,
          recordProjections: f.recordProjections,
          assetTransferService: {
            ...createRecordAssetTransferService({ records: f.records, storageRoot: f.storageRoot }),
            ...f.extensionAssets,
          },
        },
      );
      await api.mount("docs").writeText("one", "through command");
      expect(await api.mount("docs").readText("one")).toBe("through command");
      expect(() => f.catalog.recordModelDeclarations.checkAdmitted!(f.owner, proof.revision)).not.toThrow();
    } finally {
      await proof.close();
    }
  } finally {
    await f.close();
  }
});

test("independent disk and shared changes in the same artifact directory both survive", async () => {
  const f = await fixture();
  try {
    const first = f.mount();
    const other = f.mount("two");
    await first.writeText("folder/a", "a");
    await other.refresh();
    await first.writeText("folder/b", "b");
    await writeFile(join(other.root, "folder/a"), "external");
    await other.refresh();
    expect(await first.readText("folder/a")).toBe("external");
    expect(await other.readText("folder/b")).toBe("b");
  } finally {
    await f.close();
  }
});

test("a mounted editor projects complete text, preserves competing disk bytes and cannot reopen a deleted lifetime", async () => {
  const f = await fixture();
  try {
    const a = f.mount(),
      b = f.mount("two");
    const records = f.records.forOwner(f.owner);
    const file = fileRecordId("docs/note.md");
    const bind = (text: string) => bindArtifactDocument(records, file, "note", text);
    await a.writeText("note.md", "original");
    await expect(bind("orig")).rejects.toThrow("complete");
    const id = await bind("original");
    await a.refresh();
    expect(await b.readText("note.md")).toBe("original");
    const large = "📝".repeat(340000);
    const update = async (text: string) => {
      const doc = await records.get(id);
      await records.commit({
        operationId: records.ids.create(),
        edits: [{ id, kind: artifactDocumentKind, replace: { ...doc!.value, text } }],
      });
    };
    await update(large);
    await a.refresh();
    expect(await readFile(join(a.root, "note.md"), "utf8")).toBe(large);
    expect((await a.list())[0]?.size).toBe(1360000);
    expect(await b.readText("note.md")).toBe(large);
    expect(await bind(large)).toBe(id);
    await writeFile(join(a.root, "note.md"), "external");
    await a.refresh();
    expect((await records.get(id))?.value.text).toBe("external");
    expect(await b.readText("note.md")).toBe("external");
    await writeFile(join(b.root, "note.md"), "mine");
    await update("theirs");
    await expect(b.refresh()).rejects.toThrow("changed");
    expect(await readFile(join(b.root, "note.md"), "utf8")).toBe("mine");
    expect(await a.readText("note.md")).toBe("theirs");
    await a.delete("note.md");
    expect(await records.get(id)).toBeUndefined();
    await a.writeText("note.md", "original");
    expect(await bind("original")).not.toBe(id);
  } finally {
    await f.close();
  }
});

test("batched SQLite path reads preserve absent, live and cleared slots across a page boundary", async () => {
  const f = await fixture();
  try {
    const mount = f.mount();
    await mount.writeText("one.md", "one");
    await mount.writeText("two.md", "two");
    await mount.delete("two.md");
    const { records } = await openRecordArtifacts(f.records, f.owner, async () => {
      throw new Error("unexpected asset read");
    });
    const paths = [
      ...Array.from({ length: 99 }, (_, i) => fileRecordId(`docs/missing-${i}`)),
      fileRecordId("docs/one.md"),
      fileRecordId("docs/two.md"),
    ];
    const rows = await records.readMany!(paths);
    expect(rows.map((row) => row.recordId)).toEqual(paths);
    expect(rows[0]?.exists).toBe(false);
    expect(rows[99]).toEqual(await records.read(paths[99]!));
    expect(rows[99]?.asset).toBeTruthy();
    expect(rows[100]?.deleted).toBe(true);
  } finally {
    await f.close();
  }
});

test("a delayed text provider cannot write an earlier projection over a concurrent editor", async () => {
  const f = await fixture();
  try {
    const mount = f.mount();
    const records = f.records.forOwner(f.owner);
    await mount.writeText("note.md", "first");
    const id = await bindArtifactDocument(records, fileRecordId("docs/note.md"), "note", "first");
    const projected = await withStorageObservation({}, () => mount.readText("note.md"));
    const file = fileRecordId("docs/note.md");
    const initial = await records.get(file);
    await withStorageObservation(projected.versions, () => mount.writeText("note.md", projected.value));
    expect((await records.get(file))?.value).toEqual(initial?.value);
    const row = await records.get(id);
    await records.commit({
      operationId: records.ids.create(),
      edits: [{ id, kind: artifactDocumentKind, replace: { ...row!.value, text: "first and second" } }],
    });
    // The provider may read again before writing a derived title. That read must not advance its guard.
    await expect(
      withStorageObservation(projected.versions, async () => {
        expect(await mount.readText("note.md")).toBe("first and second");
        await mount.updateText("note.md", projected.value);
      }),
    ).rejects.toMatchObject({ name: "StorageRevisionChangedError" });
    expect((await records.get(id))?.value.text).toBe("first and second");
    expect(await readFile(join(mount.root, "note.md"), "utf8")).toBe("first and second");
    const fresh = await withStorageObservation({}, () => mount.readText("note.md"));
    await withStorageObservation(fresh.versions, () => mount.writeText("note.md", `title: ${fresh.value}`));
    expect((await records.get(id))?.value.text).toBe("title: first and second");
  } finally {
    await f.close();
  }
});
