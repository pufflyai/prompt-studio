import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { conversationProblem } from "./conversation-problems";

const cursor = params.text({ label: l10n("destinations.cursor", "Page cursor") });
export const conversations = defineCommand({
  id: "conversations-list",
  title: l10n("conversations.list", "List Slack conversations"),
  cli: { path: ["conversations", "list"] },
  params: { cursor, locale: params.text({ label: l10n("conversations.locale", "Language") }) },
  async run(ctx, { cursor, locale }) {
    const { records, cursor: nextCursor } = await ctx.storage.records.query({
      index: "slack-inbox",
      fields: ["id", "channelId", "threadTs", "status", "diagnostic", "sessionId", "priorSessionId"],
      cursor,
      limit: 50,
    });
    return {
      items: records.map(({ fields }) => ({ ...fields, diagnostic: conversationProblem(fields.diagnostic, locale) })),
      nextCursor,
    };
  },
});

export const grants = defineCommand({
  id: "grants-list",
  title: l10n("grants.list", "List Slack authorizations"),
  cli: { path: ["grants", "list"] },
  params: { cursor },
  async run(ctx, { cursor }) {
    const { records, cursor: nextCursor } = await ctx.storage.records.query({ index: "grants", cursor, limit: 50 });
    return { items: records.map(({ fields }) => fields), nextCursor };
  },
});
