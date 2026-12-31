import type { AgentInfo } from "pst-api-contracts";
import { instanceIcon } from "../extensions/project-extension-instance";
import { resolveHarnessName, toAvailabilityInfo } from "../harnesses/harness-registry-service";
import type { AgentsRouteDeps } from "./deps";

type Harness = Awaited<ReturnType<AgentsRouteDeps["harnessRegistry"]["list"]>>[number];
export const agentExtensionIcons = async (deps: AgentsRouteDeps, projectId?: string) => {
  const sources = projectId
    ? (await deps.extensionService.listEnabledSourcesForProject(projectId)).map((entry) => entry.installedSource)
    : await deps.installedExtensionSourcesService.list();
  return (harness: Harness) => {
    // Repo overrides can share an extension ID with a global install. Match the registered entry,
    // never a marketplace identity or a different installed version of the same extension.
    // Installed extensions run from prepared copies, so match the package that owns the copy.
    const owner = (harness.packagePath ?? harness.sourcePath)?.replaceAll("\\", "/");
    const source = sources
      .filter((source) => {
        const root = source.source_path.replaceAll("\\", "/");
        return source.extension_id === harness.extensionId && (owner === root || owner?.startsWith(`${root}/`));
      })
      .sort((a, b) => b.source_path.length - a.source_path.length)[0];
    return source ? instanceIcon(source, (source.manifest_json as { icon?: string } | null)?.icon) : undefined;
  };
};
export const toAgentInfo = async (
  harness: Harness,
  projectId?: string,
  icon?: (harness: Harness) => string | undefined,
) => ({
  id: harness.id,
  name: resolveHarnessName(harness),
  extensionId: harness.extensionId,
  icon: icon?.(harness),
  availability: toAvailabilityInfo(await harness.detect({ projectId })),
  ...(harness.skills
    ? { skills: { dir: harness.skills.dir, globalDir: harness.skills.globalDir, global_dir: harness.skills.globalDir } }
    : {}),
  ...(harness.params ? { params: harness.params as AgentInfo["params"] } : {}),
  capabilities: await harness.capabilities({ projectId }),
  ...(harness.supportsHistory ? { supportsHistory: true } : {}),
  supportsModels: harness.supportsModels,
  ...(harness.supportsTextGeneration ? { supportsTextGeneration: true } : {}),
});
