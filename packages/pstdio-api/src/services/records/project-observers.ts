import type { Schema } from "pstdio-records";
import { apiLogger } from "../../lib/logger";
import type { SpaceHandle } from "./service";
import type { ProjectRecordsChange } from "./types";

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
  const listeners = new Set<(event: ProjectRecordsChange) => void>();
  return {
    subscribe(listener: (event: ProjectRecordsChange) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attach(projectId: string, handle: SpaceHandle) {
      const stop = handle.replica.on((event) => {
        void handle.store
          .durable()
          .then(() => {
            if (!current(handle)) return;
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
      listeners.clear();
    },
  };
};
