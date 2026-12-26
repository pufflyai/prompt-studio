import { identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import { githubId } from "./github-id";
import { microsoftIssuerSchema } from "./microsoft-provider";
import { githubIssuer, googleIssuer } from "./provider-identity";

export const ownerSchema = z
  .strictObject({
    issuer: z.union([z.literal(googleIssuer), z.literal(githubIssuer), microsoftIssuerSchema]),
    subject: identitySchema,
  })
  .refine((owner) => owner.issuer !== githubIssuer || githubId.safeParse(owner.subject).success);
export const provisionSchema = z.strictObject({
  requestId: identitySchema,
  accountId: identitySchema,
  owner: ownerSchema,
});
export const deviceNameSchema = z.string().trim().min(1).max(100);
export const deviceProfileSchema = z.strictObject({
  deviceId: identitySchema,
  name: deviceNameSchema,
  platform: z.string().trim().min(1).max(40),
});
export const deviceRegistrationSchema = deviceProfileSchema.extend({ accountId: identitySchema });
export const deviceSchema = z.strictObject({ accountId: identitySchema, deviceId: identitySchema });
export const workbenchSchema = z.strictObject({ accountId: identitySchema, workbenchId: identitySchema });
export const accountRequestSchema = z.strictObject({ requestId: identitySchema, accountId: identitySchema });
export const accountFeatureSchema = z.strictObject({
  accountId: identitySchema,
  feature: z.enum(["relay"]),
  enabled: z.boolean(),
});
export const reconciliationSchema = accountRequestSchema.extend({
  owner: ownerSchema.optional(),
  state: z.enum(["active", "disabled"]),
});
export type ProvisionInput = z.input<typeof provisionSchema>;
export type DeviceRegistrationInput = z.input<typeof deviceRegistrationSchema>;
export type DeviceInput = z.input<typeof deviceSchema>;
export type WorkbenchInput = z.input<typeof workbenchSchema>;
export type AccountRequest = z.input<typeof accountRequestSchema>;
export type ReconciliationInput = z.input<typeof reconciliationSchema>;
