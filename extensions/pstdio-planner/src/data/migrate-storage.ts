import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { cleanupAttentionTag } from "./cleanup-attention-tag";
import { cleanupLegacyTicketFields } from "./cleanup-legacy-ticket-fields";
import { cleanupLegacyWorkspaceStatus } from "./cleanup-legacy-workspace-status";
import { migrateTicketOrder } from "./migrate-ticket-order";

// The host already imported collection and project addresses. Preserve both
// until every old ticket can be read by the same Planner queries.
const ready = new WeakMap<object, Promise<void>>();
const runMigrations = (storage: ExtensionContextBase["storage"]) =>
  storage.records.migrate(5, async (previous, migration) => {
    if (previous >= 4) return;
    await cleanupLegacyWorkspaceStatus(storage);
    await cleanupAttentionTag(storage);
    await migrateTicketOrder(storage, migration);
    await cleanupLegacyTicketFields(storage);
  });

export const migratePlannerStorage = (ctx: Pick<ExtensionContextBase, "storage">) => {
  const existing = ready.get(ctx.storage);
  if (existing) return existing;
  const run = runMigrations(ctx.storage).catch((error: unknown) => {
    ready.delete(ctx.storage);
    throw error;
  });
  ready.set(ctx.storage, run);
  return run;
};
