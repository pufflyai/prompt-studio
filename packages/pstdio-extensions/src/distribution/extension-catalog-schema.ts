import { canonicalExtensionId, canonicalInstallName } from "pstdio-api-contracts/extension-host";
import { z } from "zod";

const gitOriginSchema = z.object({
  kind: z.literal("git"),
  url: z.string().url(),
  path: z.string().min(1),
  ref: z.string().min(1),
});
const registryOriginSchema = z.object({
  kind: z.literal("registry"),
  url: z.string().url(),
  path: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
  ref: z.string().startsWith("psx:"),
});

const extensionCatalogEntrySchema = z.object({
  installName: z.string().min(1),
  extensionId: z
    .string()
    .regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/)
    .optional(),
  displayName: z.string().min(1),
  icon: z.string().min(1).optional(),
  description: z.string(),
  extensionPack: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/))
    .min(1)
    .max(100)
    .optional(),
  origin: z.discriminatedUnion("kind", [gitOriginSchema, registryOriginSchema]),
  publisher: z.string().min(1).optional(),
  default: z.boolean(),
  /** Discovery policy: unlisted sources remain available for installed-extension servicing. */
  listed: z.boolean().optional(),
  /** Host policy: keep this installed user extension enabled in every project. */
  alwaysEnabled: z.boolean().optional(),
});

const extensionCatalogSchema = z.object({
  version: z.literal(1),
  extensions: z.array(extensionCatalogEntrySchema),
});

export type ExtensionCatalog = z.infer<typeof extensionCatalogSchema>;
export type ExtensionCatalogEntry = z.infer<typeof extensionCatalogEntrySchema>;
export type GitExtensionOrigin = z.infer<typeof gitOriginSchema>;

export const parseExtensionCatalog = (value: unknown) => {
  const catalog = extensionCatalogSchema.parse(value);
  const names = new Set<string>();
  for (const entry of catalog.extensions) {
    if (entry.publisher === "pstdio" || entry.extensionId?.startsWith("pstdio.")) {
      entry.installName = canonicalInstallName(entry.installName);
      if (entry.extensionId) entry.extensionId = canonicalExtensionId(entry.extensionId);
    }
    if (names.has(entry.installName)) {
      throw new Error(`Duplicate extension catalog install name: ${entry.installName}`);
    }
    names.add(entry.installName);
  }
  return catalog;
};
