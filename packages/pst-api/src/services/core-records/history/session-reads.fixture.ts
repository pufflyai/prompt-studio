import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { HistorySourceOwner } from "pst-db/sqlite";
import { historyItemId } from "./identity";
import { historyQueueSchema, historySessionSchema } from "./kinds";
import { createHistoryPublisher } from "./publisher";
import { workspacePrincipal, workspaceReadsFixture } from "./workspace-reads.fixture";

/** A real SQLite journal capture and publisher produce every normal session/queue snapshot. */
export const sessionReadsFixture = async () => {
  const base = await workspaceReadsFixture();
  const readers = new Set<ReturnType<typeof base.state.manager.core.historySessionReads>>();
  const publishers = new Set<ReturnType<typeof createHistoryPublisher>>();
  const publish = async (deviceId = "sender", owner: HistorySourceOwner = workspacePrincipal) => {
    const publisher = createHistoryPublisher({
      records: base.state.manager.records,
      journal: base.state.local.history,
      deviceId,
      owner,
    });
    publishers.add(publisher);
    return publisher.drain();
  };
  const stop = async () => {
    const results = await Promise.allSettled([
      ...[...readers].map((reader) => reader.close()),
      ...[...publishers].map((publisher) => publisher.close()),
    ]);
    readers.clear();
    publishers.clear();
    const failed = results.filter((result) => result.status === "rejected");
    if (failed.length)
      throw new AggregateError(
        failed.map((result) => result.reason),
        "Session fixture cleanup failed",
      );
  };
  return {
    base,
    publish,
    async checkpoint(id: string, content: unknown = { version: 1, messages: [{ role: "user", parts: [] }] }) {
      const bytes = Buffer.from(JSON.stringify(content));
      const path = join(base.home, `${id}.json`);
      await writeFile(path, bytes);
      return base.state.local.files.insert({
        id,
        project_id: "p",
        file_name: `${id}.json`,
        file_kind: "session",
        storage_path: path,
        size_bytes: bytes.byteLength,
        hash: createHash("sha256").update(bytes).digest("hex"),
        mime_type: "application/json",
      });
    },
    reader(signal?: AbortSignal) {
      const reader = base.state.manager.core.historySessionReads({
        identity: base.identity,
        projectWork: base.work,
        signal,
      });
      readers.add(reader);
      return reader;
    },
    async session(
      id = "session",
      options: {
        deviceId?: string;
        projectId?: string;
        queued?: boolean;
        workspaceId?: string | null;
        fileId?: string;
      } = {},
    ) {
      const projectId = options.projectId ?? "p";
      if (!base.state.local.projects.get(projectId))
        base.state.local.projects.create({ id: projectId, name: projectId });
      const input = {
        id,
        project_id: projectId,
        title: id,
        workspace_id: options.workspaceId ?? null,
        session_file_id: options.fileId ?? null,
      };
      if (options.queued) base.state.local.sessions.createQueued({ ...input, prompt: "First preview", model: "model" });
      else base.state.local.sessions.create(input);
      const deviceId = options.deviceId ?? "sender";
      await publish(deviceId);
      const records = base.state.manager.records.forOwner(base.owner(projectId));
      const sessionId = historyItemId("session", deviceId, id);
      const queueId = historyItemId("queue", deviceId, id);
      const value = historySessionSchema.parse((await records.get(sessionId))?.value);
      const queue = historyQueueSchema.parse((await records.get(queueId))?.value);
      return { id, deviceId, records, sessionId, queueId, value, queue };
    },
    async reopen() {
      await stop();
      await base.reopen();
    },
    async close() {
      const results = await Promise.allSettled([stop().then(() => undefined)]);
      try {
        await base.close();
      } catch (error) {
        results.push({ status: "rejected", reason: error });
      }
      const failed = results.filter((result) => result.status === "rejected");
      if (failed.length)
        throw new AggregateError(
          failed.map((result) => result.reason),
          "Session fixture cleanup failed",
        );
    },
  };
};
