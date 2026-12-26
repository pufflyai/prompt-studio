import { z } from "zod";

export const settingsSchema = z.object({
  teams_enabled: z.boolean(),
  managed_extensions_enabled: z.boolean(),
  /** Show the experimental Sessions status-bar widget beside the Sessions page. Older servers omit it. */
  sessions_widget_enabled: z.boolean().optional(),
});

export const updateSettingsInputSchema = settingsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Expected at least one setting" });

export type FeatureFlags = z.infer<typeof settingsSchema>;
export type Settings = z.infer<typeof settingsSchema>;
export type UpdateSettingsInput = z.infer<typeof updateSettingsInputSchema>;
