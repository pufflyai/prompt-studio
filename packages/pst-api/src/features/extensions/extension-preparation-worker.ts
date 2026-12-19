import {
  createPreparationHandler,
  serializePreparationError,
  startPreparationWorker,
} from "pstdio-extensions/preparation-server";
import { runtimePreparationTasks } from "pstdio-extensions/preparation-worker";
import { traceSetupPhase } from "../../lib/setup-phase";
import { listExtensionSourcesInWorker } from "./discover-extension-sources";
import { validateCandidateInWorker } from "./extension-candidate";
import { extensionInstallConcurrency } from "./extension-install-concurrency";
import { inspectExtensionInstallResources } from "./extension-install-resources";
import {
  activatePreparedInstall,
  assertPreparedInstallOwned,
  recoverPreparedInstalls,
  settlePreparedInstallOnWorker,
} from "./extension-install-transaction";
import { checkExtensionRoots, checkExtensionSource } from "./extension-runtime";
import { createSharedNamedSourceCheckout } from "./extension-source-checkout";
import { removeInstalledSourceFiles } from "./extension-source-removal";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import {
  inspectManagedWebviewBuildInputsAsync,
  prepareManagedWebviewBuildSource,
} from "./extension-webview-build-source";
import { buildExtensionWebview } from "./extension-webview-builder";
import { inspectWebviewLoadKeyInWorker, inspectWebviewSourceInWorker } from "./extension-webview-source-inspection";
import { installExtensionSource } from "./install-extension-source";
import type { PreparedNamedInstallSource } from "./install-extension-source-types";
import { disposePreparationStage, recoverPreparationStages } from "./preparation-stages";
import {
  disposePreparationWatcher,
  disposePreparationWatchers,
  updatePreparationWatcher,
} from "./preparation-watchers";
import { prepareWebviewArtifact, prepareWebviewArtifacts } from "./prepared-webview";
import { type PreparePublishedInput, preparePublishedExtension } from "./publication/prepare";
import { matchesPreparedReleaseSource } from "./release-working-copy";
import { warmExtensionRelease } from "./warm-extension-release";

const prepareCheckout = async (
  input: {
    names: string[];
    id: string;
    options: Pick<
      NonNullable<Parameters<typeof createSharedNamedSourceCheckout>[1]>,
      "ref" | "hostReleaseRef" | "extensionApiMode" | "initial"
    >;
  },
  signal: AbortSignal,
) => {
  const checkout = await createSharedNamedSourceCheckout(input.names, { ...input.options, signal, leaseId: input.id });
  try {
    const sources: Record<string, PreparedNamedInstallSource> = {};
    for (const name of input.names)
      sources[name] = await checkout.prepareNamedSource(name, "", input.options.ref, signal);
    checkout.retain?.();
    return { id: input.id, sources };
  } catch (error) {
    checkout.cleanup();
    throw error;
  }
};
const handle = createPreparationHandler({
  ...runtimePreparationTasks,
  "lifecycle.cleanup": async () => {
    await recoverPreparedInstalls(true);
    recoverPreparationStages(true);
  },
  "source.list": listExtensionSourcesInWorker,
  "source.remove": (input: { sourcePath: string }) => {
    runtimePreparationTasks["runtime.forget"](input);
    removeInstalledSourceFiles(input.sourcePath);
  },
  "release.prefetch": warmExtensionRelease,
  "install.fingerprint": ({ path }: { path: string }) => fingerprintUpgradeWorkingTree(path, { ignoreGit: true }),
  "install.resources": inspectExtensionInstallResources,
  "published.prepare": async (
    input: Omit<PreparePublishedInput, "bytes" | "signal"> & { bytes: ArrayBuffer },
    signal: AbortSignal,
  ) =>
    JSON.parse(
      JSON.stringify(await preparePublishedExtension({ ...input, bytes: new Blob([input.bytes]), signal })),
    ) as Awaited<ReturnType<typeof preparePublishedExtension>>,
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
  "checkout.shared": prepareCheckout,
  "checkout.dispose": (input: { id: string }) => {
    disposePreparationStage(input.id);
  },
  "watch.update": (input: Parameters<typeof updatePreparationWatcher>[0]) => updatePreparationWatcher(input),
  "watch.dispose": (input: { id: string }) => disposePreparationWatcher(input.id),
  "install.settle": (input: { transaction: Parameters<typeof settlePreparedInstallOnWorker>[0]; commit: boolean }) =>
    settlePreparedInstallOnWorker(input.transaction, input.commit),
  "install.activate": (input: { transaction: Parameters<typeof activatePreparedInstall>[0] }) =>
    activatePreparedInstall(input.transaction),
  "install.assert": (input: { transaction: Parameters<typeof assertPreparedInstallOwned>[0] }) =>
    assertPreparedInstallOwned(input.transaction),
  "install.batch": async (inputs: Parameters<typeof installExtensionSource>[0][], signal: AbortSignal) => {
    const results = new Array<{ value: unknown } | { error: ReturnType<typeof serializePreparationError> }>(
      inputs.length,
    );
    type Reservation = Parameters<typeof installExtensionSource>[0]["reservation"];
    const active = new Map<Promise<void>, Reservation>();
    const overlap = (left: readonly string[], right: readonly string[]) =>
      left.some((a) => right.some((b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)));
    for (const [index, input] of inputs.entries()) {
      const reservation = input.reservation;
      const conflicts = (other: Reservation) =>
        !reservation ||
        !other ||
        overlap(reservation.writes, [...other.reads, ...other.writes]) ||
        overlap(reservation.reads, other.writes);
      while (active.size >= extensionInstallConcurrency || [...active.values()].some(conflicts))
        await Promise.race(active.keys());
      let done: Promise<void>;
      done = (async () => {
        signal.throwIfAborted();
        try {
          results[index] = {
            value: JSON.parse(JSON.stringify(await installExtensionSource({ ...input, signal }))),
          };
        } catch (error) {
          results[index] = { error: serializePreparationError(error) };
        }
      })().finally(() => active.delete(done));
      active.set(done, reservation);
    }
    await Promise.all(active.keys());
    return results;
  },
  install: async (input: Parameters<typeof installExtensionSource>[0], signal: AbortSignal) =>
    JSON.parse(JSON.stringify(await installExtensionSource({ ...input, signal }))) as Awaited<
      ReturnType<typeof installExtensionSource>
    >,
  "webview.inspect": (input, signal) => inspectManagedWebviewBuildInputsAsync(input, signal),
  "webview.prepare": prepareManagedWebviewBuildSource,
  "webview.artifact": prepareWebviewArtifact,
  "webview.artifacts": prepareWebviewArtifacts,
  "webview.build": (input: Parameters<typeof buildExtensionWebview>[0], signal: AbortSignal) =>
    buildExtensionWebview({ ...input, signal }),
});
const homes = new Set<string>();
startPreparationWorker(
  async (task, input, signal) => {
    const home = process.env.PSTDIO_HOME!;
    if (!homes.has(home)) {
      await recoverPreparedInstalls();
      recoverPreparationStages();
      homes.add(home);
    }
    return traceSetupPhase("extension.preparation", { task }, () => handle(task, input, signal));
  },
  async () => {
    disposePreparationWatchers();
  },
);
