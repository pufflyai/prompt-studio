// The source worker needs filesystem access and the message protocol without
// initializing the compiler, extension host or authoring toolchain.
export { createExtensionSourceWatcher } from "../authoring/extension-source-watcher";
export { fingerprintExtensionSource, hashExtensionSource } from "../authoring/hash-extension-source";
export { discoverExtensionPackages } from "./discovery";
export {
  createPreparationHandler,
  type PreparationHandler,
  publishPreparationEvent,
  startPreparationWorker,
} from "./preparation-server";
export { readAcceptedRevision } from "./prepared-revision";
