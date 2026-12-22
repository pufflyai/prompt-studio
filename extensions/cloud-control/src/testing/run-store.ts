import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { type CloudSlot, cloudSlot, writeCloud } from "../cloud-records";
import { runPayload, runValue } from "./run-payload";
import type { RunRecord } from "./runs";

export const runSlot = async (store: ExtensionStorageApi, runId: string) => {
  const slot = await cloudSlot(store, "runs", `run:${runId}`);
  return { ...slot, run: slot.row ? runValue(slot.row.value) : undefined };
};
export const saveRun = (slot: CloudSlot, record: RunRecord) => writeCloud(slot, runPayload(record, slot.row?.value));
export async function startRunRecord(store: ExtensionStorageApi, record: RunRecord) {
  const slot = await runSlot(store, record.runId);
  if (slot.row || !(await saveRun(slot, record))) throw new Error("Cloud run is already recorded.");
}
export async function listRuns(store: ExtensionStorageApi) {
  const result: RunRecord[] = [];
  let after: string | undefined;
  do {
    const { rows, next } = await store.records.query({
      kind: "runs",
      orderBy: "startedAt",
      desc: true,
      after,
      limit: 50,
    });
    for (const { id, value } of rows) {
      if (typeof value.runId !== "string" || id !== projectRecordId(store.records.projectId, `run:${value.runId}`))
        continue;
      result.push(runValue(value));
      if (result.length === 50) return result;
    }
    after = next ?? undefined;
  } while (after);
  return result;
}

export class UnknownRunError extends Error {
  override name = "UnknownRunError";

  constructor(runId: string) {
    super(`Unknown run ${runId}. List runs with: pst pstdio.cloud-control runs list`);
  }
}

export async function readRun(store: ExtensionStorageApi, runId: string) {
  const record = (await runSlot(store, runId)).run;
  if (!record) throw new UnknownRunError(runId);
  return record;
}
