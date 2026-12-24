import { z } from "zod";

export const featureFlagsSchema = z.object({
  /** @deprecated Removed in API 0.7. Omit this setting on new installations. */
  notifications_enabled: z.boolean(),
  /** @deprecated Removed in API 0.7. Omit this setting on new installations. */
  machine_tokens_enabled: z.boolean(),
  teams_enabled: z.boolean(),
  managed_extensions_enabled: z.boolean(),
  /** Show the experimental Sessions status-bar widget beside the Sessions page. Older servers omit it. */
  sessions_widget_enabled: z.boolean().optional(),
});

export const settingsSchema = featureFlagsSchema.extend({
  /** @deprecated Removed in API 0.7. Omit this setting on new installations. */
  max_concurrent_sessions: z.number().int().min(1).nullable(),
});

export const updateSettingsInputSchema = settingsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "Expected at least one setting" });

type FlagValues = z.infer<typeof featureFlagsSchema>;
export type FeatureFlags = Omit<FlagValues, "notifications_enabled" | "machine_tokens_enabled"> & {
  /** @deprecated The inbox retires in API 0.7. */
  notifications_enabled: FlagValues["notifications_enabled"];
  /** @deprecated Machine credentials retire in API 0.7. */
  machine_tokens_enabled: FlagValues["machine_tokens_enabled"];
};
export type Settings = FeatureFlags & {
  /** @deprecated Independent sessions start without a global limit in API 0.7. */
  max_concurrent_sessions: z.infer<typeof settingsSchema>["max_concurrent_sessions"];
};
export type UpdateSettingsInput = { [K in keyof Settings]?: Settings[K] | undefined };
