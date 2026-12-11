import type { DeviceAutomation } from "../device-automations";
import { automationRunId } from "./occurrence";

type CursorStatus = "started" | "completed" | "failed" | "skipped";
export interface ScheduleCursorStore {
  get(projectId: string, scheduleId: string): { occurrence: string; status: string } | null | undefined;
  list(projectId: string): { schedule_id: string; occurrence: string; status: string }[];
  claim(input: { projectId: string; scheduleId: string; occurrence: string; status?: CursorStatus }): boolean;
  finish(input: { projectId: string; scheduleId: string; occurrence: string; status: CursorStatus }): boolean;
}

const minute = (date: Date) => new Date(Math.floor(date.getTime() / 60_000) * 60_000);

const latestOccurrence = (cron: string, from: Date, through: Date) => {
  let latest = Bun.cron.parse(cron, from);
  if (!latest || latest > through) return null;
  let lower = from.getTime();
  let upper = through.getTime();
  // The next occurrence is monotonic. Seek its final position without enumerating years of minutes.
  while (upper - lower > 1) {
    const midpoint = Math.floor((lower + upper) / 2);
    const next = Bun.cron.parse(cron, new Date(midpoint));
    if (next && next <= through) {
      latest = next;
      lower = midpoint;
    } else upper = midpoint;
  }
  return latest;
};

export const createLatestScheduleJournal = (input: {
  projectId: string;
  cursors: ScheduleCursorStore;
  identity: (scheduleId: string) => Promise<{ recordId: string; scheduleId: string }>;
}) => {
  let queue = Promise.resolve<unknown>(undefined);
  const serialize = <T>(action: () => Promise<T>) => {
    const pending = queue.catch(() => {}).then(action);
    queue = pending;
    return pending;
  };
  const advance = async (definition: DeviceAutomation, cron: string, through: Date, dispatch: boolean) => {
    const identity = await input.identity(definition.scheduleId);
    const previous = input.cursors.get(input.projectId, identity.recordId);
    const current =
      identity.recordId === identity.scheduleId ? undefined : input.cursors.get(input.projectId, identity.scheduleId);
    if (previous && current) throw new Error(`Conflicting automation cursors: ${identity.scheduleId}`);
    const timelineId = current ? identity.scheduleId : identity.recordId;
    const cursor = current ?? previous;
    const from = new Date(cursor?.occurrence ?? definition.startsAt);
    const end = minute(through);
    if (from >= end) return null;
    // Only the latest occurrence belongs in core, even after a long offline interval.
    const latest = latestOccurrence(cron, from, end);
    if (!latest) return null;
    const execute = dispatch && latest.getTime() === end.getTime();
    const claimed = input.cursors.claim({
      projectId: input.projectId,
      scheduleId: timelineId,
      occurrence: latest.toISOString(),
      status: execute ? "started" : "skipped",
    });
    return claimed && execute ? automationRunId(input.projectId, timelineId, end.toISOString()) : null;
  };
  return {
    claim: (definition: DeviceAutomation, cron: string, date: Date) =>
      serialize(() => advance(definition, cron, date, true)),
    skipThrough: (definition: DeviceAutomation, cron: string, date: Date) =>
      serialize(() => advance(definition, cron, date, false)),
    finish: (runId: string | null, status: "completed" | "failed" | "skipped") =>
      serialize(async () => {
        if (!runId) return;
        const [projectId, scheduleId, occurrence] = JSON.parse(runId.slice("run:".length)) as [string, string, string];
        if (projectId !== input.projectId) throw new Error("Automation occurrence does not belong to this project.");
        input.cursors.finish({ projectId, scheduleId, occurrence, status });
      }),
  };
};
