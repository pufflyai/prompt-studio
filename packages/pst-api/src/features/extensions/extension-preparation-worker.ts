import { startPreparationWorker } from "pst-extensions/preparation-sources";
import { traceSetupPhase } from "../../lib/setup-phase";
import { recoverPreparedInstalls } from "./extension-install-records";
import { handleWorkerTask } from "./extension-preparation-dispatch";
import { recoverPreparationStages } from "./preparation-stages";
import { disposePreparationWatchers } from "./preparation-watchers";

// Preview settings belong to the worker environment. The server applies a
// per-job environment before dispatching the first compiler operation.
import "./webview-build-options";

const homes = new Set<string>();
startPreparationWorker(async (task, input, signal) => {
  const home = process.env.PSTDIO_HOME!;
  if (!homes.has(home)) {
    await recoverPreparedInstalls();
    recoverPreparationStages();
    homes.add(home);
  }
  return traceSetupPhase("extension.preparation", { task }, () => handleWorkerTask(task, input, signal));
}, disposePreparationWatchers);
