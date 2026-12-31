import type { HarnessContext, HarnessMessagesInput, HarnessRecoveryInput } from "@pstdio/sdk/extensions";
import { recoverOpencodeMessages } from "./history-reconciliation";
import type { createOpencodeHarnessService } from "./opencode-harness-service";
import { normalizeOpencodeMessage } from "./opencode-normalizer";

export const createOpencodeHistory = (services: ReturnType<typeof createOpencodeHarnessService>) => ({
  getMessages: (ctx: HarnessContext, input: HarnessMessagesInput) =>
    services.run(ctx, async () => {
      const opencode = await services.get(ctx);
      const messages = await opencode.getSessionMessages(input.agentSessionId, input.cwd);
      return messages.map(normalizeOpencodeMessage);
    }),
  recoverMessages: (_ctx: HarnessContext, input: HarnessRecoveryInput) => recoverOpencodeMessages(input),
  listSessions: (ctx: HarnessContext, { cwd, cursor }: { cwd?: string; cursor?: string }) =>
    services.run(ctx, async (signal) => {
      if (!cwd) return { sessions: [] };
      return (await services.get(ctx)).listSessions(cwd, cursor, signal);
    }),
});
