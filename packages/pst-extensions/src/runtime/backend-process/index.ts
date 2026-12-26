export { runBundleChild } from "../bundle-entry-child";
export { mapHostContext, markHostContext } from "../runner/host-context";
export {
  closeBackendWorkers,
  primeAcceptedExtensionBackend,
  readBackendDefinitionReadCount,
  restartBackendWorker,
} from "./backend-workers";
export { uncoveredContextFunctions } from "./context-surface-coverage";
export { prepareBackendHandler } from "./hydrate";
export { backendWorkerCommand, createBackendWorkerPool } from "./pool";
export {
  BACKEND_PROTOCOL_VERSION,
  type BackendHandlerRef,
  HANDLER_MARKER,
  isBackendHandlerRef,
  recordBackendStop,
  waitForBackendStop,
} from "./protocol";
export { type BackendInvocation, BackendUnavailableError, type BackendWorker, startBackendWorker } from "./supervisor";
export type { BackendSurface, SurfaceStep } from "./surface";
export { SurfaceCallRejectedError } from "./surface";
export { runBackendWorker } from "./worker";
export { readProcesses as readProcessIdentities } from "./worker-tree-rows";
