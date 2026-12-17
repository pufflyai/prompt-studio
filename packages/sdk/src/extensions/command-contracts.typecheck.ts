import { type CommandHelpersApi, contractRef, defineCommand, params } from "./index";

const search = contractRef.forExtension({ publisher: "acme", name: "search" })<{ query: string }, { count: number }>(
  "query",
);
const schema = { query: params.text({ required: true }) };
defineCommand({
  id: "search",
  title: "Search",
  params: { ...schema, limit: params.number() },
  implements: [search],
  run: () => ({ count: 1, more: true }),
});
defineCommand({
  id: "search",
  title: "Search",
  params: { ...schema, limit: params.number({ required: true }) },
  // @ts-expect-error a required extra parameter would reject contract calls
  implements: [search],
  run: () => ({ count: 1 }),
});
// @ts-expect-error a string is not a search result
defineCommand({ id: "search", title: "Search", params: schema, implements: [search], run: () => "wrong" });
export async function discover(commands: CommandHelpersApi) {
  const [entry] = await commands.discover(search);
  const result = await commands.execute(entry!.command, { params: { query: "example" } });
  if (result.ok) return result.value.count;
}
