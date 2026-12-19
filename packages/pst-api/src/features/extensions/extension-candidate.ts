import { dirname } from "node:path";
import { readAcceptedRevision } from "pstdio-extensions";
import { matchingReleaseRevision } from "./accepted-webview-output";
import { addDiagnostic, hasBlockingErrors } from "./extension-diagnostics";
import { runExtensionPreparation } from "./extension-preparation";
import { checkExtensionSource, loadExtensionSource } from "./extension-runtime";
import { validateExtensionWebviews } from "./validate-extension-webviews";

export const checkCandidateSource = async (sourcePath: string) => {
  const result = await runExtensionPreparation<Awaited<ReturnType<typeof checkExtensionSource>>>("source.validate", {
    sourcePath,
  });
  if (!hasBlockingErrors(result.check) && result.loaded?.preparedRevision)
    result.loaded = await loadExtensionSource(sourcePath, { preparedRevision: result.loaded.preparedRevision });
  return result;
};

export const validateCandidateInWorker = async (input: { sourcePath: string }, signal: AbortSignal) => {
  const accepted = await readAcceptedRevision(input.sourcePath);
  const preparedRevision = accepted ? await matchingReleaseRevision(input.sourcePath, accepted) : undefined;
  const result = await checkExtensionSource(input.sourcePath, dirname(input.sourcePath), { preparedRevision });
  if (!preparedRevision && result.loaded && !hasBlockingErrors(result.check)) {
    try {
      await validateExtensionWebviews(result.loaded, input.sourcePath, result.loaded.metadata.name, signal);
    } catch (error) {
      signal.throwIfAborted();
      // Candidate compilation is validation: retain its build feedback across the worker
      // boundary without adopting the failed revision or hiding host cancellation.
      addDiagnostic(result.check, {
        code: "extension_webview_build_failed",
        severity: "error",
        message: error instanceof Error ? error.message : String(error),
      });
      result.loaded = null;
    }
  }
  return JSON.parse(JSON.stringify(result)) as typeof result;
};
