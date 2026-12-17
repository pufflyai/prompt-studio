import { expect, test } from "bun:test";
import {
  contractRef,
  defineCommand,
  defineHook,
  defineMiddleware,
  EXTENSION_API_VERSION,
  eventRef,
  params,
} from "@pstdio/sdk/extensions";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "../normalize";
import { createCommandRunner } from "../runner";
import { makeStorage, stubEnvironment } from "../runner/runner.test-fixture";

const schema = { query: params.text({ required: true }) };
const query = contractRef.forExtension({ publisher: "acme", name: "missing" })<{ query: string }, string>(
  "data.query",
  { schema },
);
const source = (
  name: string,
  commands: NonNullable<LoadedExtensionSource["definition"]>["commands"],
): LoadedExtensionSource => ({
  packagePath: "/example",
  sourcePath: `/example/${name}.ts`,
  sourceKind: "local_path",
  manifest: {
    id: `acme.${name}`,
    publisher: "acme",
    name,
    displayName: name.toUpperCase(),
    version: "1.0.0",
    main: "./extension.ts",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  },
  definition: { commands },
});
const provider = (id: string) =>
  defineCommand({
    id,
    title: id,
    description: "Search",
    params: schema,
    implements: [query, query],
    run: (_, input) => id + input.query,
  });
test("discover qualifies and sorts providers without their contract owner and executes through the runner", async () => {
  const consumer = defineCommand({
    id: "find",
    title: "Find",
    async run(ctx) {
      const entries = await ctx.commands.discover(query);
      const result = await ctx.commands.execute(entries[0]!.command, { params: { query: "!" } });
      return { entries, result };
    },
  });
  const caller = source("z", [provider("last"), consumer]);
  const eventProviders: string[] = [];
  caller.definition.hooks = [
    defineHook({
      id: "after",
      event: eventRef({ extensionId: "acme.z", id: "command.completed:find" }),
      async run(ctx) {
        eventProviders.push(...(await ctx.commands.discover(query)).map((entry) => entry.command.id));
      },
    }),
  ];
  caller.definition.middlewares = [
    defineMiddleware({
      id: "patch",
      command: { extensionId: "acme.a", kind: "command", id: "first" },
      run: (ctx) => ctx.commands.patchParams({ query: "patched" }),
    }),
  ];
  const runtime = normalizeExtensionSources([caller, source("a", [provider("second"), provider("first")])]);
  expect(runtime.diagnostics).toEqual([]);
  const runner = createCommandRunner(runtime, { buildEnvironment: () => stubEnvironment(makeStorage().api) });
  const outcome = await runner.execute({ projectId: "one", commandId: "acme.z.command.find" });
  expect(eventProviders).toEqual(["first", "second", "last"]);
  expect(outcome).toMatchObject({
    ok: true,
    value: {
      entries: [
        {
          extensionName: "A",
          extensionId: "acme.a",
          title: "first",
          description: "Search",
          command: { extensionId: "acme.a", kind: "command", id: "first" },
        },
        { command: { id: "second" } },
        { command: { id: "last" } },
      ],
      result: { ok: true, value: "firstpatched" },
    },
  });
});
for (const [reason, shape] of Object.entries({
  missing: {},
  wrong: { query: params.number() },
  extra: { ...schema, other: params.text({ required: true }) },
})) {
  test(`contract mismatch keeps the command callable: ${reason}`, async () => {
    const runtime = normalizeExtensionSources([
      source("bad", [{ ...provider("bad"), params: shape, run: () => "still here" }]),
    ]);
    expect(runtime.diagnostics).toMatchObject([
      {
        code: "command_contract_params_mismatch",
        severity: "error",
        commandId: "acme.bad.command.bad",
        metadata: { param: reason === "extra" ? "other" : "query" },
      },
    ]);
    const runner = createCommandRunner(runtime, { buildEnvironment: () => stubEnvironment(makeStorage().api) });
    expect(
      await runner.execute({
        projectId: "one",
        commandId: "acme.bad.command.bad",
        params: reason === "extra" ? { query: "ok", other: "ok" } : {},
      }),
    ).toMatchObject({ ok: true, value: "still here" });
    expect(runtime.commands[0]?.implements).toBeUndefined();
  });
}

test("a workspace provider cannot narrow the contract's allowed workspaces", () => {
  const workspace = contractRef.forExtension({ publisher: "acme", name: "tool" })<{ target?: { providerId: string } }>(
    "open",
    { schema: { target: params.workspace({ required: false }) } },
  );
  const runtime = normalizeExtensionSources([
    source("workspaces", [
      {
        id: "open",
        title: "Open",
        ref: { kind: "command", id: "open" },
        implements: [workspace],
        params: { target: params.workspace({ providers: ["a"] }) },
        run: () => true,
      },
    ]),
  ]);
  expect(runtime.diagnostics).toMatchObject([
    { code: "command_contract_params_mismatch", metadata: { param: "target" } },
  ]);
});

test("the first declaration of a contract id determines the schema check", () => {
  const typed = { ...query, extensionId: "acme.my--tool" };
  const untyped = { ...typed, schema: undefined };
  const command = provider("find");
  for (const [first, second] of [
    [typed, untyped],
    [untyped, typed],
  ] as const) {
    const runtime = normalizeExtensionSources([
      source("duplicate", [{ ...command, params: {}, run: () => "", implements: [first, second] }]),
    ]);
    expect(runtime.diagnostics.map((item) => item.code)).toEqual(
      first.schema ? ["command_contract_params_mismatch"] : [],
    );
    expect(runtime.commands[0]?.implements).toEqual(first.schema ? undefined : ["acme.my--tool.contract.data.query"]);
  }
});
