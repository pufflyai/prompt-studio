import { z } from "zod";

const registryOriginSchema = z.object({
  kind: z.literal("registry"),
  url: z.string().url(),
  path: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
  ref: z.string().startsWith("psx:"),
});

const extensionCatalogEntrySchema = z.object({
  installName: z.string().min(1),
  extensionId: registryOriginSchema.shape.path,
  displayName: z.string().min(1),
  icon: z.string().min(1).optional(),
  description: z.string(),
  extensionPack: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/))
    .min(1)
    .max(100)
    .optional(),
  origin: registryOriginSchema,
  publisher: z.string().min(1).optional(),
});

const extensionCatalogSchema = z.object({
  version: z.literal(1),
  extensions: z.array(extensionCatalogEntrySchema),
});

export type ExtensionCatalog = z.infer<typeof extensionCatalogSchema>;
export type ExtensionCatalogEntry = z.infer<typeof extensionCatalogEntrySchema>;

export const parseExtensionCatalog = (value: unknown) => {
  const catalog = extensionCatalogSchema.parse(value);
  const names = new Set<string>();
  for (const entry of catalog.extensions) {
    if (entry.origin.path !== entry.extensionId || entry.installName !== entry.extensionId)
      throw new Error("PSX catalog entry and release identity differ");
    if (names.has(entry.installName)) {
      throw new Error(`Duplicate extension catalog install name: ${entry.installName}`);
    }
    names.add(entry.installName);
  }
  return catalog;
};
