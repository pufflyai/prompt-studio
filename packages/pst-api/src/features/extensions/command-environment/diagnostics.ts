import { resolve } from "node:path";
import { canonicalExtensionId, type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import type { ExtensionDiagnosticsApi } from "pstdio-api-contracts/extension-kernel";
import { prepareBackendDiagnosticCapture } from "pstdio-diagnostics";
import { type InvocationScope, readAcceptedRevision } from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";

export type DiagnosticsSource = { sourcePath: string; revisionId?: string };

/** Active, verified registry revisions use the same permission policy for every publisher. */
export const isVerifiedSource = async (
  extensionId: string,
  source?: DiagnosticsSource,
  releaseRegistry?: string,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (!source?.revisionId) return false;
  const revision = await readAcceptedRevision(source.sourcePath, extensionApiMode);
  if (
    revision?.id !== source.revisionId ||
    canonicalExtensionId(revision.manifest.id) !== canonicalExtensionId(extensionId)
  )
    return false;
  const install = revision.verifiedInstall;
  if (!install || install.sourcePath !== resolve(source.sourcePath)) return false;
  const release = parseRegistrySourceRef(install.ref);
  return Boolean(
    release &&
      canonicalExtensionId(release.id) === canonicalExtensionId(extensionId) &&
      release.registry.replace(/\/$/, "") === releaseRegistry?.replace(/\/$/, ""),
  );
};

/** Profiling exposes host internals. A manifest name or arbitrary folder cannot grant access. */
export const createDiagnosticsApi = (
  input: {
    extensionId: string;
    source?: DiagnosticsSource;
    releaseRegistry?: string;
    extensionApiMode?: ExtensionApiMode;
  },
  scope?: InvocationScope,
) => {
  const active = new Set<Promise<unknown>>();
  let ended: AbortController | undefined;
  const invocationSignal = () => {
    if (!scope) return;
    if (!ended) {
      const lifetime = new AbortController();
      ended = lifetime;
      scope.register(async () => {
        lifetime.abort(new Error("The invocation that started the capture ended."));
        await Promise.allSettled(active);
      });
    }
    return ended.signal;
  };
  return {
    capture: async (request) => {
      if (!(await isVerifiedSource(input.extensionId, input.source, input.releaseRegistry, input.extensionApiMode)))
        throw Object.assign(new Error(`${input.extensionId} may not profile the Prompt Studio host.`), {
          code: "diagnostics_forbidden",
        });
      const capture = prepareBackendDiagnosticCapture(request);
      const signals = [scope?.signal, capture.signal, invocationSignal()].filter((signal) => signal !== undefined);
      const recording = capture.run(AbortSignal.any(signals));
      active.add(recording);
      try {
        return await recording;
      } finally {
        active.delete(recording);
      }
    },
  } satisfies ExtensionDiagnosticsApi;
};
