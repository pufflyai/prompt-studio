import { join } from "node:path";
import type { ExtensionRuntime } from "pst-extensions";
import { readProjectComposition } from "../projects/project-composition";
import { runtimeContributionDiagnostics } from "./contribution-diagnostics-view";
import type { ExtensionsRouteDeps, ExtensionWebviewMetadataDeps } from "./deps";
import { buildAutomationRecords } from "./extension-automations";
import { resolvePstHome } from "./install-extension-source";
import { buildWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

type SourceLike = {
  instance: { id: string };
  installedSource: { id: string; extension_id: string; install_name: string; loaded_revision: string | null };
};

const toViewRecord = (record: {
  id: string;
  localId: string;
  extensionId: string;
  contribution: { title?: unknown };
}) => ({
  id: record.id,
  localId: record.localId,
  extensionId: record.extensionId,
  title: record.contribution.title as never,
});

const commandId = (ref: { extensionId?: string; id: string }) =>
  ref.extensionId && ref.extensionId !== "pstdio" ? `${ref.extensionId}.command.${ref.id}` : ref.id;

const supplementalMetadata = (runtime: ExtensionRuntime) => ({
  harnesses: runtime.harnesses.map((harness) => ({
    id: harness.id,
    localId: harness.localId,
    extensionId: harness.extensionId,
    label: harness.provider?.label,
  })),
  skills: runtime.skills.map(toViewRecord),
  templates: runtime.templates.map(toViewRecord),
  templateTypes: runtime.templateTypes.map((record) => ({
    id: record.id,
    localId: record.localId,
    extensionId: record.extensionId,
    label: record.contribution.label,
    description: record.contribution.description,
    order: record.contribution.order,
    ...(record.contribution.commands
      ? {
          commands: {
            list: commandId(record.contribution.commands.list),
            read: commandId(record.contribution.commands.read),
            save: commandId(record.contribution.commands.save),
            delete: commandId(record.contribution.commands.delete),
          },
        }
      : {}),
  })),
  themes: [...runtime.themes, ...runtime.fileIconThemes].map((record) => ({
    id: record.id,
    localId: record.localId,
    extensionId: record.extensionId,
    title: record.title as never,
  })),
});

export const assembleReleaseExtensionMetadata = (
  runtime: ExtensionRuntime,
  source: { extensionId: string; installName: string },
) => {
  const webviewCacheRoot = join(resolvePstHome({ env: process.env }), "cache", "extension-webviews");
  return {
    ...buildWorkbenchExtensionMetadata({
      installNamesByExtensionId: new Map([[source.extensionId, source.installName]]),
      runtime,
      webviewCacheRoot,
    }),
    ...supplementalMetadata(runtime),
  };
};

// The workbench metadata payload plus the dashboard-facing record groups
// (automations with effective enablement, harnesses, skills, templates, themes).
export const assembleWorkbenchMetadata = async (
  deps: ExtensionsRouteDeps & ExtensionWebviewMetadataDeps,
  projectId: string,
  runtime: ExtensionRuntime,
  sources: SourceLike[],
) => {
  const installNamesByExtensionId = new Map(
    sources.map(({ installedSource }) => [installedSource.extension_id, installedSource.install_name]),
  );
  const installedExtensionIdsByExtensionId = new Map(
    sources.map(({ installedSource }) => [installedSource.extension_id, installedSource.id]),
  );
  const assetRevisionsByExtensionId = new Map(
    sources.map(({ installedSource }) => [installedSource.extension_id, installedSource.loaded_revision]),
  );
  const extensionInstanceIdsByExtensionId = new Map(
    sources.map(({ installedSource, instance }) => [installedSource.extension_id, instance.id]),
  );
  const webviewCacheRoot = join(resolvePstHome({ env: process.env }), "cache", "extension-webviews");
  const automations = await buildAutomationRecords(deps, projectId, runtime, sources);

  const metadata = buildWorkbenchExtensionMetadata({
    extensionInstanceIdsByExtensionId,
    installedExtensionIdsByExtensionId,
    installNamesByExtensionId,
    runtime,
    assetRevisionsByExtensionId,
    webviewUrlIssuer: deps.extensionWebviewAccess,
    webviewCacheRoot,
  });
  const projectSetups = await Promise.all(
    (metadata.projectSetups ?? []).map(async (setup) => {
      if (!setup.hiddenSetting) return setup;
      const setting = await deps.extensionSettingsService.get(
        {
          extensionId: setup.extensionId,
          extensionInstanceId: extensionInstanceIdsByExtensionId.get(setup.extensionId)!,
          installedExtensionId: installedExtensionIdsByExtensionId.get(setup.extensionId)!,
          definitions: metadata.settingsDefinitions ?? [],
        },
        setup.hiddenSetting,
      );
      return setting.value === true ? undefined : setup;
    }),
  );

  return {
    ...metadata,
    ...(deps.extensionApiMode.storage === "records" && { requiresSavedViewKind: true }),
    composition: await readProjectComposition(deps, projectId),
    diagnostics: [
      ...metadata.diagnostics,
      ...runtimeContributionDiagnostics(deps.extensionRuntimeCatalog, projectId, runtime),
    ],
    projectSetups: projectSetups.filter((setup) => setup !== undefined),
    automations,
    ...supplementalMetadata(runtime),
  };
};
