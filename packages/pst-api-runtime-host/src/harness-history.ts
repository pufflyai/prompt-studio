import type { RuntimeHarnessRecord } from "pst-extensions";
import type { createHarnessCallOwnership } from "./harness-process-ownership";
import type { HarnessHandle } from "./harness-registry";

export const createHarnessHistory = (
  provider: RuntimeHarnessRecord["provider"],
  calls: ReturnType<typeof createHarnessCallOwnership>,
): Pick<HarnessHandle, "listSessions" | "getMessages" | "recoverMessages"> => ({
  listSessions: provider.listSessions
    ? (input, options) => calls.once(options, (context) => provider.listSessions!(context, input), input)
    : undefined,
  getMessages: async (input, options) =>
    provider.getMessages ? calls.once(options, (context) => provider.getMessages!(context, input), input) : [],
  recoverMessages: async (input, options) =>
    provider.recoverMessages
      ? calls.once(options, (context) => provider.recoverMessages!(context, input), input)
      : { kind: "recovered", messages: [...input.knownMessages] },
});
