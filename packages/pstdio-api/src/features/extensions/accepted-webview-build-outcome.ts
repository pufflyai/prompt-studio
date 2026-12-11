import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { acceptPreparedRevision, preparedRevisionState, readAcceptedRevision } from "pstdio-extensions";
import type { ManagedWebviewBuildIdentity, ManagedWebviewBuildResult } from "./extension-webview-build-attempt";
import type { createWebviewBuildBackoff } from "./extension-webview-build-backoff";
import type { createBuildReporters } from "./extension-webview-build-reporters";
import { expectedWebviewBuildSource, type InstalledSourceWithManifest } from "./extension-webview-build-runner";

const recordAcceptedWebview = async (
  attempt: ManagedWebviewBuildIdentity,
  result: ManagedWebviewBuildResult,
  isCurrent: () => boolean,
) => {
  if (result.status !== "success" || !result.artifact) return;
  const accepted = await readAcceptedRevision(
    attempt.row.source_path,
    attempt.snapshot.loaded.preparedRevision?.extensionApiMode ?? legacyExtensionApi,
  );
  if (!isCurrent() || !accepted || accepted.id !== attempt.snapshot.loaded.preparedRevision?.id) return;
  if (!accepted.webviews?.[attempt.webview.id]) return;
  const expectedState = preparedRevisionState(accepted);
  accepted.webviews = {
    ...accepted.webviews,
    [attempt.webview.id]: { id: result.artifact.id, distDir: result.artifact.distDir },
  };
  await acceptPreparedRevision(attempt.row.source_path, accepted, { expectedState });
};
const recordBuildOutcome = async (
  backoff: ReturnType<typeof createWebviewBuildBackoff>,
  key: string,
  attempt: ManagedWebviewBuildIdentity,
  result: ManagedWebviewBuildResult,
  outcome: Awaited<ReturnType<ReturnType<typeof createBuildReporters>["reportResult"]>>,
  isCurrent: () => boolean,
) => {
  if (outcome === "failed") throw new Error(`Could not record webview build result: ${attempt.webview.id}`);
  if (outcome !== "reported" || !isCurrent()) return;
  await recordAcceptedWebview(attempt, result, isCurrent);
  if (result.status === "failure" && isCurrent()) backoff.recordFailure(key, attempt.signature);
};

export const createWebviewBuildReconciler =
  (input: {
    attempts: ReadonlyMap<string, ManagedWebviewBuildIdentity>;
    backoff: ReturnType<typeof createWebviewBuildBackoff>;
    findCurrentSource(identity: ManagedWebviewBuildIdentity): Promise<InstalledSourceWithManifest | null>;
    reportResult: ReturnType<typeof createBuildReporters>["reportResult"];
    isDisposed(): boolean;
  }) =>
  async (key: string, attempt: ManagedWebviewBuildIdentity, result: ManagedWebviewBuildResult) => {
    if (result.status === "unavailable") return;
    const isCurrent = () => !input.isDisposed() && input.attempts.get(key) === attempt;
    while (isCurrent()) {
      const { row, webview } = attempt;
      const current = await input.findCurrentSource(attempt);
      if (!current) return;
      if (!isCurrent()) return;
      const expected = expectedWebviewBuildSource(current);
      const outcome = await input.reportResult(row.id, webview.id, result, expected);
      // A conditional-write conflict reuses the finished result; it never runs the build again.
      if (outcome === "source-changed") continue;
      await recordBuildOutcome(input.backoff, key, attempt, result, outcome, isCurrent);
      return;
    }
  };
