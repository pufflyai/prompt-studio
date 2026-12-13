import { apiLogger } from "../../lib/logger";
import type { ProjectExtensionRuntimeCatalogObserver } from "./project-extension-runtime-catalog";

const notify = (run: () => void) => {
  try {
    run();
  } catch (err) {
    try {
      apiLogger.warn(
        { err, event: "extensions.runtime_catalog.notification_failed" },
        "Runtime publication notification failed",
      );
    } catch {
      // Reporting a failed notification cannot invalidate an already committed runtime.
    }
  }
};

export const reportRuntimeCleanupFailure = (projectId: string, failures: unknown[]) =>
  notify(() =>
    apiLogger.error(
      { project_id: projectId, err: new AggregateError(failures), event: "extensions.runtime_catalog.cleanup_failed" },
      "Published runtime cleanup failed",
    ),
  );

/** These effects run after the visible-state commit and cannot turn it into a failed installation. */
export const notifyRuntimePublished = (input: {
  observer?: ProjectExtensionRuntimeCatalogObserver;
  projectId: string;
  generation: number;
  loadCount: number;
  startedAt: number;
  reason: string;
  sourceCount: number;
}) => {
  const { projectId, generation, loadCount } = input;
  notify(() => input.observer?.onPublish?.({ projectId, generation, loadCount }));
  notify(() =>
    apiLogger.info(
      {
        duration_ms: Math.round(performance.now() - input.startedAt),
        event: "extensions.runtime_catalog.published",
        generation,
        project_id: projectId,
        reason: input.reason,
        source_count: input.sourceCount,
      },
      "Published project extension runtime snapshot",
    ),
  );
};
