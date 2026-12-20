import type { ExtensionStorageApi, RecordReadModelBundle } from "@pstdio/sdk/extensions";
import { ticketColumnModel } from "./ticket-order-model";

export const placements = {
  kinds: ["timeline.placements"],
  fields: {
    ticket: {
      type: "string",
      role: "key",
      derive: { kind: "itemKey", prefix: "timeline.placements", codec: "project-collection-v1" },
    },
    deadlineId: { type: "string", role: "key", path: ["value", "deadlineId"] },
  },
} as const;
export const assignment = { model: "placements", on: [{ sourceField: "logical", targetField: "ticket" }] } as const;
export const deadlineId = {
  type: "string",
  role: "key",
  lookup: { relation: "assignment", field: "deadlineId" },
} as const;
const source = ticketColumnModel.models.tickets;
export const milestoneProgressModel = {
  id: "milestone-progress",
  version: 1,
  inputs: { done: { type: "object", source: "parameter" } },
  models: {
    placements,
    tickets: {
      ...source,
      relations: { assignment },
      fields: {
        ...source.fields,
        deadlineId,
        completed: {
          type: "number",
          derive: {
            kind: "expression",
            expression: {
              op: "if",
              args: [{ get: { parameter: "done" }, key: { field: "statusId" } }, { literal: 1 }, { literal: 0 }],
            },
          },
        },
      },
    },
  },
  plans: {
    active: {
      model: "tickets",
      fields: ["deadlineId"],
      where: { field: "archived", op: "eq", value: false },
      orderBy: [{ field: "deadlineId", direction: "asc" }],
      summaries: { progress: { groupBy: ["deadlineId"], metrics: { done: { operation: "sum", field: "completed" } } } },
    },
  },
} as const satisfies RecordReadModelBundle;

export const milestoneStates = async (
  storage: ExtensionStorageApi,
  dates: Record<string, string>,
  done: Record<string, boolean>,
  today: string,
) => {
  if (!Object.keys(dates).length) return {};
  const models = storage.records.readModels;
  const prepared = await models.prepare({ bundle: milestoneProgressModel.id, parameters: { done } });
  try {
    const { selection } = await models.select({ binding: prepared.binding, plan: "active" });
    const progress = await models.summarize({ selection, summary: "progress" });
    const completed = new Set(
      progress.groups
        .filter((group) => group.count > 0 && group.metrics.done === group.count)
        .map((group) => group.values[0]),
    );
    return Object.fromEntries(
      Object.entries(dates).map(([id, date]) => {
        if (!completed.has(id)) return [id, "open"];
        return [id, date < today ? "completed-past" : "complete"];
      }),
    );
  } finally {
    await prepared.close();
  }
};
