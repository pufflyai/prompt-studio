import {
  createPreparationHandler,
  discoverExtensionPackages,
  fingerprintExtensionSource,
  hashExtensionSource,
  type PreparationHandler,
} from "pst-extensions/preparation-sources";
import { recoverPreparedInstalls } from "./extension-install-records";
import { listExtensionSourcesInWorker } from "./extension-source-list";
import { disposePreparationStage, recoverPreparationStages } from "./preparation-stages";
import { disposePreparationWatcher, updatePreparationWatcher } from "./preparation-watchers";

const localTasks = {
  "source.hash": (input: { sourcePath: string }) => hashExtensionSource(input.sourcePath),
  "source.fingerprint": (input: { sourcePaths: string[] }) => input.sourcePaths.map(fingerprintExtensionSource),
  "source.discover": (input: { root: string }) => discoverExtensionPackages(input.root),
  "source.list": listExtensionSourcesInWorker,
  "watch.update": (input: Parameters<typeof updatePreparationWatcher>[0]) => updatePreparationWatcher(input),
  "watch.dispose": (input: { id: string }) => disposePreparationWatcher(input.id),
  "checkout.dispose": (input: { id: string }) => disposePreparationStage(input.id),
  "lifecycle.cleanup": async () => {
    await recoverPreparedInstalls(true);
    recoverPreparationStages(true);
  },
};

const handleLocalTask = createPreparationHandler(localTasks);

// Keep watches and recovery with the worker, even while the installer or
// compiler loads. The handler checks cancellation again before executing.
export const createWorkerHandler =
  (load = () => import("./extension-preparation-tasks")): PreparationHandler =>
  async (task, input, signal) => {
    signal.throwIfAborted();
    if (Object.hasOwn(localTasks, task)) return handleLocalTask(task, input, signal);
    const { handlePreparationTask } = await load();
    signal.throwIfAborted();
    return handlePreparationTask(task, input, signal);
  };

export const handleWorkerTask = createWorkerHandler();
