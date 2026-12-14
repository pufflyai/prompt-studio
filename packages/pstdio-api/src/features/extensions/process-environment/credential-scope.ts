import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { parseProcessEnvironmentDeclaration, readAcceptedRevision } from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import type { ProcessEnvironmentGrant } from "./grant-file";
import type { ProcessEnvironmentSource } from "./permissions";

export const requestedNames = (source: ProcessEnvironmentSource) => {
  const declared = (source.manifest_json as { pstdio?: { processEnvironment?: unknown } } | null)?.pstdio
    ?.processEnvironment;
  return declared === undefined ? [] : (parseProcessEnvironmentDeclaration(declared).names ?? []);
};

// Reloading edited files may keep the database's registry ref. Only an accepted
// revision with matching installer provenance can inherit a saved credential.
export const verifiedOrigin = async (source: ProcessEnvironmentSource, releaseRegistry?: string) => {
  if (!releaseRegistry || source.source_kind !== "registry" || !source.source_hash) return;
  const release = parseRegistrySourceRef(source.source_ref);
  const registry = releaseRegistry.replace(/\/$/, "");
  if (!release || release.id !== source.extension_id || release.registry.replace(/\/$/, "") !== registry) return;
  const revision = await readAcceptedRevision(source.source_path);
  if (!revision || revision.sourceHash !== source.source_hash || revision.manifest.id !== source.extension_id) return;
  const install = revision.verifiedInstall;
  if (!install || install.sourcePath !== resolve(source.source_path) || install.ref !== source.source_ref) return;
  return digest([registry, source.extension_id, source.source_path]);
};

export type CheckedSource = ProcessEnvironmentSource & { origin?: string };

const digest = (parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

// A running command belongs to one installation, even when two copies have identical bytes.
export const processEnvironmentSourceIdentity = (source: ProcessEnvironmentSource) =>
  digest([source.source_path, source.source_hash, source.source_kind, source.source_ref]);

// An open Settings form must also observe the same verification result when it is saved.
export const approvalIdentity = (source: CheckedSource) =>
  digest([processEnvironmentSourceIdentity(source), source.origin, requestedNames(source).sort()]);

export const effectiveGrant = (source: CheckedSource, grant?: ProcessEnvironmentGrant) => {
  if (!grant) return;
  const scope = grant.credentialScope;
  if (grant.sourceIdentity === approvalIdentity(source)) return grant;
  // Older grants have no record of trusted origin. Never extend them to a new version.
  if (!scope && grant.sourceIdentity === digest([source.source_path, source.source_hash])) return grant;
  if (!scope?.origin || scope.origin !== source.origin || !grant.secretRefs) return;
  const requested = requestedNames(source);
  if (requested.length !== scope.requested.length || requested.some((name) => !scope.requested.includes(name))) return;
  // Permissions to inherit variables from the host remain tied to the exact build.
  const names = grant.names.filter((name) => Object.hasOwn(grant.secretRefs!, name) && requested.includes(name));
  if (names.length) return { ...grant, names };
};

// A Settings save edits only the supplied fields. Explicit permission reviews
// may retain selected values at the same verified origin after names change.
export const prepareGrant = (
  source: CheckedSource,
  previous: ProcessEnvironmentGrant | undefined,
  next: ProcessEnvironmentGrant,
  values: Record<string, string>,
) => {
  const current = effectiveGrant(source, previous);
  if (current && Object.keys(values).length) next.names = [...new Set([...current.names, ...next.names])];
  const scope = previous?.credentialScope;
  const reusable = current || (scope?.origin && scope.origin === source.origin ? previous : undefined);
  const retained = Object.entries(reusable?.secretRefs ?? {}).filter(
    ([name]) => next.names.includes(name) && !Object.hasOwn(values, name),
  );
  if (retained.length) next.secretRefs = Object.fromEntries(retained);
  if (!next.secretRefs && !Object.keys(values).length) return;
  // Don't promote a legacy credential without verified provenance on a partial edit.
  const origin = next.secretRefs ? scope?.origin : source.origin;
  next.credentialScope = {
    origin: origin ?? null,
    requested: requestedNames(source),
    accountSource:
      next.secretRefs && reusable ? (scope?.accountSource ?? reusable.sourceIdentity) : next.sourceIdentity,
  };
};
