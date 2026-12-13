import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { nextOccurrence, type Routine, type RoutineSettings, routineSettings } from "./routine-config";
import { stageMarkdown } from "./storage";

export const routineKey = (id: string) => `routine:${id}`;

export async function stageRoutine(storage: ExtensionStorageApi, deviceId: string, input: RoutineSettings) {
  const settings = routineSettings.parse(input);
  const { prompt, ...metadata } = settings;
  const asset = await stageMarkdown(storage, JSON.stringify({ prompt }));
  const routine: Routine = {
    ...metadata,
    id: storage.ids.create("routine"),
    deviceId,
    revision: crypto.randomUUID(),
    enabled: true,
    nextDueAt: nextOccurrence(settings.time, settings.timezone, new Date(), settings.cadence),
    lastEvaluatedAt: null,
    successfulCheckpoint: null,
    activeOccurrenceId: null,
    pendingOccurrenceId: null,
    active: false,
  };
  return { recordId: storage.records.id(routineKey(routine.id)), replace: routine, asset };
}
