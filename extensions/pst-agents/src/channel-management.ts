import { commandRef, defineCommand, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { ownedAgent } from "./commands";
import { policySchema } from "./external-policy";
import { channelContext } from "./external-targets";
import { channelApprovalIndex } from "./indexes";

const destination = z.object({
  provider: z.string().min(1),
  label: z.string().min(1),
  channelId: z.string().min(1),
  appId: z.string(),
  teamId: z.string().min(1),
});
const page = z.object({ items: z.array(destination), nextCursor: z.string().nullable() });
const destinations = commandRef<{ cursor?: string }, z.infer<typeof page>>({
  extensionId: "pstdio.channels",
  id: "supervisor-destinations",
});
const key = (item: Pick<z.infer<typeof destination>, "appId" | "teamId" | "channelId">) =>
  JSON.stringify([item.appId, item.teamId, item.channelId]);

export const listChannels = defineCommand({
  id: "ui.channels.list",
  title: "List Supervisor channels",
  params: { agentId: params.text({ required: true }) },
  async run(ctx, { agentId }) {
    const agent = await ownedAgent(ctx, agentId);
    const context = channelContext(agent);
    const saved = new Map<string, z.infer<typeof policySchema>>();
    let cursor: string | undefined;
    do {
      const result = await ctx.storage.records.query({
        index: channelApprovalIndex.name,
        limit: 50,
        fields: [],
        cursor,
        where: { field: "agentId", op: "eq", value: agent.id },
      });
      const records = await Promise.all(result.records.map((item) => ctx.storage.records.read(item.recordId)));
      for (const record of records) {
        if (!record.exists || record.deleted) continue;
        const policy = policySchema.parse(record.value);
        if (policy.agentId === agent.id) saved.set(key(policy), policy);
      }
      cursor = result.cursor ?? undefined;
    } while (cursor);

    const available = new Map<string, z.infer<typeof destination>>();
    let unavailable = false;
    try {
      do {
        const response = await ctx.commands.execute(destinations, { params: cursor ? { cursor } : {} });
        if (!response.ok) {
          unavailable = true;
          break;
        }
        const result = page.parse(response.value);
        for (const item of result.items) available.set(key(item), item);
        cursor = result.nextCursor ?? undefined;
      } while (cursor);
    } catch {
      // Existing approvals must be revocable even when Channels is disabled.
      unavailable = true;
    }
    const ids = new Set([...saved.keys(), ...available.keys()]);
    const items = Array.from(ids, (id) => {
      const policy = saved.get(id);
      const item = available.get(id);
      const { appId, teamId, channelId } = item ?? policy!;
      return {
        id,
        appId,
        teamId,
        channelId,
        provider: item?.provider,
        label: item?.label ?? channelId,
        revision: policy?.revision ?? "new",
        enabled: !!policy?.enabled,
        stale: !!policy?.enabled && (policy.deviceId !== agent.deviceId || channelContext(policy) !== context),
      };
    });
    return { context, items, unavailable };
  },
});
