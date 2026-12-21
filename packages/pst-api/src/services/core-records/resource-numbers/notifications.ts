import type { ResourceRenumberedEvent } from "pst-api-contracts/extension-kernel";
import type { RecordState, StoreOptions, StoreReadView } from "pstdio-records";
import { apiLogger } from "../../../lib/logger";
import { numberIdentity, parseNumber } from "./model";

type Listener = (projectId: string, event: ResourceRenumberedEvent) => void;

type Prepare = NonNullable<StoreOptions["prepareNotification"]>;
function collectChanges(projectId: string, read: StoreReadView, puts: readonly RecordState[]) {
  const events: ResourceRenumberedEvent[] = [];
  for (const row of puts) {
    // Only changed numbers retain an old shorthand. A cold adoption of
    // ordinary numbers needs no per-item lookups or initial notifications.
    if (
      row.kind !== "core/resource-number" ||
      row.vdeleted ||
      row.val.removed ||
      !Array.isArray(row.val.aliases) ||
      !row.val.aliases.length
    )
      continue;
    const previous = read.get(row.id);
    if (!previous || previous.vdeleted || previous.val.removed || previous.kind !== row.kind) continue;
    const value = parseNumber(row.val);
    const { shorthand } = numberIdentity(value);
    const previousShorthand = numberIdentity(parseNumber(previous.val)).shorthand;
    if (previousShorthand === shorthand) continue;
    events.push({
      resource: { projectId, extensionId: value.extensionId, type: value.resourceKind, id: value.resourceId },
      previousShorthand,
      shorthand,
    });
  }
  return events;
}
export const createNumberNotifications = () => {
  const listeners = new Set<Listener>();
  const forProject =
    (projectId: string): Prepare =>
    (read, puts) => {
      if (!listeners.size) return;
      const events = collectChanges(projectId, read, puts);
      if (!events.length) return;
      return () => {
        for (const event of events)
          for (const listener of listeners) {
            try {
              listener(projectId, event);
            } catch (err) {
              apiLogger.warn(
                { err, event: "records.renumbered.failed", projectId },
                "Resource number notification failed",
              );
            }
          }
      };
    };
  return {
    forProject,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => listeners.clear(),
  };
};
