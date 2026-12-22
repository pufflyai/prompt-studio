import { canonicalJson } from "pst-sync-contracts";
import { apiLogger } from "../../../lib/logger";
import type { ExtensionsRouteDeps } from "../deps";
import { activatePublishedSet } from "./activate";
import { openPublishedCatalog, publishedEntries } from "./catalog";
import { listPublishedChoices, readPublishedChoice, readPublishedPackage } from "./catalog-access";
import { PublicationChangedError } from "./types";

type CatalogChange =
  | { kind: "enabled"; extensionId: string; expectedRevision: string; enabled: boolean }
  | { kind: "rollback"; extensionId: string; expectedRevision: string; revision: string };
type Catalog = Awaited<ReturnType<typeof openPublishedCatalog>>;

class SharedSetChanged extends Error {}
// Each retry starts after a newer shared choice; a few cover choices that land while this one waits.
const sharedSetAttempts = 3;

/**
 * Runs the shared set on this device. The set is read before this waits its turn to activate, so it
 * is checked again right before switching: a newer shared choice is never undone by an older read.
 */
const followSharedSet = async (deps: ExtensionsRouteDeps, projectId: string, catalog: Catalog) => {
  const current = async () => canonicalJson(publishedEntries(await listPublishedChoices(catalog)));
  for (let attempt = 0; attempt < sharedSetAttempts; attempt++) {
    const entries = publishedEntries(await listPublishedChoices(catalog));
    try {
      await activatePublishedSet(deps, projectId, entries, undefined, false, async () => {
        if ((await current()) !== canonicalJson(entries)) throw new SharedSetChanged();
      });
      return;
    } catch (error) {
      if (!(error instanceof SharedSetChanged)) throw error;
    }
  }
  throw new Error(`The shared extension set kept changing after ${sharedSetAttempts} attempts`);
};

const proposedEntry = async (catalog: Catalog, input: CatalogChange) => {
  const selected = await readPublishedChoice(catalog, input.extensionId);
  if (selected.revision !== input.expectedRevision) throw new PublicationChangedError();
  // The raw selection keeps its enabled flag when its package is missing, so a rollback can repair it.
  const selection = selected.selector;
  if (selected.removed || !selection) throw new Error("Extension is not published");
  const revision = input.kind === "rollback" ? input.revision : selection.revision;
  const enabled = input.kind === "enabled" ? input.enabled : selection.enabled;
  const pkg = await readPublishedPackage(catalog, revision);
  if (!pkg) throw new Error(`The published package ${revision} is unavailable`);
  if (pkg.metadata.extensionId !== input.extensionId) throw new Error("Package belongs to another extension");
  return { publication: { ...pkg.metadata, revision, enabled }, asset: pkg.asset };
};

/** This device runs the changed set before sharing it, so other devices never get a set it refused. */
export const changePublishedCatalog = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  input: CatalogChange,
  signal?: AbortSignal,
) => {
  const catalog = await openPublishedCatalog(deps, projectId, signal);
  await catalog.requireWrite([input.extensionId]);
  const proposed = await proposedEntry(catalog, input);
  const decision = (await catalog.readPolicy()).find((row) => row.extensionId === input.extensionId);
  if (decision) Object.assign(proposed.publication, { teamPolicyRevision: decision.selectionId });
  const others = (await listPublishedChoices(catalog)).filter((record) => record.extensionId !== input.extensionId);
  await activatePublishedSet(deps, projectId, [...publishedEntries(others), proposed], signal, false, async () => {
    if ((await readPublishedChoice(catalog, input.extensionId)).revision !== input.expectedRevision)
      throw new PublicationChangedError();
  });
  try {
    if (catalog.storage === "records")
      return input.kind === "enabled"
        ? await catalog.setEnabled(input.extensionId, input.enabled, { expectedRevision: input.expectedRevision })
        : await catalog.rollback(input.extensionId, input.revision, { expectedRevision: input.expectedRevision });
    return await catalog.change(input.extensionId, input.expectedRevision, ({ records }) =>
      records.commit({
        operationId: crypto.randomUUID(),
        edits: [
          {
            recordId: input.extensionId,
            expectedRevision: input.expectedRevision,
            replace: { revision: proposed.publication.revision, enabled: proposed.publication.enabled },
          },
        ],
      }),
    );
  } catch (error) {
    // Activation needs the database, so it cannot run inside the catalog lock. When the shared save loses,
    // this device returns to the shared set itself, because a local project has no sync to repair it.
    // The caller still gets the conflict, even when returning to the shared set fails.
    await followSharedSet(deps, projectId, catalog).catch((recovery) =>
      apiLogger.error(
        { event: "extension.publication.recovery_failed", projectId, extensionId: input.extensionId, err: recovery },
        "This device could not return to the shared extension set",
      ),
    );
    throw error;
  }
};

/** Shares an enabled state that this device already applied to its own copy. */
export const shareEnabledChoice = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  extensionId: string,
  enabled: boolean,
) => {
  const catalog = await openPublishedCatalog(deps, projectId);
  if (!(await readPublishedChoice(catalog, extensionId)).publication) return;
  if (catalog.storage === "records") {
    await catalog.setEnabled(extensionId, enabled);
    return;
  }
  // The local choice does not depend on an observed revision, so it applies on top of the latest selection.
  await catalog.change(extensionId, undefined, async ({ read, records }) => {
    const current = await read(extensionId);
    if (!current.value) return;
    await records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: extensionId,
          expectedRevision: current.revision,
          replace: { revision: current.value.revision, enabled },
        },
      ],
    });
  });
};

/** Deletes the shared selection and returns an undo that never overwrites a newer shared choice. */
export const removeSharedSelection = async (catalog: Catalog, extensionId: string) => {
  if (catalog.storage === "records") {
    const undo = await catalog.remove(extensionId);
    return async () => {
      if (undo) await catalog.restore(undo);
    };
  }
  const selection = await catalog.records.read(extensionId);
  if (!selection.exists || selection.deleted) return;
  const removed = await catalog.change(extensionId, undefined, async ({ records }) => {
    const current = await records.read(extensionId);
    if (!current.exists || current.deleted) return undefined;
    await records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: extensionId, deleted: true }] });
    return { value: current.value, revision: (await records.read(extensionId)).revision };
  });
  return async () => {
    if (!removed) return;
    // Recheck permission, then restore the exact selector under the same
    // owner lock. A new choice would stamp the current team's decision.
    await catalog.requireWrite([extensionId]);
    await catalog.records.transaction(async (records) => {
      const current = await records.read(extensionId);
      if (current.revision !== removed.revision) return;
      await records.commit({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: extensionId, expectedRevision: removed.revision, replace: removed.value, deleted: false }],
      });
    });
  };
};

export const adoptPublishedExtension = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  extensionId: string,
  signal: AbortSignal,
) => {
  const catalog = await openPublishedCatalog(deps, projectId);
  const accepted = await readPublishedChoice(catalog, extensionId);
  if (!accepted.asset || accepted.removed) throw new Error("Published package is unavailable");
  const entries = publishedEntries(await listPublishedChoices(catalog));
  const statuses = await activatePublishedSet(deps, projectId, entries, signal, extensionId);
  return { status: statuses[entries.findIndex((entry) => entry.publication.extensionId === extensionId)] };
};
