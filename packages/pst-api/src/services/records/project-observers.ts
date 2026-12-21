import type { ChangeEvent, Schema } from "pstdio-records";
import { apiLogger } from "../../lib/logger";
import { createNumberNotifications } from "../core-records/resource-numbers/notifications";
import type { SpaceHandle } from "./service";
import type { ProjectRecordsChange, RecordsSpace, SpaceRecordsChange } from "./types";

export const kindRegistry = (schema: Schema) =>
  Object.entries(schema).map(([qualified, definition]) => {
    const at = qualified.indexOf("/");
    return {
      ownerId: qualified.slice(0, at),
      kind: qualified.slice(at + 1),
      indexes: structuredClone(definition.indexes ?? []),
    };
  });

export const createProjectObservers = (current: (handle: SpaceHandle) => boolean) => {
  const numbers = createNumberNotifications();
  const listeners = new Set<(event: ProjectRecordsChange) => void>();
  const spaceListeners = new Set<{
    projectId: string;
    listener: (event: SpaceRecordsChange, ids: readonly string[]) => void;
  }>();
  const publishSpace = (projectId: string, space: RecordsSpace, event: ChangeEvent) => {
    for (const entry of spaceListeners) {
      if (entry.projectId !== projectId) continue;
      try {
        entry.listener({ projectId, space: structuredClone(space), kinds: [...event.kinds], origin: event.origin }, [
          ...event.ids,
        ]);
      } catch (err) {
        apiLogger.warn({ err, event: "records.space_observer.failed" }, "Records space observer failed");
      }
    }
  };
  return {
    subscribeRenumbered: numbers.subscribe,
    prepareNotification: ({ projectId, space }: { projectId: string; space?: RecordsSpace }) =>
      !space || space.type === "project" ? numbers.forProject(projectId) : undefined,
    subscribe(listener: (event: ProjectRecordsChange) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeSpace(projectId: string, listener: (event: SpaceRecordsChange, ids: readonly string[]) => void) {
      const entry = { projectId, listener };
      spaceListeners.add(entry);
      return () => {
        spaceListeners.delete(entry);
      };
    },
    attach(projectId: string, handle: SpaceHandle, space?: RecordsSpace) {
      const exactSpace = structuredClone(space ?? { type: "project" as const });
      const stop = handle.replica.on((event) => {
        void handle.store
          .durable()
          .then(() => {
            if (!current(handle)) return;
            publishSpace(projectId, exactSpace, event);
            if (exactSpace.type !== "project") return;
            for (const listener of listeners) {
              try {
                listener({ projectId, kinds: [...event.kinds], origin: event.origin });
              } catch (err) {
                apiLogger.warn({ err, event: "records.project_observer.failed" }, "Project records observer failed");
              }
            }
          })
          .catch((err) =>
            apiLogger.warn(
              { err, event: "records.project_observer.durability_failed" },
              "Project records notification was not delivered",
            ),
          );
      });
      handle.disposers.add(() => {
        stop();
      });
    },
    clear: () => {
      numbers.clear();
      listeners.clear();
      spaceListeners.clear();
    },
  };
};
