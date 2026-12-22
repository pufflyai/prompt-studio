import { dirname, join, posix, resolve } from "node:path";
import { canonicalExtensionId, historicalExtensionId } from "pst-api-contracts/extension-host";
import type { ArtifactMount } from "pst-api-contracts/extension-kernel";
import {
  type ArtifactMountWriteObserver,
  createFileMount,
  createSafeFileRoot,
  normalizeMountRelativePath,
  resolveArtifactMountRoot,
} from "pst-extensions";
import { nativeTextAssetKey } from "pst-sync/records";
import type { StorageGroup } from "pst-sync-contracts";
import { createRecordAssets } from "../../features/extensions/command-environment/record-assets";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { PublicationUpdateRequiredError } from "../../features/extensions/publication/types";
import { legacyStorage } from "../../features/legacy-storage";
import { assertArtifactBoundary, canLookupArtifactPath } from "./artifact-path";
import { type ArtifactStorage, openRecordArtifacts } from "./artifact-storage";
import { artifactTreeReader } from "./artifact-tree-reader";
import { createFileProjectionIO, sameFile } from "./file-io";
import { createFileReconciler } from "./file-reconciliation";
import { artifactProjectionKey, fileProjection, serializeFiles } from "./file-state";
import { createFileTree, type FileNode, fileRecordId, within } from "./file-tree";
import { recordFileProjection } from "./record-file-projection";
import { withoutStorageObservation } from "./storage-observation";

type FileDeps = Partial<
  Pick<ExtensionsRouteDeps, "extensionApiMode" | "recordsService" | "recordProjections" | "extensionStorageService">
> & {
  assetTransferService: Pick<
    ExtensionsRouteDeps["assetTransferService"],
    "read" | "verifyComplete" | "get" | "receive" | "stage"
  >;
};
const missing = (path: string) => Object.assign(new Error(`Artifact not found: ${path}`), { code: "ENOENT" });

const canReconcile = async (assertWritable?: () => Promise<void>) => {
  try {
    await assertWritable?.();
    return true;
  } catch (error) {
    if (!(error instanceof PublicationUpdateRequiredError)) throw error;
    return false;
  }
};

const openArtifactStorage = async (
  input: {
    assertWritable?: () => Promise<void>;
    open: () => Promise<ArtifactStorage>;
    unchanged?: (path: string) => Promise<ArtifactStorage | undefined>;
    reconcile: (path?: string) => Promise<ArtifactStorage>;
  },
  target?: string,
) => {
  if (!(await canReconcile(input.assertWritable))) return input.open();
  const storage = target === undefined ? undefined : await input.unchanged?.(target);
  return storage ?? withoutStorageObservation(() => input.reconcile(target));
};

// Whether every path still matches its last import on disk and in storage. A report without paths
// stands for an unknown change, so it never matches.
const matchesImport = async (key: string, paths: string[], unchanged: (path: string) => Promise<unknown>) =>
  paths.length > 0 &&
  (await serializeFiles(key, () => Promise.all(paths.map(unchanged))).then(
    (states) => states.every(Boolean),
    () => false,
  ));

const readUtf8 = async (source: Promise<Blob | ReadableStream<Uint8Array>>) =>
  new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await new Response(await source).arrayBuffer());

const mountBackend = (
  deps: FileDeps,
  owner: { workbenchId: string; extensionId: string },
  key: string,
  root: string,
  signal?: AbortSignal,
) => {
  if (deps.extensionApiMode?.storage === "records") {
    const { recordsService, recordProjections } = deps;
    if (!recordsService || !recordProjections) throw new Error("Missing Records artifact services");
    const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId), signal };
    return {
      backend: undefined,
      projection: recordFileProjection(recordProjections, scope, root, signal),
      open: () =>
        openRecordArtifacts(recordsService, scope, async (asset) =>
          new Response(await deps.assetTransferService.read(owner, asset, signal)).arrayBuffer(),
        ),
    };
  }
  const backend = legacyStorage(deps);
  return {
    backend,
    projection: fileProjection(key, backend.fileProjections),
    open: () => backend.open({ owner, assets: createRecordAssets(deps.assetTransferService, owner, signal) }),
  };
};

const readPathEntries = ({ records }: ArtifactStorage, paths: string[]) => {
  const ids = paths.map(fileRecordId);
  return records.readMany ? records.readMany(ids) : Promise.all(ids.map((id) => records.read(id)));
};

