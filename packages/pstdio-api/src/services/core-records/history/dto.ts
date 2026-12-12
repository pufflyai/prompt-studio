import type { HistorySourceOwner } from "pstdio-db/sqlite";
import type { HistoryLinkReader } from "./relations-types";

export interface HistoryDtoSource {
  projectId: string;
  entityId: string;
  deviceId: string;
  row: Record<string, unknown>;
}
export const historyRecordDto = async <T extends HistoryDtoSource>(
  input: {
    owner: HistorySourceOwner;
    relations: HistoryLinkReader;
    signal: AbortSignal;
    deviceName?: (deviceId: string) => string | undefined;
  },
  kind: "session" | "workspace",
  source: T,
) => {
  input.signal.throwIfAborted();
  const anchors = await input.relations.readHistoryAnchors(
    {
      projectId: source.projectId,
      kind,
      deviceId: source.deviceId,
      entityId: source.entityId,
      owner: input.owner,
    },
    { includeIncoming: true, signal: input.signal },
  );
  input.signal.throwIfAborted();
  return {
    ...source,
    row: {
      ...source.row,
      anchors_json: anchors,
      device: {
        ownerId: input.owner.accountId,
        id: source.deviceId,
        name: input.deviceName?.(source.deviceId) ?? source.deviceId,
      },
    },
  };
};
