import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import type { PublishedExtensionChoice } from "../../../services/core-records/published-extension-types";
import { legacyStorage } from "../../legacy-storage";
import { createRecordAssets } from "../command-environment/record-assets";
import type { ExtensionsRouteDeps } from "../deps";
import { readPublishedChoice } from "./catalog-access";
import { createPublicationCatalog } from "./catalog-store";
import { packExtension } from "./package";
import { preparePublishedExtension } from "./prepare";
import {
  type Publication,
  PublicationAccessDenied,
  PublicationChangedError,
  publicationSchema,
  publishedExtensionsId,
} from "./types";

export { type Publication, publicationSchema, publishedExtensionsId } from "./types";

export const publishedOwner = (workbenchId: string, mode: ExtensionApiMode = legacyExtensionApi) => ({
  workbenchId,
  extensionId: mode.storage === "records" ? "core" : publishedExtensionsId,
});
export type PublishedCatalogDeps = Pick<
  ExtensionsRouteDeps,
  "extensionApiMode" | "publishedExtensionCatalog" | "extensionStorageService" | "assetTransferService"
> & {
  accountService: Pick<
    ExtensionsRouteDeps["accountService"],
    "readManagedProjectPolicy" | "canPublishProjectExtensions"
  >;
};
export const openPublishedCatalog = async (deps: PublishedCatalogDeps, workbenchId: string, signal?: AbortSignal) => {
  const access = {
    signal,
    readPolicy: () => deps.accountService.readManagedProjectPolicy(workbenchId, signal),
    authorizeWrite: async () => {
      if (!(await deps.accountService.canPublishProjectExtensions(workbenchId, signal)))
        throw new PublicationAccessDenied();
    },
  };
  if (deps.extensionApiMode.storage === "records") {
    if (!deps.publishedExtensionCatalog)
      throw new Error("Records published extensions are not available in this host.");
    return { ...deps.publishedExtensionCatalog(workbenchId, access), storage: "records" as const };
  }
  const owner = publishedOwner(workbenchId);
  const assets = createRecordAssets(deps.assetTransferService, owner, signal);
  // The catalog verifies package bytes before it takes the owner lock, so commits skip a second hash.
  const { records } = await legacyStorage(deps).open({
    owner,
    assets: { ...assets, verifyComplete: async () => {} },
  });
  return {
    assets: {
      ...assets,
      stage: ({ operationId, source }: { operationId: string; source: Blob }) =>
        deps.assetTransferService.stage(owner, operationId, source, signal),
      getTransfer: async (operationId: string) =>
        (await deps.assetTransferService.get(owner, operationId, signal)) ?? undefined,
      cancel: async (operationId: string) => (await deps.assetTransferService.cancel(owner, operationId)) ?? undefined,
    },
    ...createPublicationCatalog({
      records,
      readPolicy: access.readPolicy,
      verifyComplete: assets.verifyComplete,
      authorizeWrite: access.authorizeWrite,
    }),
    storage: "legacy" as const,
  };
};

export const openPublishedAssets = async (...input: Parameters<typeof openPublishedCatalog>) =>
  (await openPublishedCatalog(...input)).assets;

/** The activation input for a listed set; a selection without its package stops the whole set. */
export const publishedEntries = (records: PublishedExtensionChoice[]) =>
  records.map((record) => {
    const publication = publicationSchema.safeParse(record.publication);
    if (!publication.success || publication.data.extensionId !== record.extensionId || !record.asset)
      throw new Error(`The published package for ${record.extensionId} is unavailable`);
    return { publication: publication.data, asset: record.asset };
  });

export const publishExtension = async (
  deps: ExtensionsRouteDeps,
  input: {
    projectId: string;
    instanceId: string;
    expectedRevision: string;
    replacement?: {
      extensionId: string;
      expectedRevision: string;
      enabled: boolean;
      beforeCommit: () => Promise<void>;
    };
  },
) => {
  const source = await deps.extensionService.getProjectExtensionInstance(input.projectId, input.instanceId);
  if (!source) throw new Error("Extension instance not found");
  const { installedSource } = source;
  if (installedSource.extension_id === publishedExtensionsId) throw new Error("Reserved platform extension identity");
  const catalog = await openPublishedCatalog(deps, input.projectId);
  await catalog.requireWrite([
    installedSource.extension_id,
    ...(input.replacement ? [input.replacement.extensionId] : []),
  ]);
  const record = await readPublishedChoice(catalog, installedSource.extension_id);
  if (record.revision !== input.expectedRevision) throw new PublicationChangedError();
  const bytes = await packExtension(installedSource.source_path);
  // Validate the package before its bytes are stored, so a rejected source leaves nothing behind.
  const prepared = await preparePublishedExtension({
    extensionApiMode: deps.extensionApiMode,
    bytes,
    root: join(tmpdir(), "pstdio-publication"),
    extensionId: installedSource.extension_id,
  });
  await rm(prepared.path, { recursive: true, force: true });
  const asset = await catalog.assets.stage({ operationId: crypto.randomUUID(), source: bytes });
  const previous = publicationSchema.safeParse(record.publication);
  const value: Publication = {
    extensionId: installedSource.extension_id,
    revision: asset.sha256,
    version: prepared.loaded.metadata.version,
    enabled: input.replacement?.enabled ?? (previous.success ? previous.data.enabled : source.instance.enabled),
  };
  return catalog.storage === "records"
    ? catalog.select(value, asset, { expectedRevision: input.expectedRevision, replacement: input.replacement })
    : catalog.select(value, asset, input.expectedRevision, input.replacement);
};
