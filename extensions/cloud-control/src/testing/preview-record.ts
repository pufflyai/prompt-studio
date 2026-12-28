import type { ExtensionStorageApi, StorageRecordIndex } from "@pstdio/sdk/extensions";
import type { BranchKind } from "./branch-templates";
import { runDeadline } from "./run-deadline";
import type { RunRecord } from "./runs";

export const previewRunIndex = {
  name: "preview-runs",
  fields: {
    kind: { path: ["kind"], type: "string" },
    runId: { path: ["runId"], type: "string" },
    environmentId: { path: ["environmentId"], type: "string" },
    status: { path: ["summary", "status"], type: "string" },
    startedAt: { path: ["startedAt"], type: "string" },
  },
  orderBy: [{ field: "startedAt", direction: "desc" }],
} satisfies StorageRecordIndex;

export function previewFields(kind: BranchKind, name: string | undefined, revision: string) {
  if (kind !== "preview") return {};
  const fallback = /^[a-f0-9]{40}/.test(revision) ? `Preview ${revision.slice(0, 7)}` : "Preview";
  return { kind, name: name?.trim().slice(0, 120) || fallback };
}

export const isPreviewRunning = (record: RunRecord) => !record.summary && Date.now() < runDeadline(record);

export async function readPreviews(store: ExtensionStorageApi, runIds: string[]) {
  const results = await store.records.readMany(runIds.map((id) => store.records.id(`run:${id}`)));
  return results.flatMap(({ value, exists, deleted }) => {
    const record = value as unknown as RunRecord | undefined;
    return exists && !deleted && record?.kind === "preview" ? [record] : [];
  });
}

export async function readWorkspacePreview(store: ExtensionStorageApi, environmentId: string) {
  const page = await store.records.query({
    index: previewRunIndex.name,
    fields: ["runId"],
    limit: 1,
    where: {
      all: [
        { field: "kind", op: "eq", value: "preview" },
        { field: "environmentId", op: "eq", value: environmentId },
      ],
    },
  });
  return (
    await readPreviews(
      store,
      page.records.map(({ fields }) => String(fields.runId)),
    )
  )[0];
}

/** The newest previews without a saved result, at most 100. */
export async function listRunningPreviews(store: ExtensionStorageApi) {
  const page = await store.records.query({
    index: previewRunIndex.name,
    fields: ["runId"],
    limit: 100,
    where: {
      all: [
        { field: "kind", op: "eq", value: "preview" },
        { field: "status", op: "missing" },
      ],
    },
  });
  return (
    await readPreviews(
      store,
      page.records.map(({ fields }) => String(fields.runId)),
    )
  ).filter(isPreviewRunning);
}
