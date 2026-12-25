import { channelError } from "./authorization";
import { audienceRevision } from "./channel-records";
import { readConnection, readDestination } from "./store";
export const validAlias = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const resolveChannel = async (storage: Parameters<typeof readDestination>[0], channel: string) => {
  const name = channel.replace(/^#/, "");
  const { value: connection } = await readConnection(storage);
  if (connection && name) {
    const matches = await storage.records.query({
      kind: "destinations",
      where: { teamId: connection.teamId, channelName: name },
      limit: 2,
    });
    if (matches.rows.length > 1)
      throw channelError("invalid_delivery", "Several saved destinations use this channel name. Choose --destination.");
    const alias = matches.rows[0]?.value.alias;
    if (typeof alias === "string") {
      if (
        !channel.startsWith("#") &&
        name !== alias &&
        validAlias.test(name) &&
        (await readDestination(storage, name)).value
      )
        throw channelError("invalid_delivery", "Use # for the Slack channel name or --destination for the alias.");
      return { destination: alias, expectedRevision: audienceRevision(matches.rows[0]!) };
    }
  }
  if (channel.startsWith("#") || !validAlias.test(name))
    throw channelError("invalid_delivery", "Choose a saved channel.");
  return { destination: name, expectedRevision: undefined };
};
