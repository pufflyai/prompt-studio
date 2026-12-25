import { historicalContributionId } from "pst-api-contracts/extension-host";
import { z } from "zod";
import type { RecordsService } from "../records/types";

export const deviceAutomationsOwnerId = "pstdio.automations";
export const deviceAutomationSchema = z.object({
  scheduleId: z.string().min(1),
  deviceId: z.string().min(1),
  enabled: z.boolean(),
  startsAt: z.iso.datetime(),
});
export type DeviceAutomation = z.infer<typeof deviceAutomationSchema>;
export const assignmentId = (id: string) => `automation:${id}`;
const kind = "automation";
export const parseAssignment = (id: string, value: unknown) => {
  const definition = deviceAutomationSchema.strict().parse(value);
  const { scheduleId } = definition;
  if (id === assignmentId(scheduleId)) return definition;
  const marker = ".schedule.";
  const at = scheduleId.indexOf(marker);
  const previous =
    at > 0 &&
    historicalContributionId({
      extensionId: scheduleId.slice(0, at),
      kind: "schedule",
      id: scheduleId.slice(at + marker.length),
    });
  if (!previous || assignmentId(previous) !== id) throw new Error("Automation assignment identity mismatch");
  return definition;
};

export const projectAssignments = (records: RecordsService, projectId: string) => {
  const owner = records.forOwner({ projectId, ownerId: "core" });
  return {
    async list() {
      const result: DeviceAutomation[] = [];
      let after: string | undefined;
      do {
        const page = await owner.query({ kind, limit: 100, after });
        for (const row of page.rows) result.push(parseAssignment(row.id, row.value));
        after = page.next ?? undefined;
      } while (after);
      return result;
    },
    async read(identity: { scheduleId: string; recordId: string }) {
      const { recordId, scheduleId } = identity;
      // Keep the historical key across renames. A missing row still needs an
      // observation to guard a conditional creation against a concurrent sync.
      const first = await owner.query({ kind, where: { id: assignmentId(recordId) }, limit: 1 });
      const previous = first.rows[0];
      const current = recordId === scheduleId ? undefined : await owner.get(assignmentId(scheduleId));
      if (previous && current) throw new Error(`Conflicting automation assignments: ${scheduleId}`);
      const row = current ?? previous;
      if (row && row.kind !== kind) throw new Error("Invalid automation assignment kind");
      return {
        exists: !!row,
        value: row ? parseAssignment(row.id, row.value) : null,
        async save(value: DeviceAutomation) {
          const id = row?.id ?? assignmentId(recordId);
          const outcome = await owner.commit({
            operationId: crypto.randomUUID(),
            observed: row?.at ?? first.at,
            conditional: true,
            edits: [
              row
                ? { id, kind, set: { "/enabled": value.enabled, "/scheduleId": value.scheduleId } }
                : { id, kind, replace: value },
            ],
          });
          if (outcome.state === "refused")
            throw new Error(
              row ? "Automation assignment changed." : "This automation is already assigned to a device.",
            );
        },
      };
    },
  };
};
