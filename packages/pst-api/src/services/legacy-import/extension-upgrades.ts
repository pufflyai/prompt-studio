import type { Database } from "bun:sqlite";
import { canonicalExtensionId, recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import {
  type ExtensionDiagnostic,
  loadExtensionPackage,
  normalizeExtensionSources,
  type PreparedExtensionRevision,
} from "pst-extensions";
import { runtimeRecordKinds } from "../records/kind-declarations";
import type { RecordInput } from "./record-stage";

type ExtensionUpgrade = {
  /** Exact destination selected by the installer, independent of the replacement's cache location. */
  installedSourcePath: string;
  preparedRevision: PreparedExtensionRevision;
};

// Inspect only installer-approved immutable revisions before opening the source
// database. A path from a legacy project must never cause a package to be run.
const inspectUpgrades = async (upgrades: readonly ExtensionUpgrade[]) => {
  const inspected = new Map<string, { extensionId: string; kinds: RecordKindDeclarations }>();
  for (const { installedSourcePath, preparedRevision } of upgrades) {
    if (!installedSourcePath || inspected.has(installedSourcePath))
      throw new Error("Duplicate or missing extension upgrade destination");
    if (preparedRevision.extensionApiMode?.storage !== "records")
      throw new Error("Extension upgrade requires a prepared Records revision");
    const diagnostics: ExtensionDiagnostic[] = [];
    const source = await loadExtensionPackage({ path: preparedRevision.packagePath }, diagnostics, {
      extensionApiMode: recordsExtensionApi,
      preparedRevision,
      immutableAssets: true,
      definitionOnly: true,
    });
    const runtime = normalizeExtensionSources(source ? [source] : [], diagnostics, { isolatedSource: true });
    const [extension] = runtime.extensions;
    if (
      runtime.diagnostics.some((d) => d.severity === "error") ||
      runtime.extensions.length !== 1 ||
      !extension?.recordStorage ||
      extension.id !== canonicalExtensionId(preparedRevision.manifest.id)
    )
      throw new Error("Invalid extension upgrade definition");
    const mounted = runtime.artifactMounts.some((mount) => mount.extensionId === extension.id);
    inspected.set(installedSourcePath, {
      extensionId: extension.id,
      kinds: runtimeRecordKinds(structuredClone(extension.recordStorage.kinds), mounted),
    });
  }
  return inspected;
};

type Binding = { source_path: string; extension_id: string; project_id: string; enabled: number };
const bindUpgrades = (db: Database, upgrades: Awaited<ReturnType<typeof inspectUpgrades>>) => {
  const declarations: { projectId: string; extensionId: string; kinds: RecordKindDeclarations }[] = [];
  const bindings = db
    .query<Binding, []>(`SELECT e.source_path, e.extension_id, p.project_id, p.enabled
      FROM extensions e JOIN project_extensions p ON p.extension_ref = e.id`)
    .all();
  const owners = new Set([...upgrades.values()].map(({ extensionId }) => extensionId));
  const byOwner = new Map<string, Binding[]>();
  const matched = new Set<string>();
  for (const row of bindings) {
    const owner = canonicalExtensionId(row.extension_id);
    const upgrade = upgrades.get(row.source_path);
    if (upgrade) {
      if (upgrade.extensionId !== owner) throw new Error("Extension upgrade owner mismatch");
      matched.add(row.source_path);
    }
    if (!owners.has(owner)) continue;
    const key = JSON.stringify([row.project_id, owner]);
    const group = byOwner.get(key) ?? [];
    group.push(row);
    byOwner.set(key, group);
  }
  if (matched.size !== upgrades.size) throw new Error("Extension upgrade destination is not installed in a project");
  for (const group of byOwner.values()) {
    // An older disabled install may still be attached after a reviewed switch.
    const enabled = group.filter((row) => row.enabled);
    const candidates = enabled.length ? enabled : group;
    const [row] = candidates;
    if (!row || candidates.length !== 1) throw new Error("Ambiguous extension upgrade for a project");
    const upgrade = upgrades.get(row.source_path);
    if (!upgrade) throw new Error("No prepared upgrade for the project's installed source");
    declarations.push({ projectId: row.project_id, ...upgrade });
  }
  return declarations;
};

export type ConversionInput = RecordInput & { extensionUpgrades?: readonly ExtensionUpgrade[] };

export const prepareUpgradeBindings = async (input?: ConversionInput) => {
  if (!input?.extensionUpgrades?.length) return () => input;
  if (input.declarations?.length)
    throw new Error("Use only prepared extension upgrades when resolving installed sources");
  const upgrades = await inspectUpgrades(input.extensionUpgrades);
  return (db: Database | null) => {
    if (!db) throw new Error("Missing staged extension registry");
    return { ...input, declarations: bindUpgrades(db, upgrades) };
  };
};
