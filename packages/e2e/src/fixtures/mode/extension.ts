import { projectRecordId } from "@pstdio/sdk/data";
import type { ChatDraft } from "@pstdio/sdk/extensions";
import { modeFixture } from "./mode";

export default modeFixture(
  {
    async loadDraft(ctx, { draftKey }) {
      const record = await ctx.storage.records.get(projectRecordId(ctx.projectId, draftKey));
      return record ? (record.value as unknown as ChatDraft) : { text: "", attachments: [], values: {} };
    },
    async saveDraft(ctx, { draftKey, draft }) {
      const result = await ctx.storage.records.commit({
        operationId: ctx.storage.records.ids.create(),
        edits: [
          { id: projectRecordId(ctx.projectId, draftKey), kind: "draft", replace: JSON.parse(JSON.stringify(draft)) },
        ],
      });
      if (result.state === "refused") throw new Error("Chat draft was not saved");
    },
  },
  { kinds: { draft: { upgrade: { kv: true } } } },
);
