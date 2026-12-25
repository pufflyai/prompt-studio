import { configureExtensionPreparationWorker, isPreparationHost, runExtensionPreparation } from "pst-extensions";
import type { hashExtensionSource } from "pst-extensions/authoring";
import { createPreparationClient, createPreparationWorker } from "pst-extensions/preparation-client";
import { isPackagedRuntime } from "pst-paths";

const createWorker = () =>
  createPreparationWorker(
    new URL(
      isPackagedRuntime()
        ? "./packages/pst-api/src/features/extensions/extension-preparation-worker.js"
        : "./extension-preparation-worker.ts",
      import.meta.url,
    ),
  );
export const configureAppPreparation = () => {
  if (!isPreparationHost) return;
  configureExtensionPreparationWorker(createWorker, async (homes) => {
    const cleanup = createPreparationClient(createWorker);
    try {
      for (const { home, env } of homes) await cleanup.run("lifecycle.cleanup", { env }, { home });
    } finally {
      await cleanup.stop();
    }
  });
};
configureAppPreparation();
export const hashExtensionSourceAsync = async (sourcePath: string) => {
  if (!isPreparationHost) {
    const { hashExtensionSource } = await import("pst-extensions/authoring");
    return hashExtensionSource(sourcePath);
  }
  return runExtensionPreparation<ReturnType<typeof hashExtensionSource>>("source.hash", { sourcePath });
};

export { runExtensionPreparation };
