import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";

export const copySessionId = defineCommand({
  id: "copy-id",
  title: l10n("commands.copyId", "Copy session ID"),
  cli: true,
  copyResultToClipboard: true,
  params: { sessionId: params.text({ required: true, resolvedFrom: "resource" }) },
  run: (_ctx, input) => input.sessionId,
});
