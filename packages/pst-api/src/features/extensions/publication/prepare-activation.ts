import { existsSync } from "node:fs";
import { join } from "node:path";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { Asset } from "pstdio-sync-contracts";
import type { ExtensionsRouteDeps } from "../deps";
import { resolvePstdioHome } from "../install-extension-source";
import { openPublishedAssets, type Publication } from "./catalog";
import { preparePublishedExtension } from "./prepare";
import { publishedRevisionOf, publishedSourceBaseline, sourceMatchesPublication } from "./source";

export const selectPublicationSource = <
  T extends { instance: { enabled: boolean; updated_at: string; created_at: string } },
>(
  matches: T[],
) =>
  matches.find(({ instance }) => instance.enabled) ??
  [...matches].sort(
    (a, b) =>
      b.instance.updated_at.localeCompare(a.instance.updated_at) ||
      b.instance.created_at.localeCompare(a.instance.created_at),
  )[0];

export const preparePublicationActivation = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  publication: Publication,
  asset: Asset,
  stages: string[],
  signal?: AbortSignal,
  adopt: boolean | string = false,
  beforeCommit?: () => Promise<void>,
  required = false,
) => {
  publication = { ...publication, extensionId: canonicalExtensionId(publication.extensionId) };
  if (asset.sha256 !== publication.revision) throw new Error("Published revision does not match its package");
  const assets = await openPublishedAssets(deps, projectId, signal);
  await assets.verifyComplete([asset]);
  const previous = selectPublicationSource(
    (await deps.extensionService.listProjectExtensionInstances(projectId)).filter(
      ({ installedSource }) => installedSource.extension_id === publication.extensionId,
    ),
  );
  // Restricted discovery can finish before the first publication. A disabled folder
  // that nobody chose is not a private override of the incoming shared revision.
  const unchosen =
    previous &&
    !previous.instance.enabled &&
    !publishedRevisionOf(previous.installedSource.source_ref) &&
    !(await deps.extensionService.hasDefaultSourceChoice(projectId, publication.extensionId));
  const adopting = adopt === true || adopt === publication.extensionId || Boolean(unchosen);
  const baseline = previous
    ? await publishedSourceBaseline(deps, projectId, previous.installedSource.source_ref, asset)
    : null;
  const privateSource =
    previous &&
    existsSync(previous.installedSource.source_path) &&
    !(await sourceMatchesPublication(previous.installedSource.source_path, baseline));
  const unchanged =
    previous &&
    existsSync(previous.installedSource.source_path) &&
    publishedRevisionOf(previous.installedSource.source_ref) === publication.revision;
  const checkCurrent = async () => {
    signal?.throwIfAborted();
    await beforeCommit?.();
    const current = selectPublicationSource(
      (await deps.extensionService.listProjectExtensionInstances(projectId)).filter(
        ({ installedSource }) => installedSource.extension_id === publication.extensionId,
      ),
    );
    if (
      current?.installedSource.id !== previous?.installedSource.id ||
      (unchosen &&
        (current?.instance.enabled ||
          (await deps.extensionService.hasDefaultSourceChoice(projectId, publication.extensionId))))
    )
      throw new Error("Extension changed during activation; retry");
    if (
      previous &&
      !adopting &&
      !privateSource &&
      existsSync(previous.installedSource.source_path) &&
      !(await sourceMatchesPublication(previous.installedSource.source_path, baseline))
    )
      throw new Error("Local override changed during activation; retry");
  };
  const plan = {
    projectId,
    instanceId: previous?.instance.id,
    enabled: publication.enabled,
    beforeActivate: checkCurrent,
  };
  if (!adopting && previous && ((!required && privateSource) || (unchanged && !privateSource))) {
    return {
      plan:
        previous.instance.enabled !== publication.enabled
          ? { ...plan, source: { kind: "existing" as const, id: previous.installedSource.id } }
          : undefined,
      status: privateSource ? "local-override" : "active",
    };
  }
  const bytes = await new Response(await assets.read(asset)).blob();
  const prepared = await preparePublishedExtension({
    extensionApiMode: deps.extensionApiMode,
    bytes,
    root: join(resolvePstdioHome({ env: process.env }), "cache", "published-extensions"),
    extensionId: publication.extensionId,
    signal,
  });
  stages.push(prepared.path);
  if (prepared.loaded.metadata.version !== publication.version) throw new Error("Published package version mismatch");
  return {
    plan: {
      ...plan,
      keepReplacedFolder: adopting || (required && Boolean(privateSource)),
      source: { kind: "prepared" as const, ...prepared, revision: publication.revision },
    },
    status: "active",
  };
};
