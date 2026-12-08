import { publicContributionRowsSchema } from "pstdio-api-contracts";
import { z } from "zod";

export const MAX_CONTRIBUTION_PREVIEW_BYTES = 256 * 1024;
const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/);

export const contributionPreviewDescriptorSchema = z.object({
  schemaVersion: z.number().int().positive(),
  sha256: sha256Schema,
});

const contributionPreviewSchema = z.object({
  schemaVersion: z.literal(1),
  extensionId: z.string(),
  version: z.string(),
  sourceSha256: sha256Schema,
  contributions: publicContributionRowsSchema,
});

export const readContributionPreview = (
  bytes: Uint8Array,
  release: { id: string; version: string; sha256: string },
) => {
  if (bytes.byteLength > MAX_CONTRIBUTION_PREVIEW_BYTES) throw new Error("Contribution preview is too large.");
  const preview = contributionPreviewSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  if (
    preview.extensionId !== release.id ||
    preview.version !== release.version ||
    preview.sourceSha256 !== release.sha256
  )
    throw new Error("Contribution preview does not match the release.");
  return preview;
};
