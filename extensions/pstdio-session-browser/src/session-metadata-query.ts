import {
  type ChatRendererSnapshot,
  type CommandContext,
  createScopedQueryClient,
  type SessionMetadataChange,
} from "@pstdio/sdk/extensions";
import { nativeSubmissionObservationId } from "./native-submission";
import { readSessionSnapshot } from "./snapshot";

export const createSessionMetadataQuery = (
  ctx: CommandContext,
  id: string,
  clocks: () => { queue: number; run: number },
) => {
  const root = createScopedQueryClient({
    runtimeId: ctx.invocationId,
    projectId: ctx.projectId,
    extensionId: ctx.extensionId,
  });
  let previous: Awaited<ReturnType<typeof readSessionSnapshot>>["reads"] | undefined;
  const changes = new Map<string, number>([["session", 0]]);
  let revision = 0;
  let ready = Promise.resolve();
  const query = root.query({
    id: "session.metadata",
    resourceKey: id,
    subscribe(invalidate) {
      const controller = new AbortController();
      const signal = AbortSignal.any([ctx.signal, controller.signal]);
      const changed = (field: SessionMetadataChange | "storage") => {
        changes.set(field, ++revision);
        invalidate();
      };
      // The host subscribes before resolving link/provider owners. Await it before the finite read.
      const observation = ctx.sessions.observeMetadata(id, changed, { signal });
      ready = observation.then(() => {});
      // Admission can reject after the last reader leaves. Keep the original rejection for reads.
      void ready.catch(() => {});
      const stop = ctx.storage.records.watch(
        { kind: "native-inputs", where: { id: nativeSubmissionObservationId(ctx, id) }, limit: 1 },
        // An empty initial window is the baseline. Markers are only ever upserted.
        ({ seq, rows }) => {
          if (seq > 1 || rows.length) changed("storage");
        },
        { signal },
      );
      return () => {
        // The signal owns metadata cleanup, including setup that has not returned its handle yet.
        // Calling a returned close after abort can race the host revoking that callback.
        controller.abort();
        stop();
      };
    },
    async read(signal) {
      await ready;
      signal.throwIfAborted();
      const marks = [...changes];
      const changed = new Set(changes.keys());
      const readAt = clocks();
      const result = await readSessionSnapshot(ctx, id, undefined, { messages: false, previous, changes: changed });
      signal.throwIfAborted();
      return { ...result, readAt, marks };
    },
  });
  return {
    query,
    observe(wake: () => void) {
      // Host notifications only wake the watch loop. Automatic reads would inherit
      // the notification callback's scope and could outlive it.
      const stopInvalidation = query.subscribeInvalidation(wake);
      const release = query.subscribe(() => {}, { automatic: false });
      return () => {
        stopInvalidation();
        release();
      };
    },
    accepted(
      result: NonNullable<ReturnType<typeof query.getSnapshot>["data"]>,
      queued: NonNullable<typeof previous>["queued"],
    ) {
      previous = { ...result.reads, queued };
      for (const [field, mark] of result.marks) if (changes.get(field) === mark) changes.delete(field);
    },
    refresh(field: "session" | "queue") {
      changes.set(field, ++revision);
      query.invalidate();
    },
    dispose: root.dispose,
  };
};

export type SessionMetadata = NonNullable<
  ReturnType<ReturnType<typeof createSessionMetadataQuery>["query"]["getSnapshot"]>["data"]
>;

export const retainCurrentMetadata = (
  snapshot: ChatRendererSnapshot,
  result: SessionMetadata,
  followsConversation: boolean,
  runClock: number,
) => {
  if (followsConversation || !result.sessionRead || runClock !== result.readAt.run) {
    delete snapshot.streaming;
    delete snapshot.streamingStartedAt;
  }
  // Reused native controls must not overwrite a newer finite read while a harness hint is pending.
  if (!result.sessionRead && !result.marks.some(([field]) => field === "harness")) {
    delete snapshot.harness;
    delete snapshot.decisions;
  }
};
