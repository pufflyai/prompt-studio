import { and, eq, isNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { session_queue_entries } from "../db/schemas.sqlite";
import type { UpdateInput } from "./session-queue-entries";

class PendingSwapFailed extends Error {}
export const swapPending = (
  db: DbClient,
  firstQueuePosition: number,
  firstInput: UpdateInput,
  secondQueuePosition: number,
  secondInput: UpdateInput,
) => {
  try {
    return db.transaction((tx) => {
      const timestamp = new Date().toISOString();
      const [firstUpdated] = tx
        .update(session_queue_entries)
        .set({ ...firstInput, revision: crypto.randomUUID(), updated_at: timestamp })
        .where(
          and(
            eq(session_queue_entries.queue_position, firstQueuePosition),
            isNull(session_queue_entries.dispatch_started_at),
            isNull(session_queue_entries.steering_delivery_json),
          ),
        )
        .returning()
        .all();
      if (!firstUpdated) return false;
      const [secondUpdated] = tx
        .update(session_queue_entries)
        .set({ ...secondInput, revision: crypto.randomUUID(), updated_at: timestamp })
        .where(
          and(
            eq(session_queue_entries.queue_position, secondQueuePosition),
            isNull(session_queue_entries.dispatch_started_at),
            isNull(session_queue_entries.steering_delivery_json),
          ),
        )
        .returning()
        .all();
      if (!secondUpdated) throw new PendingSwapFailed();
      return true;
    });
  } catch (error) {
    if (error instanceof PendingSwapFailed) return false;
    throw error;
  }
};
