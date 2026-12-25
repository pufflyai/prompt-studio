import { and, count, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { session_queue_entries as queue, sessions } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";
import { createSqliteQueueService } from "./queue";

type Session = typeof sessions.$inferSelect;
type NewSession = Pick<typeof sessions.$inferInsert, "title"> &
  Partial<Omit<typeof sessions.$inferInsert, "title" | "created_at" | "updated_at">>;
type NewQueuedSession = NewSession & {
  prompt: string;
  model?: string | null;
  attachments_json?: typeof queue.$inferInsert.attachments_json;
};
const active = ["in_progress", "awaiting_input"] as const;

export const createSqliteSessionsService = (db: CoreClient) => {
  const create = (input: NewSession) => {
    const stamp = now();
    return db
      .insert(sessions)
      .values({ ...input, id: input.id ?? crypto.randomUUID(), created_at: stamp, updated_at: stamp })
      .returning()
      .get()!;
  };
  return {
    create,
    get: (id: string) => db.select().from(sessions).where(eq(sessions.id, id)).get() ?? null,
    list: (projectId: string) =>
      db
        .select()
        .from(sessions)
        .where(and(eq(sessions.project_id, projectId), eq(sessions.archived, false)))
        .orderBy(sessions.created_at)
        .all(),
    listActive: () =>
      db
        .select()
        .from(sessions)
        .where(inArray(sessions.status, [...active]))
        .all(),
    countActive: () =>
      db
        .select({ value: count() })
        .from(sessions)
        .where(inArray(sessions.status, [...active]))
        .get()?.value ?? 0,
    createQueued(input: NewQueuedSession) {
      return db.transaction(
        (tx) => {
          const { prompt, model, attachments_json, ...sessionInput } = input;
          const session = createSqliteSessionsService(tx).create({ ...sessionInput, status: "queued" });
          const entry = createSqliteQueueService(tx).create({
            session_id: session.id,
            prompt,
            model,
            attachments_json,
            params_json: input.params_json,
          });
          return { session, entry };
        },
        { behavior: "immediate" },
      );
    },
    claimQueued(id: string, position: number) {
      return db.transaction(
        (tx) => {
          const session = tx
            .select()
            .from(sessions)
            .where(and(eq(sessions.id, id), eq(sessions.status, "queued")))
            .get();
          const entry = tx
            .select()
            .from(queue)
            .where(
              and(
                eq(queue.queue_position, position),
                eq(queue.session_id, id),
                isNull(queue.dispatch_started_at),
                isNull(queue.steering_delivery_json),
              ),
            )
            .get();
          if (!session || !entry) return null;
          const first = tx
            .select({ queue_position: queue.queue_position })
            .from(queue)
            .where(
              and(eq(queue.session_id, id), isNull(queue.dispatch_started_at), isNull(queue.steering_delivery_json)),
            )
            .orderBy(queue.queue_position)
            .limit(1)
            .get();
          if (first?.queue_position !== position) return null;
          createSqliteQueueService(tx).markDispatchStarted(position);
          const stamp = now();
          return tx
            .update(sessions)
            .set({ status: "in_progress", last_request_started: stamp, last_request_ended: null, updated_at: stamp })
            .where(eq(sessions.id, id))
            .returning()
            .get()!;
        },
        { behavior: "immediate" },
      );
    },
    updateStatus(
      id: string,
      status: Session["status"],
      guards: { expectedStatus?: Session["status"]; expectedStartedAt?: string | null } = {},
    ) {
      const stamp = now();
      let startedCondition: SQL | undefined;
      if (guards.expectedStartedAt === null) startedCondition = isNull(sessions.last_request_started);
      else if (guards.expectedStartedAt !== undefined)
        startedCondition = eq(sessions.last_request_started, guards.expectedStartedAt);
      return (
        db
          .update(sessions)
          .set({
            status,
            updated_at: stamp,
            ...(!active.includes(status as (typeof active)[number]) && status !== "queued"
              ? { last_request_ended: stamp }
              : {}),
          })
          .where(
            and(
              eq(sessions.id, id),
              guards.expectedStatus ? eq(sessions.status, guards.expectedStatus) : undefined,
              startedCondition,
            ),
          )
          .returning()
          .get() ?? null
      );
    },
    archive: (id: string) =>
      db.update(sessions).set({ archived: true, updated_at: now() }).where(eq(sessions.id, id)).returning().get() ??
      null,
    remove: (id: string) => db.delete(sessions).where(eq(sessions.id, id)).returning().get() ?? null,
  };
};
