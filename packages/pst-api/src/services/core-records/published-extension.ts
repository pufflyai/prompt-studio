import type { AssetReference } from "pst-api-contracts";
import type { JsonObject, RecordEdit } from "pst-api-contracts/extension-kernel";
import type { TeamExtensionPolicy } from "pst-sync-contracts";
import {
  assertOrdinaryExtensionChoices,
  ordinaryPublicationAllowed,
} from "../../features/extensions/publication/team-policy";
import {
  type Publication,
  PublicationChangedError,
  publicationSchema,
} from "../../features/extensions/publication/types";
import {
  createPublishedExtensionReader,
  publishedExtensionId,
  publishedJson,
  publishedPackageId,
  publishedSelectionId,
} from "./published-extension-read";
import type {
  PublishedExtensionInput,
  PublishedExtensionUndo,
  PublishedSelectionOptions,
} from "./published-extension-types";

const selectionEdit = (id: string, value: JsonObject, policy: TeamExtensionPolicy[], removed = false): RecordEdit => {
  const decision = policy.find((row) => row.extensionId === id);
  return {
    id: publishedSelectionId(id),
    kind: "published-extension",
    replace: publishedJson({
      ...value,
      type: "selection",
      extensionId: id,
      removed,
      ...(decision && { teamPolicyRevision: decision.selectionId }),
    }),
  };
};

