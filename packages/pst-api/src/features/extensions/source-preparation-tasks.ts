import { validateCandidateInWorker } from "./extension-candidate";
import { checkExtensionRoots, checkExtensionSource } from "./extension-runtime";
import {
  inspectManagedWebviewBuildInputsAsync,
  prepareManagedWebviewBuildSource,
} from "./extension-webview-build-source";
import { buildExtensionWebview } from "./extension-webview-builder";
import { inspectWebviewLoadKeyInWorker, inspectWebviewSourceInWorker } from "./extension-webview-source-inspection";
import { prepareWebviewArtifact, prepareWebviewArtifacts } from "./prepared-webview";
import { matchesPreparedReleaseSource } from "./release-working-copy";

// The compiled host fingerprints this module and the runtime compiler. Keep source
// validation and webview compilation here, independent of installer and watcher tasks.
export const sourcePreparationTasks = {
  "source.check": async (input: {
    sourcePath: string;
    extensionsRoot: string;
    options?: Parameters<typeof checkExtensionSource>[2];
  }) =>
    JSON.parse(
      JSON.stringify(await checkExtensionSource(input.sourcePath, input.extensionsRoot, input.options)),
    ) as Awaited<ReturnType<typeof checkExtensionSource>>,
  "source.check-roots": async (input: { paths: string[]; options?: Parameters<typeof checkExtensionRoots>[1] }) =>
    JSON.parse(JSON.stringify(await checkExtensionRoots(input.paths, input.options))) as Awaited<
      ReturnType<typeof checkExtensionRoots>
    >,
  "source.inspect": inspectWebviewSourceInWorker,
  "source.matches-release": matchesPreparedReleaseSource,
  "source.webview-key": inspectWebviewLoadKeyInWorker,
  "source.validate": validateCandidateInWorker,
  "webview.inspect": inspectManagedWebviewBuildInputsAsync,
  "webview.prepare": prepareManagedWebviewBuildSource,
  "webview.artifact": prepareWebviewArtifact,
  "webview.artifacts": prepareWebviewArtifacts,
  "webview.build": (input: Parameters<typeof buildExtensionWebview>[0], signal: AbortSignal) =>
    buildExtensionWebview({ ...input, signal }),
};
