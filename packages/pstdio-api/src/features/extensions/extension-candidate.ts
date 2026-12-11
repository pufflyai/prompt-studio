import { dirname } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { addDiagnostic } from "./extension-diagnostics";
import { runExtensionPreparation } from "./extension-preparation";
import { checkExtensionSource, loadExtensionSource } from "./extension-runtime";
import { validateExtensionWebviews } from "./validate-extension-webviews";

export const checkCandidateSource = async (
  sourcePath: string,
  _extensionsRoot?: string,
  options: { extensionApiMode?: ExtensionApiMode } = {},
) => {
  const extensionApiMode = options.extensionApiMode ?? legacyExtensionApi;
  const result = await runExtensionPreparation<Awaited<ReturnType<typeof checkExtensionSource>>>("source.validate", {
    sourcePath,
    extensionApiMode,
  });
  if (result.check.errorCount === 0 && result.loaded?.preparedRevision)
    result.loaded = await loadExtensionSource(sourcePath, {
      preparedRevision: result.loaded.preparedRevision,
      extensionApiMode,
    });
  return result;
};

export const validateCandidateInWorker = async (
  input: { sourcePath: string; extensionApiMode?: ExtensionApiMode },
  signal: AbortSignal,
) => {
  const result = await checkExtensionSource(input.sourcePath, dirname(input.sourcePath), {
    extensionApiMode: input.extensionApiMode ?? legacyExtensionApi,
  });
  if (result.loaded && result.check.errorCount === 0) {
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
