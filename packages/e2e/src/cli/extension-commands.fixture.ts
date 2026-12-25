import type { ExtensionDefinition } from "@pstdio/sdk/extensions";

export default {
  storage: { kinds: { counter: {} } },
  commands: [
    {
      id: "counter.bump",
      ref: { kind: "command", id: "counter.bump" },
      title: "Bump counter",
      cli: true,
      params: { amount: { type: "number", defaultValue: 1 } },
      async run(ctx, input) {
        const { records } = ctx.storage;
        const current = Number((await records.get("counter"))?.value.count ?? 0);
        const counter = current + Number(input.amount ?? 1);
        await records.commit({
          operationId: records.ids.create(),
          edits: [{ kind: "counter", id: "counter", replace: { count: counter } }],
        });
        return { counter };
      },
    },
    {
      id: "counter.read",
      ref: { kind: "command", id: "counter.read" },
      title: "Read counter",
      cli: true,
      params: {},
      async run(ctx) {
        return { counter: (await ctx.storage.records.get("counter"))?.value.count ?? 0 };
      },
    },
  ],
} satisfies ExtensionDefinition;
