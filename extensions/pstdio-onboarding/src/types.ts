import { z } from "zod";

export const onboardingHarnessSchema = z.enum(["codex", "open-code", "claude-code", "pi"]);
export const onboardingWorkAreaSchema = z.enum(["coding", "planning"]);
export const onboardingStateSchema = z.object({
  completed: z.boolean(),
  hidden: z.boolean(),
  harnesses: z.array(onboardingHarnessSchema).nullable(),
  workAreas: z.array(onboardingWorkAreaSchema).nullable(),
});
export const updateOnboardingSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("start") }).strict(),
  z.object({ step: z.literal("skip") }).strict(),
  z.object({ step: z.literal("visibility"), hidden: z.boolean() }).strict(),
  z.object({ step: z.literal("harnesses"), harnesses: z.array(onboardingHarnessSchema) }).strict(),
  z.object({ step: z.literal("complete"), workAreas: z.array(onboardingWorkAreaSchema) }).strict(),
]);
export const onboardingInfoSchema = z.object({
  state: onboardingStateSchema,
  resumeWork: z.boolean().optional(),
  detectedHarnesses: z.array(onboardingHarnessSchema),
  installedExtensions: z.array(z.string()),
  platform: z.string(),
  packs: z.object({ coding: z.array(z.string()), planning: z.array(z.string()) }).optional(),
});
export type OnboardingHarness = z.infer<typeof onboardingHarnessSchema>;
export type OnboardingWorkArea = z.infer<typeof onboardingWorkAreaSchema>;
export type OnboardingState = z.infer<typeof onboardingStateSchema>;
export type OnboardingInfo = z.infer<typeof onboardingInfoSchema>;
export type UpdateOnboarding = z.infer<typeof updateOnboardingSchema>;

export const onboardingPacks = { coding: "pstdio.code", planning: "pstdio.planning" } as const;
export const onboardingExtensions = (
  workAreas: readonly OnboardingWorkArea[],
  packs: OnboardingInfo["packs"] = { coding: [], planning: [] },
) => (workAreas.length ? [...new Set(workAreas.flatMap((area) => packs?.[area] ?? []))] : ["pstdio.base-themes"]);

export interface PackEntry {
  extensionId?: string;
  installName: string;
  publisher?: string;
  extensionPack?: readonly string[];
}

export const catalogId = ({ extensionId, installName, publisher }: PackEntry) => {
  if (extensionId) return extensionId;
  if (installName.includes(".")) return installName;
  return publisher ? `${publisher}.${installName}` : undefined;
};

export const packMembers = (
  inventory: { extensions: readonly PackEntry[]; marketplace: readonly PackEntry[] },
  id: string,
) => {
  // Installation reuses the first matching project source before consulting the registry.
  const entry =
    inventory.extensions.find((entry) => entry.extensionId === id) ??
    inventory.marketplace.find((entry) => catalogId(entry) === id);
  return entry?.extensionPack;
};