/** Explicit project catalog operations over immutable packages and reversible logical selectors. */
export const createCorePublishedExtensions = (input: PublishedExtensionInput) => {
  const owner = { projectId: input.projectId, ownerId: "core", signal: input.signal };
  const records = input.records.forOwner(owner);
  const assets = input.records.forAssets(owner);
  const reader = createPublishedExtensionReader(records, input.projectId);
  const readPolicy = async () => input.readPolicy();
  const requireWrite = async (ids: string[]) => {
    input.signal?.throwIfAborted();
    await input.authorizeWrite();
    const policy = await readPolicy();
    assertOrdinaryExtensionChoices(policy, ids);
    input.signal?.throwIfAborted();
    return policy;
  };
  const checkRevision = (actual: string, expected?: string) => {
    if (expected !== undefined && actual !== expected) throw new PublicationChangedError();
  };
  const save = async (observed: string, edits: RecordEdit[]) => {
    const outcome = await records.commit({ operationId: crypto.randomUUID(), edits, observed, conditional: true });
    if (outcome.state === "refused") throw new PublicationChangedError();
    return { ...outcome, status: "saved-locally" as const };
  };
  const read = async (id: string) => (await reader.read(id)).choice;
  const select = async (raw: Publication, asset: AssetReference, options: PublishedSelectionOptions = {}) => {
    const publication = publicationSchema.parse({ ...raw, extensionId: publishedExtensionId(raw.extensionId) });
    if (asset.sha256 !== publication.revision) throw new Error("Published package identity mismatch");
    const id = publication.extensionId;
    const replacement = options.replacement && {
      ...options.replacement,
      extensionId: publishedExtensionId(options.replacement.extensionId),
    };
    if (replacement?.extensionId === id) throw new Error("A replacement must retire a different extension.");
    const ids = [id, ...(replacement ? [replacement.extensionId] : [])];
    await requireWrite(ids);
    await assets.verifyComplete([asset]);
    await replacement?.beforeCommit?.();
    return input.serial("published-extensions", async () => {
      const policy = await requireWrite(ids);
      const current = await reader.read(id);
      checkRevision(current.choice.revision, options.expectedRevision);
      const previous = replacement && (await reader.read(replacement.extensionId));
      if (previous && replacement) checkRevision(previous.choice.revision, replacement.expectedRevision);
      const packageId = publishedPackageId(publication.revision);
      const packageRow = await records.get(packageId);
      const existing = await reader.packageFor(publication.revision);
      if (
        packageRow &&
        (!existing ||
          existing.metadata.extensionId !== id ||
          existing.metadata.version !== publication.version ||
          existing.asset.sha256 !== asset.sha256 ||
          existing.asset.byteLength !== asset.byteLength)
      )
        throw new Error("Published package identity mismatch");
      const edits: RecordEdit[] = [];
      if (!packageRow)
        edits.push({
          id: packageId,
          kind: "published-extension",
          replace: publishedJson({
            type: "package",
            extensionId: id,
            version: publication.version,
            asset: { $asset: asset },
          }),
        });
      edits.push(selectionEdit(id, { revision: publication.revision, enabled: publication.enabled }, policy));
      if (replacement) edits.push(selectionEdit(replacement.extensionId, previous?.row?.value ?? {}, policy, true));
      return save(current.at, edits);
    });
  };
  const change = (
    rawId: string,
    action: { enabled: boolean } | { revision: string },
    options: { expectedRevision?: string } = {},
  ) => {
    const id = publishedExtensionId(rawId);
    return input.serial("published-extensions", async () => {
      const policy = await requireWrite([id]);
      const current = await reader.read(id);
      checkRevision(current.choice.revision, options.expectedRevision);
      if (!current.choice.selector || current.choice.removed) throw new Error("Extension is not published");
      const revision = "revision" in action ? action.revision : current.choice.selector.revision;
      const enabled = "enabled" in action ? action.enabled : current.choice.selector.enabled;
      const pkg = await reader.packageFor(revision);
      if (!pkg) throw new Error(`The published package ${revision} is unavailable`);
      if (pkg.metadata.extensionId !== id) throw new Error("Package belongs to another extension");
      await assets.verifyComplete([pkg.asset]);
      return save(current.at, [selectionEdit(id, { revision, enabled }, policy)]);
    });
  };
  const remove = (rawId: string, options: { expectedRevision?: string } = {}) => {
    const id = publishedExtensionId(rawId);
    return input.serial("published-extensions", async () => {
      const policy = await requireWrite([id]);
      const current = await reader.read(id);
      checkRevision(current.choice.revision, options.expectedRevision);
      // An older removal is ignored after a team requirement ends. A new
      // explicit removal must carry the decision that is active now.
      if (!current.row || (current.choice.removed && ordinaryPublicationAllowed(policy, id, current.choice)))
        return undefined;
      await save(current.at, [selectionEdit(id, current.row.value, policy, true)]);
      const removed = await read(id);
      return {
        projectId: input.projectId,
        extensionId: id,
        removedRevision: removed.revision,
        previous: publishedJson(current.row.value),
      } satisfies PublishedExtensionUndo;
    });
  };
  const restore = async (undo: PublishedExtensionUndo) => {
    if (undo.projectId !== input.projectId) throw new Error("Published undo belongs to another project");
    const id = publishedExtensionId(undo.extensionId);
    return input.serial("published-extensions", async () => {
      await requireWrite([id]);
      const current = await reader.read(id);
      if (current.choice.revision !== undo.removedRevision || !current.choice.removed) return false;
      // An undo restores the prior decision. Stamping it with today's policy
      // would publish an old package again after the team released a newer one.
      await save(current.at, [{ id: publishedSelectionId(id), kind: "published-extension", replace: undo.previous }]);
      return true;
    });
  };
  return {
    assets,
    package: reader.packageFor,
    read,
    select,
    remove,
    restore,
    readPolicy,
    requireWrite,
    setEnabled: (id: string, enabled: boolean, options?: { expectedRevision?: string }) =>
      change(id, { enabled }, options),
    rollback: (id: string, revision: string, options?: { expectedRevision?: string }) =>
      change(id, { revision }, options),
    async list(options: { limit: number; after?: string }) {
      if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 200)
        throw new Error("Invalid published-extension page limit");
      const policy = await readPolicy();
      const page = await records.query({
        kind: "published-extension",
        where: { type: "selection", removed: false },
        orderBy: "extensionId",
        limit: options.limit,
        after: options.after,
      });
      const rows = await Promise.all(
        page.rows
          .filter(
            (row) =>
              typeof row.value.extensionId === "string" &&
              ordinaryPublicationAllowed(policy, row.value.extensionId, row.value),
          )
          .map((row) => reader.view(String(row.value.extensionId), row)),
      );
      return { rows, next: page.next };
    },
  };
};
