import { defineCommand, params } from "@pstdio/sdk/extensions";
import { checkConnection } from "./connection";
import { readFailures, readLogPage } from "./failures";
import { inputSchema, readSnapshot } from "./source";

const inputs = {
  timeRange: params.text(),
  range: params.text({ defaultValue: "24h" }),
  section: params.text({ defaultValue: "Overview" }),
};
const read = (id: string, section?: string) =>
  defineCommand({
    id: `relay.${id}`,
    title: `Read relay ${id}`,
    cli: true,
    params: inputs,
    run: (ctx, input) => readSnapshot(ctx, { ...input, ...(section ? { section } : {}) }),
  });
export const commands = {
  "relay.status": read("status"),
  "relay.checks": read("checks"),
  "relay.history": read("history"),
  "relay.storage": read("storage", "Storage"),
  "relay.infrastructure": read("infrastructure", "Infrastructure"),
  "relay.connection-check": defineCommand({
    id: "relay.connection-check",
    title: "Check monitoring connection",
    cli: true,
    params: inputs,
    run: (ctx) => checkConnection(ctx),
  }),
  "relay.failures": defineCommand({
    id: "relay.failures",
    title: "Read redacted service failures",
    cli: true,
    params: { range: inputs.range, before: params.text() },
    run: (ctx, input) => readFailures(ctx, inputSchema.parse(input).range, input.before),
  }),
  "relay.log-page": defineCommand({
    id: "relay.log-page",
    title: "Read a page of redacted service failures",
    params: { range: inputs.range, before: params.text() },
    run: (ctx, input) => readLogPage(ctx, inputSchema.parse(input).range, input.before),
  }),
};
