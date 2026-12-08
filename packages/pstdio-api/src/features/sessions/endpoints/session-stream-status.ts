import type { SessionEventSink } from "../session-stream-connections";

export const terminalSessionStatus = (status: string) =>
  ["completed", "failed", "cancelled", "disconnected"].includes(status);

export const createSessionStatusWriter = (sink: SessionEventSink) => {
  let latest: string | undefined;
  let writing = Promise.resolve();
  return (session: { status: string; last_request_started?: string | null }) => {
    const value = { status: session.status, startedAt: session.last_request_started ?? null };
    const key = JSON.stringify(value);
    if (sink.aborted || key === latest) return writing;
    latest = key;
    writing = writing.then(() => sink.write("patch", { op: "replace", path: "/session_status", value }));
    return writing;
  };
};
