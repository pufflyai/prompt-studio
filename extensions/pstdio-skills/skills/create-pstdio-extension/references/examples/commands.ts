import { defineCommand, defineExtension, defineResourceKind, params } from "@pstdio/sdk/extensions";

const ticket = defineResourceKind({
  id: "example-ticket",
});
const createTicket = defineCommand({
  id: "example-create-ticket",
  title: "Create example ticket",
  cli: {
    path: ["example", "create-ticket"],
    examples: ['pst extension-lab example create-ticket --title "Review the API"'],
  },
  params: { title: params.text({ label: "Title", required: true }) },
  async run(_ctx, input) {
    return { title: input.title };
  },
});
const runAttempt = defineCommand({
  id: "example-run-attempt",
  title: "Run attempt",
  async run(ctx) {
    return { ticket: ctx.resource?.id };
  },
});
export default defineExtension({ resourceKinds: [ticket], commands: [createTicket, runAttempt] });
