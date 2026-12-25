import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordSource, stageSqliteCore } from "pst-db";
import { extensionFilesPath, normalizeMountRelativePath } from "pst-extensions";
import { initialRecordRevision, readOrderedObservation } from "pst-sync/records";
import type { Store } from "pstdio-records";
import {
  encodeProjectionCheckpoint,
  projectionDigest,
  recordProjectionId,
} from "../record-storage/projection-checkpoint";
import { createProjectionFiles } from "../record-storage/projection-files";
import { kindName, recordId, requestHash } from "../records/identity";
import {
  artifactDocumentKind,
  artifactRecordKind,
  artifactRecordRevision,
  artifactTextDigest,
  fileValue,
} from "../shared-files/artifact-storage";
import { artifactProjectionKey } from "../shared-files/file-state";
import { fileRecordId, isLocalOnlyPath } from "../shared-files/file-tree";
import { artifactProjectionGeneration } from "../shared-files/record-file-projection";
import type { CoreMapping } from "./core-owner";
import type { RecordPlan } from "./record-stage";

type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
type Row =
  ReturnType<LegacyRecordSource["projections"]> extends AsyncGenerator<infer R>
    ? Extract<R, { type: "artifact" }>
    : never;
const checkPath = (path: string, id: string) => {
  if (!path || normalizeMountRelativePath(path) !== path || isLocalOnlyPath(path) || fileRecordId(path) !== id)
    throw new Error("Invalid legacy artifact path");
};

export const artifactMapping = (id: string, kind: string, key: string, documentKey?: string): CoreMapping => {
  const [, path] = JSON.parse(key);
  checkPath(path, key);
  return {
    id,
    kind,
    immutable: false,
    value(raw, deleted) {
      const { $asset, ...node } = raw;
      const bytes = $asset ? { $asset } : null;
      const mapped = fileValue.parse({
        node: deleted ? null : node,
        ...(!deleted && documentKey ? { documentId: `document:${documentKey}` } : {}),
        bytes,
        change: `legacy:${requestHash([id, deleted, raw])}`,
      });
      if ((mapped.node && mapped.node.path !== path) || (mapped.node?.kind === "file") !== Boolean(bytes))
        throw new Error("Invalid legacy artifact bytes");
      return mapped;
    },
  };
};

// Released projections contain only a digest of the original workspace and owner.
// Reconstruct it solely from the same project's verified local workspace rows.
export const createArtifactProjectionImport = (target: Target, plan: RecordPlan, store: Store) => {
  const { projectId } = plan;
  const files = createProjectionFiles(plan.storageRoot);
  const roots = new Map<string, string>();
  const rootFor = (ownerId: string, key: string) => {
    const prior = roots.get(`${ownerId}:${key}`);
    if (prior) return prior;
    const rows = target.sqlite
      .query<{ root_path: string }, [string]>(
        "SELECT DISTINCT root_path FROM workspaces WHERE project_id=? AND execution_kind='local' AND root_path IS NOT NULL",
      )
      .all(projectId);
    const matches = rows.filter(
      ({ root_path }) =>
        resolve(root_path) === root_path &&
        projectionDigest(artifactProjectionKey({ workbenchId: projectId, extensionId: ownerId }, root_path)) === key,
    );
    if (matches.length !== 1) throw new Error("Cannot identify the legacy artifact workspace");
    const root = resolve(matches[0]!.root_path, extensionFilesPath({ extensionId: ownerId, name: ownerId }));
    roots.set(`${ownerId}:${key}`, root);
    return root;
  };
  const boundHash = (ownerId: string, id: string, itemId: string) => {
    const document = store.get(recordId(ownerId, id));
    if (
      !document ||
      document.vdeleted ||
      document.kind !== kindName(ownerId, artifactDocumentKind) ||
      document.val.file !== itemId ||
      typeof document.val.text !== "string"
    )
      throw new Error("Missing legacy mounted text");
    return artifactTextDigest(document.val.text);
  };
  const revisionFor = (ownerId: string, itemId: string, state: NonNullable<Row["state"]>) => {
    const record = store.get(recordId(ownerId, itemId));
    // A negative point lookup journals an absent path even before a shared item exists.
    if (!record && state.node === null && state.hash === null && !readOrderedObservation(state.revision).exists)
      return initialRecordRevision();
    if (!record || record.vdeleted || record.kind !== kindName(ownerId, artifactRecordKind))
      throw new Error("Missing legacy artifact record");
    const value = fileValue.parse(record.val);
    const digest = value.documentId ? boundHash(ownerId, value.documentId, itemId) : undefined;
    const matches =
      isDeepStrictEqual(value.node, state.node) && (digest ?? value.bytes?.$asset.sha256 ?? null) === state.hash;
    return matches ? artifactRecordRevision(itemId, record.val, digest) : `previous:${requestHash(state)}`;
  };
  return async (row: Row, writing: boolean) => {
    const owner = plan.owners.find((o) => o.id === row.ownerId);
    if (!owner) throw new Error("Missing legacy artifact owner");
    const ownerId = canonicalExtensionId(owner.extensionId);
    const root = rootFor(ownerId, row.root);
    if (row.path === "") return;
    const { path, state } = row;
    const itemId = fileRecordId(path);
    checkPath(path, itemId);
    if (!state || (state.node && state.node.path !== path) || (state.node?.kind === "file") !== Boolean(state.hash))
      throw new Error("Invalid legacy artifact baseline");
    const address = { owner: { projectId, ownerId }, itemId, textPath: "/node", path, root };
    const encoded = encodeProjectionCheckpoint(address, {
      generation: artifactProjectionGeneration,
      revision: revisionFor(ownerId, itemId, state),
      contentSha256: state.hash,
      state: state.node ? Buffer.from(JSON.stringify(state.node)) : null,
    });
    if (writing) await files.write(address, encoded);
    await files.read(address, encoded.sha256);
    return {
      project_id: projectId,
      item_id: recordProjectionId(address),
      root,
      path,
      baseline_sha256: encoded.sha256,
      pending_sha256: null,
    };
  };
};
