import { and, eq, inArray, lt } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { type AutomationRunStatus, automation_runs } from "../../../db/schemas.pg";
import { automationRunRecord } from "./automation-owners";
import { createExtensionAutomationDBService } from "./extension-automation";
export const RUN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const terminalStatuses = new Set<AutomationRunStatus>(["succeeded", "failed", "cancelled", "rejected"]);

const createAutomationRunDBService = (db: DbClient) => {
  const getRun = async (projectId: string, runId: string) => {
    const [row] = await db
      .select()
      .from(automation_runs)
      .where(and(eq(automation_runs.project_id, projectId), eq(automation_runs.id, runId)));
    return row ? automationRunRecord(row) : null;
  };

  const listQueuedRuns = async () =>
    (await db.select().from(automation_runs).where(eq(automation_runs.status, "queued"))).map(automationRunRecord);

  const pruneTerminalRuns = (before: string, limit?: number) => {
    const expired = and(
      inArray(automation_runs.status, [...terminalStatuses]),
      lt(automation_runs.finished_at, before),
    );
    const where =
      limit === undefined
        ? expired
        : inArray(
            automation_runs.id,
            db.select({ id: automation_runs.id }).from(automation_runs).where(expired).limit(limit),
          );
    return db.delete(automation_runs).where(where).returning({ id: automation_runs.id });
  };

  return {
    getRun,
    listQueuedRuns,
    pruneTerminalRuns,
  };
};

export const createAutomationDBService = (db: DbClient) => ({
  ...createExtensionAutomationDBService(db),
  ...createAutomationRunDBService(db),
});
