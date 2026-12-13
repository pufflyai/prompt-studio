import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { readStatusDefinitions } from "./definition-query";
import { ensureDefaultStatuses } from "./seed";
import { readTicketStatuses } from "./status-operations";
import type { StoredStatus } from "./types";

export interface WorkflowStatusSelections {
  completedStatusIds: string[];
  blockedStatusIds: string[];
  activeStatusIds: string[];
}

export const emptyWorkflowStatuses = (): WorkflowStatusSelections => ({
  completedStatusIds: [],
  blockedStatusIds: [],
  activeStatusIds: [],
});

export const defaultWorkflowStatuses = (): WorkflowStatusSelections => ({
  completedStatusIds: ["done"],
  blockedStatusIds: ["blocked"],
  activeStatusIds: ["in-progress", "in-review"],
});

export const parseWorkflowStatuses = (value: unknown) => {
  if (value === undefined || value === null || value === "") return emptyWorkflowStatuses();
  if (typeof value !== "object") throw new Error("Workflow status selections must be an object.");
  const input = value as WorkflowStatusSelections;
  const keys = ["completedStatusIds", "blockedStatusIds", "activeStatusIds"] as const;
  for (const key of keys) {
    if (!Array.isArray(input[key]) || input[key].some((id) => typeof id !== "string" || !id))
      throw new Error("Choose status IDs for each workflow selection.");
  }
  const all = keys.flatMap((key) => input[key]);
  if (new Set(all).size !== all.length) throw new Error("Completed, blocked, and active statuses must not overlap.");
  // Older settings may carry extra fields; only the selections are kept.
  return Object.fromEntries(keys.map((key) => [key, [...input[key]]])) as unknown as WorkflowStatusSelections;
};

type WorkflowContext = Pick<ExtensionContextBase, "settings" | "storage">;

const filterWorkflowStatuses = (selections: WorkflowStatusSelections, keep: (id: string) => boolean) => ({
  completedStatusIds: selections.completedStatusIds.filter(keep),
  blockedStatusIds: selections.blockedStatusIds.filter(keep),
  activeStatusIds: selections.activeStatusIds.filter(keep),
});

export const readWorkflowStatuses = async (ctx: WorkflowContext, definitions?: StoredStatus[]) => {
  const [settings, statuses] = await Promise.all([
    ctx.settings.all(),
    definitions ?? readTicketStatuses(ctx.storage).then((result) => result.statuses),
  ]);
  const saved = settings["workflow.statuses"];
  const known = new Set(statuses.map(({ id }) => id));
  // Projects may have replaced or removed built-in columns before setting workflow roles.
  if (saved === undefined) {
    const selections = filterWorkflowStatuses(defaultWorkflowStatuses(), (id) => known.has(id));
    return { selections, statuses, missingStatusIds: [] };
  }
  const selections = parseWorkflowStatuses(saved);
  const ids = [...selections.completedStatusIds, ...selections.blockedStatusIds, ...selections.activeStatusIds];
  return { selections, statuses, missingStatusIds: ids.filter((id) => !known.has(id)) };
};

// A removed choice stays visible but cannot supply workflow meaning.
export const usableWorkflowStatuses = (input: Awaited<ReturnType<typeof readWorkflowStatuses>>) => {
  const missing = new Set(input.missingStatusIds);
  return filterWorkflowStatuses(input.selections, (id) => !missing.has(id));
};

export const readCompletedStatusIds = async (ctx: WorkflowContext) => {
  const [settings] = await Promise.all([ctx.settings.all(), ensureDefaultStatuses(ctx.storage)]);
  const saved = settings["workflow.statuses"];
  const { completedStatusIds } = saved === undefined ? defaultWorkflowStatuses() : parseWorkflowStatuses(saved);
  if (!completedStatusIds.length) return [];
  const known = new Set((await readStatusDefinitions(ctx.storage)).map(({ id }) => id));
  return completedStatusIds.filter((id) => known.has(id));
};
