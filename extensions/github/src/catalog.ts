import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { GithubIdentity } from "./identity";

export const catalogKinds = { "pull-requests": {}, "ci-runs": {} };
type Catalog = keyof typeof catalogKinds;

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
