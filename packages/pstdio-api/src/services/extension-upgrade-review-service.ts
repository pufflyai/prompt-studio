import { resolve } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { settlePreparedInstall } from "../features/extensions/extension-install-transaction";
import { assertExtensionUpgradeWorkingTree } from "../features/extensions/extension-upgrade-baseline";
import {
  type InstallExtensionSourceInput,
  type InstalledExtensionSource,
  resolvePstdioHome,
  toExtensionEnableInput,
} from "../features/extensions/install-extension-source";
import {
  cancelExtensionSourceReview,
  findExtensionSourceReview,
  getExtensionSourceReview,
  getExtensionSourceReviewFile,
  refreshExtensionSourceReview,
  saveExtensionSourceReview,
  startExtensionSourceReview,
  useExtensionSourceReview,
} from "../features/extensions/review-extension-source";
import { readExtensionReviewRecord } from "../features/extensions/review-extension-source-record";
import type { ExtensionReviewSource } from "../features/extensions/review-extension-working-copy";
import { installUpgradedPackMembers } from "../features/extensions/upgrade-extension-pack";
import type { ExtensionService, ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";
import { keepsLocalCheckout } from "./published-extension-alternative";
import { reviewedInstallDestination } from "./reviewed-install-destination";

type ExistingInstance = NonNullable<Awaited<ReturnType<ExtensionService["getProjectExtensionInstance"]>>>;
type UpgradeResult = {
  changed: boolean;
  instance: ExistingInstance["instance"];
  installedSource: ExistingInstance["installedSource"];
};
type Destination = {
  installedSourcePath: string;
  upgradeFromVersion: string | null;
  upgradeBase: NonNullable<InstallExtensionSourceInput["upgradeBase"]>;
  repoPath?: string;
};

const reviewedInstallInput = (installName: string, source: { path: string; ref: string | null }) =>
  source.ref === null
    ? { source: source.path }
    : { source: installName, preparedSource: { path: source.path, ref: source.ref } };

const preparedCandidate = (installed: InstalledExtensionSource) => ({
  metadata: installed.metadata,
  candidate: { installName: installed.installName, ...toExtensionEnableInput(installed) },
});

export const createExtensionUpgradeReviewService = (input: {
  deps: ExtensionUpgradeServiceDeps;
  install: (input: InstallExtensionSourceInput) => Promise<InstalledExtensionSource>;
  resolveUpgradeInput: (projectId: string, existing: ExistingInstance) => Promise<InstallExtensionSourceInput>;
  registerUpgrade: (existing: ExistingInstance, installed: InstalledExtensionSource) => Promise<UpgradeResult>;
  separateLocalProvider: (projectId: string, existing: ExistingInstance) => Promise<ExistingInstance | undefined>;
  resolvePublishedInput: (
    extensionId: string,
    source: ExistingInstance["installedSource"],
  ) => Promise<InstallExtensionSourceInput>;
  extensionUpgradeDestination: (
    deps: ExtensionUpgradeServiceDeps,
    projectId: string,
    source: ExistingInstance["installedSource"],
  ) => Promise<Destination>;
}) => {
  const {
    deps,
    install,
    resolveUpgradeInput,
    registerUpgrade,
    separateLocalProvider,
    resolvePublishedInput,
    extensionUpgradeDestination,
  } = input;
  const reviewHome = () => deps.home ?? resolvePstdioHome({ env: process.env });
  const getReviewSource = async (projectId: string, existing: ExistingInstance): Promise<ExtensionReviewSource> => {
    const local = await separateLocalProvider(projectId, existing);
    if (local)
      return {
        path: local.installedSource.source_path,
        ref: local.installedSource.source_ref,
        separateProviderId: local.instance.id,
      };
    const { source_path: path, source_ref: ref } = existing.installedSource;
    const keepGitHistory =
      existing.instance.enabled && (keepsLocalCheckout(path) || existing.installedSource.source_kind === "git");
    return { path, ref, ...(keepGitHistory && { separateProviderId: existing.instance.id }) };
  };

  const loadOrStartReview = async (projectId: string, instanceId: string) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;
    const resuming = await findExtensionSourceReview(reviewHome(), projectId, instanceId);
    if (resuming) return resuming;
    const source = await getReviewSource(projectId, existing);
    const identity = existing.installedSource.extension_id;
    const input =
      source.separateProviderId === instanceId && ["local_path", "git"].includes(existing.installedSource.source_kind)
        ? await resolvePublishedInput(identity, existing.installedSource)
        : await resolveUpgradeInput(projectId, existing);
    return startExtensionSourceReview(
      reviewHome(),
      projectId,
      instanceId,
      identity,
      source,
      { ...input, extensionApiMode: deps.extensionApiMode ?? legacyExtensionApi },
      deps.release?.source === "workspace" ? deps.release.root : undefined,
    );
  };

  const beginningReviews = new Map<string, ReturnType<typeof loadOrStartReview>>();
  const beginReview = (projectId: string, instanceId: string) => {
    const key = JSON.stringify([projectId, instanceId]);
    const existing = beginningReviews.get(key);
    if (existing) return existing;
    const pending = loadOrStartReview(projectId, instanceId).finally(() => beginningReviews.delete(key));
    beginningReviews.set(key, pending);
    return pending;
  };

  const installAlongside = async (
    projectId: string,
    source: ExtensionReviewSource & { separateProviderId: string },
    id: string,
    existing: ExistingInstance,
    review: Parameters<Parameters<typeof useExtensionSourceReview>[7]>[0],
  ) => {
    const workspace = await deps.workspaceService.getDefault(projectId);
    const reuse = await reviewedInstallDestination(deps, projectId, reviewHome(), review);
    const { metadata, candidate } =
      reuse?.existing ??
      preparedCandidate(
        await install({
          ...reviewedInstallInput(existing.installedSource.install_name, review.source),
          installName: `published-${id}`,
          allocateSeparateSource: true,
          repoPath: workspace?.root_path ?? undefined,
          reviewedUpgrade: review.upgrade,
          ...reuse?.input,
          retainBackup: true,
        }),
      );
    try {
      if (resolve(candidate.sourcePath) === resolve(source.path))
        throw new Error("Published source did not allocate a separate provider.");
      assertExtensionUpgradeWorkingTree(source.path, review.upgrade.workingFingerprint, { ignoreGit: true });
      if (metadata.extensionPack) {
        // This review owns candidate rollback, including a local edit while members install.
        await installUpgradedPackMembers([projectId], { metadata }, deps.installPackMembers);
        assertExtensionUpgradeWorkingTree(source.path, review.upgrade.workingFingerprint, { ignoreGit: true });
      }
    } catch (error) {
      if ("installation" in candidate && candidate.installation)
        await settlePreparedInstall(candidate.installation, false);
      throw error;
    }
    const switched = await deps.extensionService.enableInstalledSourceForProject(
      { projectId, ...candidate, verifyBeforeActivation: reuse?.verifyBeforeActivation },
      { expectedProvider: source.separateProviderId },
    );
    return { ...switched, changed: true };
  };

  const validateReview = async (
    projectId: string,
    instanceId: string,
    id: string,
    revision: string,
    choices: Parameters<typeof useExtensionSourceReview>[5],
  ) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;
    const source = await getReviewSource(projectId, existing);
    const workspace = await deps.workspaceService.getDefault(projectId);
    return useExtensionSourceReview(
      reviewHome(),
      id,
      projectId,
      instanceId,
      source,
      choices,
      { revision, validationOnly: true, extensionApiMode: deps.extensionApiMode ?? legacyExtensionApi },
      async ({ source: preparedSource, upgrade: reviewedUpgrade }) => {
        const candidate = await install({
          ...reviewedInstallInput(existing.installedSource.install_name, preparedSource),
          installName: `review-validation-${id}`,
          allocateSeparateSource: true,
          repoPath: workspace?.root_path ?? undefined,
          reviewedUpgrade,
          retainBackup: true,
        });
        if (!candidate.installation) throw new Error("The host could not validate a staged extension.");
        await settlePreparedInstall(candidate.installation, false);
        return { valid: true as const, revision };
      },
    );
  };

  const applyReview = async (
    projectId: string,
    instanceId: string,
    id: string,
    choices: Parameters<typeof useExtensionSourceReview>[5],
    options: Parameters<typeof useExtensionSourceReview>[6],
  ) => {
    const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
    if (!existing) return null;
    const source = await getReviewSource(projectId, existing);
    const destination = await extensionUpgradeDestination(deps, projectId, existing.installedSource);
    return useExtensionSourceReview(
      reviewHome(),
      id,
      projectId,
      instanceId,
      source,
      choices,
      { ...options, extensionApiMode: deps.extensionApiMode ?? legacyExtensionApi },
      async (review) => {
        if (source.separateProviderId)
          return installAlongside(
            projectId,
            { ...source, separateProviderId: source.separateProviderId },
            id,
            existing,
            review,
          );
        return registerUpgrade(
          existing,
          await install({
            ...destination,
            ...reviewedInstallInput(existing.installedSource.install_name, review.source),
            installName: existing.installedSource.install_name,
            reviewedUpgrade: review.upgrade,
            force: true,
            retainBackup: true,
            reuseInstalledDependencies: true,
          }),
        );
      },
    );
  };

  return {
    beginReview,
    refreshReview: async (
      projectId: string,
      instanceId: string,
      id: string,
      revision: string,
      draft?: Parameters<typeof refreshExtensionSourceReview>[6],
    ) => {
      const existing = await deps.extensionService.getProjectExtensionInstance(projectId, instanceId);
      if (!existing) return null;
      const source = await getReviewSource(projectId, existing);
      return refreshExtensionSourceReview(reviewHome(), id, projectId, instanceId, source, revision, draft);
    },
    projectForReview: async (id: string) => (await readExtensionReviewRecord(reviewHome(), id))?.record.projectId,
    saveReview: (
      projectId: string,
      instanceId: string,
      id: string,
      revision: string,
      resolutions: Parameters<typeof saveExtensionSourceReview>[5],
    ) => saveExtensionSourceReview(reviewHome(), id, projectId, instanceId, revision, resolutions),
    readReview: (projectId: string, instanceId: string, id: string) =>
      getExtensionSourceReview(reviewHome(), id, projectId, instanceId),
    readReviewFile: (projectId: string, instanceId: string, id: string, path: string, revision?: string) =>
      getExtensionSourceReviewFile(reviewHome(), id, projectId, instanceId, path, revision),
    cancelReview: (projectId: string, instanceId: string, id: string, revision?: string) =>
      cancelExtensionSourceReview(reviewHome(), id, projectId, instanceId, revision),
    applyReview,
    validateReview,
  };
};
