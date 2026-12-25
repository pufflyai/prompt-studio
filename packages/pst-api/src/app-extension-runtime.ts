import type { ProjectExtensionRuntimeCatalog } from "./features/extensions/project-extension-runtime-catalog";

/** The app owns the catalog; independently created watcher runtimes only borrow it. */
export const createAppExtensionRuntime = <Runtime extends { dispose(): Promise<void> }>(
  runtime: Runtime,
  catalog: Pick<ProjectExtensionRuntimeCatalog, "close">,
) => ({
  ...runtime,
  async dispose() {
    const stopped = await Promise.allSettled([
      Promise.resolve().then(() => runtime.dispose()),
      Promise.resolve().then(() => catalog.close()),
    ]);
    const failures = stopped.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, "Extension runtime shutdown failed");
  },
});
