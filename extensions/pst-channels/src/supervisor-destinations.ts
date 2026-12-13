import { defineCommand, params } from "@pstdio/sdk/extensions";
import { listDestinations, readConnection } from "./store";

// Supervisor consumes destination names and exact audiences, never credentials or connection controls.
export const supervisorDestinations = defineCommand({
  id: "supervisor-destinations",
  title: "List destinations for Supervisor",
  params: { cursor: params.text() },
  async run(ctx, { cursor }) {
    const { value: connection } = await readConnection(ctx.storage);
    if (!connection || connection.deviceId !== (await ctx.workspaces.getCapacity()).deviceId)
      return { items: [], nextCursor: null };
    const { inboundAppId: appId = "", teamId } = connection;
    const page = await listDestinations(ctx.storage, cursor);
    return {
      items: page.records.flatMap(({ fields }) =>
        fields.teamId === teamId
          ? [
              {
                provider: "Slack",
                label: String(fields.alias),
                channelId: String(fields.channelId),
                appId,
                teamId,
              },
            ]
          : [],
      ),
      nextCursor: page.cursor,
    };
  },
});
