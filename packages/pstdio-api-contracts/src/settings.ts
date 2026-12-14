import { z } from "zod";

export const featureFlagsSchema = z.object({
  notifications_enabled: z.boolean(),
  machine_tokens_enabled: z.boolean(),
  teams_enabled: z.boolean(),
  managed_extensions_enabled: z.boolean(),
});

export const settingsSchema = featureFlagsSchema.extend({
  max_concurrent_sessions: z.number().int().min(1).nullable(),
});

export const updateSettingsInputSchema = settingsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Expected at least one setting" });

export type FeatureFlags = z.infer<typeof featureFlagsSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsInputSchema>;
