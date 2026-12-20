import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { RecordEdit, Records, RecordView } from "@pstdio/sdk/extensions";
import type { ArtifactRevision } from "./artifacts";
export const artifactKinds = {
  artifacts: {},
  names: { text: ["/value/title"] },
  revisions: {
    text: ["/value/title", "/value/label", "/value/favicon"],
    indexes: [
      { equality: ["/value/artifactId"], orderBy: ["/value/publishedAt"] },
      { orderBy: ["/value/publishedAt"] },
    ],
  },
} as const;

type Kind = keyof typeof artifactKinds;
const guard = (row: RecordView) => ({ id: row.id, at: row.at });
const missing = () => new Error("Artifact not found.");
const revisionOf = (row: RecordView) => row.value.value as unknown as ArtifactRevision;

export function artifactCatalog(records: Records) {
  const address = (kind: Kind, key: string) => projectCollectionItemId(records.projectId, kind, key);
  const read = async (kind: Kind, key: string) => {
    const row = await records.get(address(kind, key));
    if (row && row.kind !== kind) throw new Error("Unexpected artifact record kind.");
    return row;
  };
  const live = async (id: string) => {
    const row = await read("artifacts", id);
    return row?.value.removing ? undefined : row;
  };
  const title = async (id: string) => (await read("names", id))?.value.value as { title: string } | undefined;
  const revision = async (id: string) => {
    const row = await read("revisions", id);
    if (row) return revisionOf(row);
  };
  async function* pages(artifactId?: string, limit = 100) {
    let after: string | undefined;
    do {
      const { rows, next } = await records.query({
        kind: "revisions",
        where: artifactId ? { "/value/artifactId": artifactId } : undefined,
        orderBy: "/value/publishedAt",
        desc: true,
        after,
        limit,
      });
      for (const row of rows) yield revisionOf(row);
      after = next ?? undefined;
    } while (after);
  }
  async function publish(item: ArtifactRevision, existing: RecordView | undefined) {
    const id = address("revisions", item.id);
    const artifactId = address("artifacts", item.artifactId);
    const edits: RecordEdit[] = [{ id, kind: "revisions", replace: { value: { ...item } } }];
    if (!existing) edits.push({ id: artifactId, kind: "artifacts", replace: { value: { id: item.artifactId } } });
    const operationId = crypto.randomUUID();
    const result = await records
      .commit({
        operationId,
        conditional: true,
        localGuards: [{ id, at: null }, existing ? guard(existing) : { id: artifactId, at: null }],
        edits,
      })
      .catch(async (error) => {
        const known = await records.outcome(operationId);
        if (!known) throw error;
        return known;
      });
    return result.state !== "refused";
  }
  async function rename(key: string, title: string) {
    const owner = await live(key);
    if (!owner) throw missing();
    const current = await read("names", key);
    const id = address("names", key);
    const result = await records.commit({
      operationId: crypto.randomUUID(),
      conditional: true,
      localGuards: [guard(owner), { id, at: current?.at ?? null }],
      edits: [{ id, kind: "names", replace: { value: { title } } }],
    });
    if (result.state === "refused") throw new Error("The artifact changed before it could be renamed.");
  }
  async function remove(key: string, removeSnapshot: (id: string) => Promise<void>) {
    const current = await read("artifacts", key);
    if (!current) throw missing();
    // Hide the artifact and fence publication before touching snapshots. Leave
    // the marker in place if file deletion fails so another attempt can finish.
    if (!current.value.removing) {
      const result = await records.commit({
        operationId: crypto.randomUUID(),
        conditional: true,
        localGuards: [guard(current)],
        edits: [{ id: current.id, kind: "artifacts", set: { "/removing": true } }],
      });
      if (result.state === "refused") throw missing();
    }
    const owner = await read("artifacts", key);
    if (!owner?.value.removing) throw missing();
    const items = await Array.fromAsync(pages(key));
    for (const item of items) {
      await removeSnapshot(item.id);
      const result = await records.commit({
        operationId: crypto.randomUUID(),
        edits: [{ id: address("revisions", item.id), kind: "revisions", delete: true }],
      });
      if (result.state === "refused") throw new Error("Artifact revision cleanup failed.");
    }
    const name = await read("names", key);
    const edits: RecordEdit[] = [{ id: owner.id, kind: "artifacts", delete: true }];
    if (name) edits.push({ id: name.id, kind: "names", delete: true });
    const result = await records.commit({
      operationId: crypto.randomUUID(),
      conditional: true,
      localGuards: [guard(owner)],
      edits,
    });
    if (result.state === "refused") throw new Error("Artifact cleanup failed.");
  }
  return { live, title, revision, pages, publish, rename, remove };
}
