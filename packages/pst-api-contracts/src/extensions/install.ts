import { z } from "zod";
import { jsonObjectSchema } from "./common";

export const extensionAuthorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("self") }),
  z.object({ kind: z.literal("publisher"), publisher: z.string().min(1) }),
]);
export type ExtensionAuthor = z.infer<typeof extensionAuthorSchema>;

export const enableInstalledExtensionRequestSchema = z.object({
  displayName: z.string(),
  extensionId: z.string(),
  manifest: jsonObjectSchema,
  name: z.string(),
  sourceHash: z.string().nullable().optional(),
  sourceKind: z.enum(["local_path", "git", "registry"]),
  sourcePath: z.string(),
  sourceRef: z.string().nullable().optional(),
  version: z.string().nullable().optional(),
});

export const enableInstalledExtensionResponseSchema = z.object({
  enabled: z.literal(true),
  installName: z.string(),
  installedExtensionId: z.string(),
  instanceId: z.string(),
  name: z.string(),
  projectId: z.string(),
});

import { gitSourceSchema } from "./github-install";
export const projectExtensionInstanceSchema = z.object({
  gitSource: gitSourceSchema.optional(),
  extensionPack: z.array(z.string()).optional(),
  id: z.string(),
  projectId: z.string(),
  extensionId: z.string(),
  installedExtensionId: z.string(),
  installName: z.string(),
  name: z.string(),
  displayName: z.string(),
  version: z.string().nullable().optional(),
  description: z.string().optional(),
  icon: z.string().optional(),
  sourcePath: z.string(),
  scope: z.enum(["repo", "global"]),
  author: extensionAuthorSchema.optional(),
  /** Mine identifies a locally maintained source, independently of installation scope or authorship. */
  ownership: z.enum(["mine", "unknown"]).optional(),
  /** Public confirms registry publication, not that local edits were published. */
  visibility: z.enum(["public", "unknown"]).optional(),
  /** A shared folder, such as one synced by OneDrive, that this copy follows. Its edits arrive as updates. */
  linkedFolder: z.string().optional(),
  status: z.enum(["pending", "loaded", "error", "missing", "disabled"]),
  /** Last change to this project instance, independent of global source loads. */
  instanceUpdatedAt: z.string().optional(),
  instanceCreatedAt: z.string().optional(),
  lastLoadedAt: z.string().nullable().optional(),
  lastError: jsonObjectSchema.nullable().optional(),
  enabled: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  /** Native policy restrictions on this project's enablement choice and on replacing its shared source. */
  choiceRestriction: z.enum(["team-managed", "policy-unavailable"]).optional(),
  sourceRestriction: z.enum(["team-managed", "policy-unavailable"]).optional(),
  /** A newer pinned release is available for this extension's source. */
  canUpgrade: z.boolean(),
  hasPublishedAlternative: z.boolean().optional(),
  /** New source is waiting in the extensions root. The project keeps running the adopted version until a person takes it. */
  updateAvailable: z.boolean(),
  /** Host variable names the source requests for the children it starts (`pstdio.processEnvironment`). */
  processEnvironment: z.array(z.string()).optional(),
});

/** The registry release an installed extension runs. Folder and Git sources, and versions that differ from the recorded release, have no date. */
export const projectExtensionReleaseSchema = z.object({
  version: z.string().nullable(),
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
});

export const marketplaceExtensionSchema = z.object({
  extensionPack: z.array(z.string()).optional(),
  installName: z.string(),
  extensionId: z.string().optional(),
  icon: z.string().optional(),
  displayName: z.string(),
  description: z.string(),
  installed: z.boolean(),
  origin: z.object({
    kind: z.literal("git"),
    url: z.string(),
    path: z.string(),
    ref: z.string(),
  }),
  publisher: z.string().optional(),
  author: extensionAuthorSchema.optional(),
  visibility: z.enum(["public", "unknown"]).optional(),
  /** Stable package source. origin describes the repository source used by development builds. */
  registry: z.object({ url: z.string(), extensionId: z.string() }).optional(),
});

