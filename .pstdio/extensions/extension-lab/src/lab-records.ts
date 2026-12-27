import { projectRecordId } from "@pstdio/sdk/data";
import type {
  AssetReference,
  ExtensionStorageApi,
  JsonObject,
  RecordKindDeclarations,
  RecordOutcome,
  WebviewEditingChange,
} from "@pstdio/sdk/extensions";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { exampleNames } from "./state-defaults";

export const labKinds = {
  view: savedViewsKind,
  example: { upgrade: { prefix: "example:" } },
  "scribble.page": { upgrade: { prefix: "scribble.page:" }, text: ["/content", "/title"] },
  "scribble.pages": { upgrade: { prefix: "scribble.pages" } },
  marmalade: { upgrade: { prefix: "marmalade:" } },
  ...Object.fromEntries(
    exampleNames.map((name) => [`changes-${name}`, { upgrade: { collection: `examples:${name}` } }]),
  ),
} satisfies RecordKindDeclarations;

export const labKey = (storage: ExtensionStorageApi, key: string) => projectRecordId(storage.records.projectId, key);
export function assertSaved(result: RecordOutcome) {
  if (result.state === "refused" || (result.state === "synced" && result.dropped?.length))
    throw new Error("The document changed. Reload before saving.");
}

export async function* labRows(storage: ExtensionStorageApi, kind: string) {
  let after: string | undefined;
  do {
    const page = await storage.records.query({ kind, limit: 100, after });
    yield* page.rows;
    after = page.next ?? undefined;
  } while (after);
}
export async function legacyChanges(storage: ExtensionStorageApi, name: string) {
  const changes: WebviewEditingChange[] = [];
  for await (const row of labRows(storage, `changes-${name}`))
    changes.push(row.value.value as unknown as WebviewEditingChange);
  return changes;
}

export async function snapshot(storage: ExtensionStorageApi, value: unknown) {
  const source = new Blob([JSON.stringify(value)], { type: "application/json" });
  const asset = await storage.assets.stage({ operationId: crypto.randomUUID(), source });
  await storage.assets.verifyComplete([asset]);
  return { $asset: asset };
}
export async function readSnapshot<T>(storage: ExtensionStorageApi, value: JsonObject) {
  if (!value.$asset) return value as unknown as T;
  const body = await storage.assets.read(value.$asset as AssetReference);
  return (await new Response(body).json()) as T;
}

// Initial import never replaces a record created by another editor or an earlier attempt.
export async function seedRecords(
  storage: ExtensionStorageApi,
  edits: { id: string; kind: string; replace: JsonObject }[],
) {
  for (let start = 0; start < edits.length; start += 100) {
    const batch = edits.slice(start, start + 100);
    const existing = await storage.records.getMany(batch.map((edit) => edit.id));
    const missing = batch.filter((_, index) => !existing[index]);
    if (!missing.length) continue;
    assertSaved(
      await storage.records.commit({
        operationId: crypto.randomUUID(),
        conditional: true,
        localGuards: missing.map(({ id }) => ({ id, at: null })),
        edits: missing,
      }),
    );
  }
}
