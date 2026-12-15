import { z } from "zod";

export const featureFlagsSchema = z.object({
  teams_enabled: z.boolean(),
  managed_extensions_enabled: z.boolean(),
});

export const settingsSchema = featureFlagsSchema;

export const updateSettingsInputSchema = settingsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Expected at least one setting" });

export type FeatureFlags = z.infer<typeof featureFlagsSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsInputSchema>;
