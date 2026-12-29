import { and, eq } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { automation_runs } from "../../../db/schemas.pg";
import { automationRunRecord, getExtensionAutomationOwner } from "./automation-owners";

export const createExtensionAutomationDBService = (db: DbClient) => {
  const getExtensionPrincipal = (input: { projectId: string; extensionId: string }) =>
    getExtensionAutomationOwner(db, input);
  const getExtensionRun = async (input: { projectId: string; extensionId: string }, runId: string) => {
    const [run] = await db
      .select()
      .from(automation_runs)
      .where(
        and(
          eq(automation_runs.project_id, input.projectId),
          eq(automation_runs.principal, `extension:${input.extensionId}`),
          eq(automation_runs.id, runId),
        ),
      );
    return run ? automationRunRecord(run) : undefined;
  };
  return { getExtensionPrincipal, getExtensionRun };
};
