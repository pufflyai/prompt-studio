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

const numeric = defineCommand({ id: "numeric", title: "Number", params: schema, run: () => 42 });
export const widened: CommandDefinition<typeof schema, unknown> = numeric;
const unionResult = contract<{ query: string }, string | number>("mixed");
export async function narrowing(ctx: CommandHelpersApi, guest: import("./index").WebviewContractsClient) {
  // @ts-expect-error a provider could return a string
  await ctx.discover<{ query: string }, number>(unionResult);
  // @ts-expect-error a webview must handle both results too
  await guest.discover<{ query: string }, number>(unionResult);
}
const mixed = [
  {
    id: "bad",
    title: "Bad",
    ref: { kind: "command" as const, id: "bad" },
    params: schema,
    implements: [search],
    run: () => "wrong",
  },
  { id: "other", title: "Other", ref: { kind: "command" as const, id: "other" }, run: () => "other" },
];
// @ts-expect-error check the implementing member even in a mixed array
defineExtension({ commands: mixed });
// @ts-expect-error a schema type does not provide the runtime declaration
defineCommand<typeof schema, { count: number }>({
  id: "find",
  title: "Find",
  implements: [search],
  run: () => ({ count: 1 }),
});

const ordinary: CommandDefinition<typeof schema, number> = {
  id: "ordinary",
  ref: { kind: "command", id: "ordinary" },
  params: schema,
  title: "Ordinary",
  run: () => 1,
};
export const erased: CommandDefinition<typeof schema, unknown> = ordinary;
defineExtension({
  commands: [
    {
      id: "good",
      title: "Good",
      ref: { kind: "command", id: "good" },
      params: schema,
      implements: [search],
      run: () => ({ count: 1, more: true }),
    },
    ordinary,
  ],
});
