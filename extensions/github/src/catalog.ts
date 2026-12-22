import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, ResourceAnchor } from "@pstdio/sdk/extensions";
import type { GithubIdentity } from "./identity";

export const catalogKinds = { "pull-requests": {}, "ci-runs": {}, reference: { refs: "/links" } };
type Catalog = "pull-requests" | "ci-runs";

// A link can precede import. Keep the public URL address separate from the discovery catalog
// so linking an external check does not add it to the user's imported runs.
export const ensureLinkTargets = async ({ records }: ExtensionStorageApi, targets: ResourceAnchor[]) => {
  const ids = targets.map(({ id }) => id);
  const existing = await records.getMany(ids);
  const missing = targets.filter((_, i) => !existing[i]);
  if (existing.some((row) => row && row.kind !== "reference")) throw new Error("Invalid GitHub link target.");
  if (!missing.length) return;
  const result = await records.commit({
    operationId: crypto.randomUUID(),
    conditional: true,
    localGuards: missing.map(({ id }) => ({ id, at: null })),
    edits: missing.map(({ id, type }) => ({ id, kind: "reference", set: { "/type": type } })),
  });
  if (result.state === "refused" && (await records.getMany(ids)).some((row) => row?.kind !== "reference"))
    throw new Error("Could not prepare GitHub link targets.");
};

export async function saveIdentity({ records }: ExtensionStorageApi, kind: Catalog, identity: GithubIdentity) {
  const id = projectCollectionItemId(records.projectId, kind, identity.id);
  const result = await records.commit({
    operationId: crypto.randomUUID(),
    conditional: true,
    localGuards: [{ id, at: null }],
    edits: [{ id, kind, replace: { value: { ...identity } } }],
  });
  if (result.state !== "refused") return true;
  const previous = await records.get(id);
  if (previous?.kind === kind) return false;
  throw new Error("Could not save this GitHub resource.");
}

export async function* catalogIds({ records }: ExtensionStorageApi, kind: Catalog) {
  let after: string | undefined;
  do {
    const { rows, next } = await records.query({ kind, limit: 100, after });
    for (const row of rows) {
      const identity = row.value.value as unknown as GithubIdentity;
      if (typeof identity?.id === "string" && row.id === projectCollectionItemId(records.projectId, kind, identity.id))
        yield identity.id;
    }
    after = next ?? undefined;
  } while (after);
}
