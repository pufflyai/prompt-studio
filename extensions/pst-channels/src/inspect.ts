import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { channelPage } from "./channel-model";
import { conversationProblem } from "./conversation-problems";

const cursor = params.text({ label: l10n("destinations.cursor", "Page cursor") });
export const conversations = defineCommand({
  id: "conversations-list",
  title: l10n("conversations.list", "List Slack conversations"),
  cli: { path: ["conversations", "list"] },
  params: { cursor, locale: params.text({ label: l10n("conversations.locale", "Language") }) },
  async run(ctx, { cursor, locale }) {
    const { rows: records, after } = await channelPage(ctx.storage, "conversations", {}, 50, cursor);
    return {
      items: records.map(({ fields }) => ({ ...fields, diagnostic: conversationProblem(fields.diagnostic, locale) })),
      nextCursor: after ?? null,
    };
  },
});
