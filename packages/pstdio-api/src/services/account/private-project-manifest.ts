import { z } from "zod";

export const privateEntryReference = z.strictObject({
  extensionId: z.string(),
  key: z.string(),
  file: z.string().regex(/^[a-f0-9]{64}$/),
});
export const privateManifestSchema = z.strictObject({
  sealed: z.boolean(),
  decisionRequired: z.boolean(),
  entries: z.array(privateEntryReference),
});
export const emptyPrivateManifest = () => ({ sealed: false, decisionRequired: false, entries: [] });