const createImportCheck = (input: {
  assertBoundary: (path: string) => Promise<void>;
  prefix: string;
  tree: ReturnType<typeof createFileTree>;
  open: () => Promise<ArtifactStorage>;
  projection: ReturnType<typeof fileProjection>;
  io: ReturnType<typeof createFileProjectionIO>;
}) => {
  const { assertBoundary, prefix, tree, open, projection, io } = input;
  // A point read can reuse its projection when both the journal and local bytes still match.
  // Recheck ancestors and the real-path boundary each time; remote edits and deletes fall back
  // to reconciliation, as do external filesystem edits and cold reads.
  return async (path: string, source: "read" | "watch" = "read") => {
    await assertBoundary(posix.relative(prefix, path));
    const paths = [...tree.ancestors(path), path];
    const storage = await open();
    const state = await projection.read(paths);
    if (paths.some((current) => !state[current]?.node)) return;
    const records = await readPathEntries(storage, paths);
    for (const [index, current] of paths.entries()) {
      const previous = state[current];
      // A reported directory can have different children even when its kind matches.
      if (!previous?.node || (source === "watch" && current === path && previous.node.kind === "directory")) return;
      const record = records[index];
      if (!record.exists || record.deleted || record.revision !== previous.revision) return;
      const disk = await io.source(current);
      if (!disk || !sameFile(disk, { kind: previous.node.kind, hash: previous.hash })) return;
    }
    return { storage, records };
  };
};

