import type { SessionMessage } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "../deps";
import type { SessionConversation } from "../session-conversation";
import type { ActiveSession } from "../session-store";
import type { SessionEventSink } from "../session-stream-connections";
import { createSessionStatusWriter, terminalSessionStatus } from "./session-stream-status";

type SessionRow = NonNullable<Awaited<ReturnType<SessionsRouteDeps["sessionService"]["get"]>>>;
export type SessionEntryRead = "aborted" | "replaced" | "drained";

type HistoryRead = { messages: SessionMessage[] | null } | { error: unknown };
type InactiveHistoryRead = { ownerVersion: number; result?: HistoryRead };

// A slow native history read must not hold up an owner published while it runs.
const createInactiveHistory = (
  read: () => Promise<SessionMessage[] | null>,
  wake: () => void,
  sink: SessionEventSink,
) => {
  let pending: InactiveHistoryRead | undefined;
  return async (ownerVersion: number) => {
    if (pending?.result) {
      const { result, ownerVersion: readVersion } = pending;
      pending = undefined;
      if (readVersion === ownerVersion) {
        if ("error" in result) throw result.error;
        if (result.messages) await sink.write("patch", { op: "replace", path: "/messages", value: result.messages });
        return true;
      }
    }
    if (!pending) {
      const readState: InactiveHistoryRead = { ownerVersion };
      pending = readState;
      void read().then(
        (messages) => {
          readState.result = { messages };
          wake();
        },
        (error) => {
          readState.result = { error };
          wake();
        },
      );
    }
    return false;
  };
};

export const followSessionRuns = async (
  id: string,
  projectId: string,
  deps: SessionsRouteDeps,
  sink: SessionEventSink,
  readHistory: () => Promise<SessionMessage[] | null>,
  readEntry: (entry: ActiveSession) => Promise<SessionEntryRead>,
  onHarnessAttached?: () => void,
) => {
  const { store } = deps.sessionService;
  let changed = Promise.withResolvers<void>();
  const wake = () => changed.resolve();
  const restore = createInactiveHistory(readHistory, wake, sink);
  const writeStatus = createSessionStatusWriter(sink);
  let rowVersion = 0;
  let ownerVersion = 0;
  let unseenOwner = store.get(id);
  let unseenConversation: SessionConversation | undefined;
  let snapshotVersion: number | undefined;
  let writes = Promise.resolve();
  const status = (row: SessionRow) => {
    writes = writeStatus(row);
    void writes.catch(wake);
    return writes;
  };
  const publishOwnerStatus = (row: SessionRow, owner: ActiveSession | null) => {
    // Closed owners drain before normal exit is shown. Explicit status changes can leave an owner open.
    if (!terminalSessionStatus(row.status) || (owner && !owner.conversation?.closed)) return status(row);
  };
  const stopRows = deps.eventBus.subscribe((event) => {
    const row = event.data as SessionRow;
    if (event.table !== "sessions" || row.id !== id) return;
    rowVersion++;
    if (event.op === "set" && row.project_id === projectId) void publishOwnerStatus(row, store.get(id));
    wake();
  });
  const stopStore = store.watchOwner(id, (change) => {
    if (change === "harness-attached") {
      onHarnessAttached?.();
      return;
    }
    const owner = store.get(id);
    if (owner) {
      ownerVersion++;
      // A replacement may exit before it has a conversation of its own.
      unseenConversation = unseenOwner?.conversation ?? unseenConversation;
      unseenOwner = owner;
    }
    wake();
  });
  const markSnapshot = (version: number) => {
    snapshotVersion = version;
    if (ownerVersion !== version) return;
    unseenOwner = null;
    unseenConversation = undefined;
  };
  const recoverSnapshot = async (version: number) => {
    // A fast run can start and stop while the reader is busy. Its owner still holds the transcript.
    const conversation = unseenOwner?.conversation ?? unseenConversation;
    if (conversation) {
      await sink.write("patch", { op: "replace", path: "/messages", value: conversation.getMessages() });
      markSnapshot(version);
    } else if (await restore(version)) markSnapshot(version);
  };
  const readOwner = async (entry: ActiveSession, row: SessionRow, readVersion: number) => {
    if (rowVersion === readVersion) await publishOwnerStatus(row, entry);
    return readEntry(entry);
  };
  sink.onAbort(wake);
  try {
    while (!sink.aborted) {
      const waiting = changed;
      const readVersion = rowVersion;
      const row = await deps.sessionService.get(id);
      if (sink.aborted || row?.project_id !== projectId) return;
      const entry = store.get(id);
      const version = ownerVersion;
      if (entry && snapshotVersion !== version) {
        const result = await readOwner(entry, row, readVersion);
        if (result === "aborted") return;
        if (result === "drained") markSnapshot(version);
        continue;
      }
      if (snapshotVersion !== version) await recoverSnapshot(version);
      const hasCurrentSnapshot = snapshotVersion === ownerVersion;
      if (rowVersion === readVersion && (hasCurrentSnapshot || !terminalSessionStatus(row.status))) await status(row);
      await waiting.promise;
      changed = Promise.withResolvers<void>();
    }
  } finally {
    sink.offAbort?.(wake);
    stopStore();
    stopRows();
    unseenOwner = null;
    unseenConversation = undefined;
    await writes;
  }
};
