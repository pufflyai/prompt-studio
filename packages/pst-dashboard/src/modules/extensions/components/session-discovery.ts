import type { NativeSessionPage } from "@pstdio/sdk/api";

interface Source {
  workspaceId: string;
  cursor?: string;
}

// Bound simultaneous native processes. A whole page may already be linked to Prompt Studio.
export const discoverSessions = async (
  sources: Source[],
  list: (source: Source) => Promise<NativeSessionPage>,
  signal: AbortSignal,
) => {
  const pending = [...sources];
  const sessions: (NativeSessionPage["sessions"][number] & { workspaceId: string })[] = [];
  const failures = new Set<string>();
  const next: Source[] = [];
  while (pending.length && !sessions.length) {
    signal.throwIfAborted();
    const batch = pending.splice(0, 3);
    const results = await Promise.allSettled(batch.map(list));
    signal.throwIfAborted();
    for (const [index, result] of results.entries()) {
      const { workspaceId, cursor } = batch[index]!;
      if (result.status === "rejected") {
        failures.add(result.reason instanceof Error ? result.reason.message : String(result.reason));
        continue;
      }
      const { sessions: items, nextCursor } = result.value;
      sessions.push(...items.map((item) => ({ ...item, workspaceId })));
      if (nextCursor && nextCursor !== cursor) {
        (items.length ? next : pending).push({ workspaceId, cursor: nextCursor });
      }
    }
  }
  return { sessions, failures: [...failures], next: [...pending, ...next] };
};
