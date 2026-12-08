import { notifyManager, type QueryClient } from "@tanstack/query-core";
import type { QueryEntry } from "./scoped-query-entry";
import type { createQueryLedger } from "./scoped-query-ledger";
import type { createQueryReadOptions } from "./scoped-query-read-options";

/** Preserve both queryFn and cache-commit revision fences while yielding repeated background reads. */
export const runScopedQueryRead = async <T>(input: {
  client: QueryClient;
  entry: QueryEntry;
  options: ReturnType<typeof createQueryReadOptions<T>>;
  ledger: ReturnType<typeof createQueryLedger<T>>;
  signal: AbortSignal;
  assertOpen(): void;
  needsFollowUp(error?: unknown): boolean;
  beforeRepeat(signal: AbortSignal): Promise<void>;
}) => {
  const current = () => {
    input.assertOpen();
    input.signal.throwIfAborted();
  };
  const repeat = async () => {
    notifyManager.batch(() => input.entry()?.invalidate());
    await input.beforeRepeat(input.signal);
    current();
  };
  for (;;) {
    current();
    try {
      const value = await input.client.fetchQuery<T>(input.options);
      current();
      if (!input.needsFollowUp()) return input.ledger.resolve(value);
      await repeat();
      if (!input.needsFollowUp()) return input.ledger.resolve(value);
    } catch (error) {
      current();
      if (!input.needsFollowUp(error)) return input.ledger.recover(error);
      await repeat();
      if (!input.needsFollowUp(error)) return input.ledger.recover(error);
    }
  }
};