/** Opt-in catalog discovery includes publisher-owned PSX origins. */
export const registryMarketplaceExtensionSchema = marketplaceExtensionSchema.extend({
  origin: marketplaceExtensionSchema.shape.origin.extend({ kind: z.enum(["git", "registry"]) }),
});

export const listProjectExtensionsResponseSchema = z.object({
  extensions: z.array(projectExtensionInstanceSchema),
  marketplace: z.array(marketplaceExtensionSchema),
  marketplaceError: z.string().optional(),
  /** Number of independent upgrades the API host can run concurrently. */
  upgradeConcurrency: z.number().int().min(1).max(4).optional(),
});

export const registryListProjectExtensionsResponseSchema = listProjectExtensionsResponseSchema.extend({
  marketplace: z.array(registryMarketplaceExtensionSchema),
});

export const setProjectExtensionEnabledRequestSchema = z.object({
  enabled: z.boolean(),
});

export const setExtensionAutomationEnabledRequestSchema = z.object({
  enabled: z.boolean(),
});

export const upgradeProjectExtensionResponseSchema = z.object({
  changed: z.boolean(),
  extension: projectExtensionInstanceSchema,
});

export const installMarketplaceExtensionResponseSchema = z.object({
  extension: projectExtensionInstanceSchema,
});

/**
 * A folder dropped on the extension panel. Each file's name is its path relative to the folder
 * root, so one field carries both the content and where it goes.
 */
export const addLocalExtensionFolderRequestSchema = z.object({
  name: z.string().min(1),
  // A form with one file sends a single value, not a list.
  files: z.preprocess(
    (value) => (Array.isArray(value) ? value : [value]),
    z.array(z.instanceof(File).meta({ type: "string", format: "binary" })).min(1),
  ),
});

export const addLocalExtensionFolderResponseSchema = z.object({
  extension: projectExtensionInstanceSchema,
});

export const setupProjectExtensionResponseSchema = z.object({
  extensionId: z.string(),
  name: z.string(),
  installName: z.string(),
  installedSkills: z.array(
    z.object({
      id: z.string(),
      extensionId: z.string(),
      skillKey: z.string(),
      installedAgents: z.array(z.string()),
    }),
  ),
});

export type EnableInstalledExtensionRequest = z.infer<typeof enableInstalledExtensionRequestSchema>;
export type EnableInstalledExtensionResponse = z.infer<typeof enableInstalledExtensionResponseSchema>;
export type ProjectExtensionInstance = z.infer<typeof projectExtensionInstanceSchema>;
export type ProjectExtensionRelease = z.infer<typeof projectExtensionReleaseSchema>;
export type MarketplaceExtension<RegistryOrigins extends boolean = false> = Omit<
  z.infer<typeof registryMarketplaceExtensionSchema>,
  "origin"
> & {
  origin: Omit<z.infer<typeof marketplaceExtensionSchema>["origin"], "kind"> & {
    kind: RegistryOrigins extends true ? "git" | "registry" : "git";
  };
};
export type ListProjectExtensionsResponse<RegistryOrigins extends boolean = false> = Omit<
  z.infer<typeof listProjectExtensionsResponseSchema>,
  "marketplace"
> & { marketplace: MarketplaceExtension<RegistryOrigins>[] };
export type SetProjectExtensionEnabledRequest = z.infer<typeof setProjectExtensionEnabledRequestSchema>;
export type SetExtensionAutomationEnabledRequest = z.infer<typeof setExtensionAutomationEnabledRequestSchema>;
export type UpgradeProjectExtensionResponse = z.infer<typeof upgradeProjectExtensionResponseSchema>;
export type InstallMarketplaceExtensionResponse = z.infer<typeof installMarketplaceExtensionResponseSchema>;
export type AddLocalExtensionFolderResponse = z.infer<typeof addLocalExtensionFolderResponseSchema>;
export type SetupProjectExtensionResponse = z.infer<typeof setupProjectExtensionResponseSchema>;
