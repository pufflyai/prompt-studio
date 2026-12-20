import type { RecordReadModels } from "pst-api-contracts/extension-kernel";
import { sharedQueueResponse } from "../../personal-history/queue-snapshot";
import { personalSessionSchema } from "../../personal-history/record-schemas";
import { historyRecordDto } from "./dto";
import { historyItemId, historyOwnerKey } from "./identity";
import { historyQueueSchema, historySessionSchema } from "./kinds";
import type { HistoryLinkReader } from "./relations-types";
import { historySessionModel } from "./session-model";
import type { WorkspaceReadPrincipal } from "./workspace-read-context";

interface SessionSourceInput {
  models: RecordReadModels;
  scope: WorkspaceReadPrincipal;
  projectId: string;
  id: string;
  queue: boolean;
  signal: AbortSignal;
  relations: HistoryLinkReader;
  deviceName?: (id: string) => string | undefined;
}
const read = async (input: SessionSourceInput, prepared: Awaited<ReturnType<RecordReadModels["prepare"]>>) => {
  const { models, projectId, id, scope, signal } = input;
  const login = scope.login!;
  const args = { project: projectId, user: historyOwnerKey(login), key: id };
  const selected = await models.select(
    { binding: prepared.binding, plan: "sessionById", args: { ...args, localDevice: login.deviceId } },
    { signal },
  );
  const page = await models.project({ selection: selected.selection, fields: ["snapshot"], limit: 1 }, { signal });
  const ats = [selected.at];
  const result = page.rows[0];
  if (!result) return { ats, session: null, queue: null };
  const source = historySessionSchema.parse(result.fields.snapshot);
  if (
    source.projectId !== projectId ||
    source.userId !== args.user ||
    source.entityId !== id ||
    source.deviceId === login.deviceId ||
    result.id !== historyItemId("session", source.deviceId, id)
  )
    throw new Error("History session does not match the selected source");
  const dto = await historyRecordDto(
    { owner: login, relations: input.relations, signal, deviceName: input.deviceName },
    "session",
    source,
  );
  const parsed = personalSessionSchema.parse(dto.row);
  const session = { ...parsed, usage_json: parsed.usage_json ?? null };
  if (!input.queue) return { ats, session, queue: null, transcript: source.transcript };
  const queueAt = await models.select(
    { binding: prepared.binding, plan: "queueBySessionSource", args: { ...args, sourceDevice: source.deviceId } },
    { signal },
  );
  const queues = await models.project({ selection: queueAt.selection, fields: ["snapshot"], limit: 1 }, { signal });
  ats.push(queueAt.at);
  const match = queues.rows[0];
  if (!match) return { ats, session, queue: sharedQueueResponse(id, []) };
  const queue = historyQueueSchema.parse(match.fields.snapshot);
  if (
    queue.projectId !== projectId ||
    queue.userId !== args.user ||
    queue.entityId !== id ||
    queue.deviceId !== source.deviceId ||
    match.id !== historyItemId("queue", source.deviceId, id)
  )
    throw new Error("History queue does not match the selected session source");
  return { ats, session, queue: sharedQueueResponse(id, queue.requests) };
};

/** The original session and queue witnesses survive every body/DTO await and consumer cleanup. */
export const readSessionSource = async (input: SessionSourceInput) => {
  const prepared = await input.models.prepare(
    { bundle: historySessionModel.id, parameters: {} },
    { signal: input.signal },
  );
  let result: Awaited<ReturnType<typeof read>>;
  try {
    result = await read(input, prepared);
  } catch (error) {
    try {
      await prepared.close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "History session lookup and cleanup failed");
    }
    throw error;
  }
  await prepared.close();
  return result;
};
