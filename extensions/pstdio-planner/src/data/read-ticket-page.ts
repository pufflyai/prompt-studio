import { setImmediate } from "node:timers/promises";
import type { CommandContext, RecordModelReadAt } from "@pstdio/sdk/extensions";

const staleRevision = (error: unknown) =>
  error instanceof Error &&
  (error.message === "model_read_stale" ||
    error.message === "model_source_changed" ||
    ("code" in error && (error.code === "model_read_stale" || error.code === "model_source_changed")) ||
    error.message === "Query revision is stale; restart the query" ||
    error.message === "Collection query revision is stale; restart the query");

export const readStableTicketPage = async <T>(pinned: boolean, read: () => Promise<T>, signal?: AbortSignal) => {
  let canRestart = !pinned;
  while (true) {
    signal?.throwIfAborted();
    try {
      const page = await read();
      signal?.throwIfAborted();
      return page;
    } catch (error) {
      signal?.throwIfAborted();
      if (!canRestart || !staleRevision(error)) throw error;
      // Renderers use cancellation-scoped storage reads. Without a command signal, restart once.
      canRestart = signal !== undefined;
      // Sync can invalidate successive reads. Yield to writes and cancellation before starting fresh.
      await setImmediate(undefined, { signal });
    }
  }
};

export const readTicketPage = <T extends { revision: RecordModelReadAt }>(
  ctx: Pick<CommandContext, "storage" | "signal">,
  cursor: string | undefined,
  read: () => Promise<T>,
) =>
  readStableTicketPage(
    Boolean(cursor),
    async () => {
      const page = await read();
      ctx.signal.throwIfAborted();
      await ctx.storage.records.readModels.validate({ at: page.revision }, { signal: ctx.signal });
      return page;
    },
    ctx.signal,
  );
