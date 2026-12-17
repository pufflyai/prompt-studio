import {
  type CommandDefinition,
  type CommandHelpersApi,
  contractRef,
  defineCommand,
  defineExtension,
  params,
} from "./index";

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

export const invalidResult: CommandDefinition<typeof schema, string> = {
  id: "find",
  title: "Find",
  ref: { kind: "command", id: "find" },
  params: schema,
  // @ts-expect-error a direct command definition must also return a compatible result
  implements: [search],
  run: () => "wrong",
};
defineCommand({
  id: "find",
  title: "Find",
  params: {},
  // @ts-expect-error the implementation must declare query
  implements: [search],
  run: () => ({ count: 1 }),
});
defineCommand({
  id: "find",
  title: "Find",
  params: { other: params.text() },
  // @ts-expect-error unrelated optional parameters do not implement query
  implements: [search],
  run: () => ({ count: 1 }),
});

export const unknownResult: CommandDefinition<typeof schema> = {
  id: "find",
  title: "Find",
  ref: { kind: "command", id: "find" },
  params: schema,
  // @ts-expect-error a concrete result type is required to promise a count
  implements: [search],
  run: () => "wrong",
};
defineExtension({
  commands: [
    {
      id: "find",
      title: "Find",
      ref: { kind: "command", id: "find" },
      params: schema,
      // @ts-expect-error inline handlers must also return a compatible result
      implements: [search],
      run: () => "wrong",
    },
  ],
});
defineExtension({
  commands: [
    {
      id: "find",
      title: "Find",
      ref: { kind: "command", id: "find" },
      // @ts-expect-error inline handlers must declare query
      implements: [search],
      run: () => ({ count: 1 }),
    },
  ],
});
const contract = contractRef.forExtension({ publisher: "acme", name: "tool" });
// @ts-expect-error missing query
contract<{ query: string }>("search", { schema: {} });
// @ts-expect-error incompatible type
contract<{ query: string }>("search", { schema: { query: params.number({ required: true }) } });
// @ts-expect-error required in the contract
contract<{ query: string }>("search", { schema: { query: params.text() } });
