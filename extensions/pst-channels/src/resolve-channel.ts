import { channelError } from "./authorization";
import { readConnection, readDestination } from "./store";
export const validAlias = /^[a-z0-9][a-z0-9-]{0,62}$/;
export const resolveChannel = async (storage: Parameters<typeof readDestination>[0], channel: string) => {
  const name = channel.replace(/^#/, "");
  const { value: connection } = await readConnection(storage);
  if (connection && name) {
    const matches = await storage.records.query({
      index: "destinations",
      where: {
        all: [
          { field: "teamId", op: "eq", value: connection.teamId },
          { field: "channelName", op: "eq", value: name },
        ],
      },
      fields: ["alias"],
      limit: 2,
    });
    if (matches.records.length > 1)
      throw channelError("invalid_delivery", "Several saved destinations use this channel name. Choose --destination.");
    const alias = matches.records[0]?.fields.alias;
    if (typeof alias === "string") {
      if (
        !channel.startsWith("#") &&
        name !== alias &&
        validAlias.test(name) &&
        (await readDestination(storage, name)).value
      )
        throw channelError("invalid_delivery", "Use # for the Slack channel name or --destination for the alias.");
      return { destination: alias, expectedRevision: matches.records[0]!.revision };
    }
  }
  if (channel.startsWith("#") || !validAlias.test(name))
    throw channelError("invalid_delivery", "Choose a saved channel.");
  return { destination: name, expectedRevision: undefined };
};