export const createSharedArtifactMount = (
  deps: FileDeps,
  input: {
    projectId: string;
    extensionId: string;
    repoRoot: string;
    name: string;
    mountPath: string;
    mountPaths?: string[];
    signal?: AbortSignal;
    onWrite?: ArtifactMountWriteObserver;
    assertWritable?: () => Promise<void>;
    resolveWriteRoot?: () => Promise<string>;
  },
) => {
  const owner = { workbenchId: input.projectId, extensionId: input.extensionId };
  const prefix = normalizeMountRelativePath(input.mountPath);
  const roots = input.mountPaths ?? [prefix];
  const tree = createFileTree(roots);
  const root = resolveArtifactMountRoot(input);
  const boundary = createSafeFileRoot(root);
  const assertBoundary = (path: string) => assertArtifactBoundary(boundary, path);
  const packageRoot = root.slice(0, -prefix.length - 1);
  const key = artifactProjectionKey(owner, input.repoRoot);
  const { backend, projection, open } = mountBackend(deps, owner, key, packageRoot, input.signal);
  const assets = deps.assetTransferService;
  const fullPath = (path: string) => posix.join(prefix, normalizeMountRelativePath(path));
  const io = createFileProjectionIO({
    ...input,
    root: packageRoot,
    packageRoot,
    roots,
    owner,
    assets,
    beforeWrite: async () => {
      if (input.resolveWriteRoot && resolve(await input.resolveWriteRoot()) !== resolve(input.repoRoot))
        throw new Error("Workspace changed while applying artifact files. Retry the operation.");
    },
  });
  const reconcile = createFileReconciler({
    owner,
    storageService: backend,
    roots,
    tree,
    local: createFileMount(packageRoot, input.signal),
    io,
    assets,
    projection,
    open,
    signal: input.signal,
    assertWritable: input.assertWritable,
  });
  const pointTree = async (storage: ArtifactStorage, target: string) =>
    tree.active(await readPathEntries(storage, [...tree.ancestors(target), target]));
  const pointFile = async (storage: ArtifactStorage, target: string) => {
    await assertBoundary(posix.relative(prefix, target));
    const entry = (await pointTree(storage, target)).live.get(target);
    return entry?.node.kind === "file" ? { record: entry.record, node: entry.node } : undefined;
  };
  const unchanged = createImportCheck({ assertBoundary, prefix, tree, open, projection, io });
  const guarded = { assertWritable: input.assertWritable, open, reconcile };
  const mountStorage = { ...guarded, unchanged: async (path: string) => (await unchanged(path))?.storage };
  // Only reconciliation can write during a point read. Use the records just checked
  // inside this serialized operation, without retaining anything across calls.
  const readPoint = async (target: string) => {
    let match: Awaited<ReturnType<typeof unchanged>>;
    try {
      match = await unchanged(target);
    } catch (error) {
      // A stale publication can still use shared records if its local copy is unreadable.
      if (await canReconcile(input.assertWritable)) throw error;
      await assertBoundary(posix.relative(prefix, target));
      return (await pointTree(await open(), target)).live.get(target);
    }
    if (match) return tree.active(match.records).live.get(target);
    const storage = await openArtifactStorage(guarded, target);
    return (await pointTree(storage, target)).live.get(target);
  };
  const run = <T>(action: (storage: ArtifactStorage) => Promise<T>, target?: string) =>
    serializeFiles(key, () => openArtifactStorage(mountStorage, target).then(action));
  const write = (path: string, value: Blob, update: boolean) =>
    run(async (storage) => {
      const target = fullPath(path);
      tree.assertWritable(target);
      await assertBoundary(path);
      const { live } = await pointTree(storage, target);
      const before = await storage.records.read(fileRecordId(target));
      if (live.get(target)?.node.kind === "directory") throw new Error(`Artifact is a directory: ${path}`);
      if (update && !live.has(target)) throw missing(path);
      const nodes = new Map([...live].map(([path, entry]) => [path, entry.node]));
      const edits: StorageGroup["edits"] = [];
      for (const parent of tree.ancestors(target)) {
        const existing = nodes.get(parent);
        if (existing?.kind === "file") throw new Error(`Artifact parent is not a directory: ${parent}`);
        const node: FileNode = existing ?? {
          path: parent,
          kind: "directory",
          id: crypto.randomUUID(),
          parent: tree.parentId(parent, nodes),
        };
        nodes.set(parent, node);
        const record = await storage.records.read(fileRecordId(parent));
        edits.push({
          recordId: record.recordId,
          expectedRevision: record.revision,
          replace: node,
          asset: null,
          ...(!existing && { deleted: false }),
        });
      }
      if (storage.records.writeTextAsset && nativeTextAssetKey(before)) {
        await input.assertWritable?.();
        await storage.records.writeTextAsset({
          recordId: before.recordId,
          content: await value.text(),
          replace: before.value,
        });
        await withoutStorageObservation(() => reconcile(target));
        return;
      }
      const asset = await assets.stage(owner, crypto.randomUUID(), value, input.signal);
      edits.push({
        recordId: before.recordId,
        expectedRevision: before.revision,
        replace: {
          path: target,
          kind: "file" as const,
          parent: tree.parentId(target, nodes),
          updatedAt: new Date().toISOString(),
        },
        asset,
        deleted: false,
      });
      await input.assertWritable?.();
      await storage.records.commit({ operationId: crypto.randomUUID(), edits });
      await withoutStorageObservation(() => reconcile(target));
    }, fullPath(path));
  const read = (path: string) =>
    serializeFiles(key, async () => {
      const entry = await readPoint(fullPath(path));
      await assertBoundary(path);
      if (entry?.node.kind !== "file" || !entry.record.asset) throw missing(path);
      if (entry.record.document) return new Blob([entry.record.document.text]);
      const key = nativeTextAssetKey(entry.record);
      if (backend && key) return new Blob([await backend.openNativeTextDocument({ owner, fileId: key }).read()]);
      return assets.read(owner, entry.record.asset, input.signal);
    });
  const api: ArtifactMount = {
    exists: (path) =>
      serializeFiles(key, async () => {
        const target = fullPath(path);
        const entry = await readPoint(target);
        return target === prefix || !!entry;
      }),
    readText: async (path) => readUtf8(read(path)),
    readBytes: async (path) => new Uint8Array(await new Response(await read(path)).arrayBuffer()),
    writeText: (path, value) => write(path, new Blob([value], { type: "text/plain" }), false),
    updateText: (path, value) => write(path, new Blob([value], { type: "text/plain" }), true),
    writeBytes: (path, value) => write(path, new Blob([new Uint8Array(value)]), false),
    list: (pattern) => run(async (storage) => artifactTreeReader(storage, prefix, roots).list(pattern)),
    listDirs: (path = "") =>
      run(async (storage) => artifactTreeReader(storage, prefix, roots).listDirs(fullPath(path))),
    delete: (path) =>
      run(async (storage) => {
        const target = fullPath(path);
        tree.assertDeletable(target);
        await assertBoundary(path);
        const entries = [...tree.active(await storage.records.list('["artifact-file",')).live.values()].filter(
          ({ node }) => within(node.path, target),
        );
        if (!entries.length) throw missing(path);
        await input.assertWritable?.();
        await storage.records.commit({
          operationId: crypto.randomUUID(),
          edits: entries.map(({ record }) => ({
            recordId: record.recordId,
            expectedRevision: record.revision,
            deleted: true,
            asset: null,
          })),
        });
        await withoutStorageObservation(reconcile);
      }),
  };
  return {
    ...api,
    root,
    statFile(path: string) {
      const target = fullPath(path);
      const name = posix.relative(prefix, target);
      return serializeFiles(key, async () => {
        if (
          !(await canLookupArtifactPath(
            packageRoot,
            root,
            name,
            async () => (await pointTree(await open(), target)).live.get(target)?.node.kind === "file",
          ))
        )
          return;
        const entry = await pointFile(await openArtifactStorage(mountStorage, target), target);
        if (!entry) return;
        const size = entry.record.document?.byteLength ?? entry.record.asset?.byteLength;
        return { path: name, size, updatedAt: entry.node.updatedAt };
      });
    },
    refresh: () => run(async () => {}),
    matchesImport: (paths: string[]) => matchesImport(key, paths.map(fullPath), (path) => unchanged(path, "watch")),
    async refreshText(documentKey: string) {
      if (!backend) return;
      const copies = await backend.nativeFileProjections.copies({ owner, documentKey });
      for (const copy of copies) {
        if (!copy.startsWith('["artifact-file",')) continue;
        const [, savedRoot, path] = JSON.parse(copy) as [string, string, string];
        if (savedRoot === join(dirname(packageRoot), historicalExtensionId(owner.extensionId)) && within(path, prefix))
          await run(async () => {}, path);
      }
    },
  };
};
