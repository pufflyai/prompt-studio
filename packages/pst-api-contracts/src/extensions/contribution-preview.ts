import { z } from "zod";
import { localizableStringSchema } from "./common";
import { extensionKeybindingRecordSchema } from "./keybindings";
import { workbenchExtensionMetadataSchema } from "./workbench-metadata";

const contributionGroupSchema = z.enum([
  "workspaceTypes",
  "harnesses",
  "commands",
  "modes",
  "views",
  "placements",
  "menuContributions",
  "settingsPanels",
  "skills",
  "templates",
  "themes",
  "navigationItems",
  "navigationTrees",
  "commandPaletteResources",
]);

const previewRowSchema = z.object({
  id: z.string(),
  title: localizableStringSchema,
  meta: z.string().optional(),
  cli: z.string().optional(),
});

const previewShortcutSchema = extensionKeybindingRecordSchema.pick({
  id: true,
  key: true,
  layer: true,
  targetScope: true,
  sticky: true,
  platformOverrides: true,
});

export const publicContributionRowsSchema = z.object({
  groups: z.array(z.object({ key: contributionGroupSchema, rows: z.array(previewRowSchema) })),
  shortcuts: z.array(previewShortcutSchema),
});

export const marketplaceExtensionMetadataSchema = workbenchExtensionMetadataSchema.extend({
  preview: publicContributionRowsSchema.optional(),
  /** When the offered release was published, if the registry reports it. */
  publishedAt: z.iso.datetime({ offset: true }).optional(),
});

export type PublicContributionRows = z.infer<typeof publicContributionRowsSchema>;
export type MarketplaceExtensionMetadata = z.infer<typeof marketplaceExtensionMetadataSchema>;
