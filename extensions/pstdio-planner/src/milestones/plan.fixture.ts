import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import type { StoredPlan } from "./contracts";
export const seedPlan = async ({ records }: ExtensionStorageApi, plan: StoredPlan) => {
  const outcome = await records.commit({
    operationId: records.ids.create(),
    edits: [
      {
        kind: "setting",
        id: projectRecordId(records.projectId, "timeline.plan"),
        replace: { deadlines: plan.deadlines.map((d) => ({ ...d })), order: plan.order.map((entry) => ({ ...entry })) },
      },
    ],
  });
  if (outcome.state === "refused") throw new Error("Failed to seed milestone plan");
};
