import { z } from "zod";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const nativeIssuerRefSchema = z.strictObject({
  format: z.literal(1),
  homeId: z.uuid(),
  localAuthorityId: hash,
  scopeId: hash,
  issuerId: z.uuid(),
  keyId: z.uuid(),
  secretRef: z.uuid(),
  keyCheck: hash,
});
export const nativeAllocationSchema = z.strictObject({
  ref: nativeIssuerRefSchema,
  mode: z.enum(["keychain", "file"]),
  phase: z.enum(["prepared", "published"]),
});
export const nativeIssuerEnvelopeSchema = z.strictObject({
  format: z.literal(1),
  ref: nativeIssuerRefSchema,
  key: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
});
