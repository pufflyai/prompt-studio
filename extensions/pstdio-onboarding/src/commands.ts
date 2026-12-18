import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { detectHarnesses } from "./detect-harnesses";
import { createSetupState } from "./state";
import { onboardingPacks, packMembers, updateOnboardingSchema } from "./types";

const state = createSetupState();
export const commands = {
  status: defineCommand({
    id: "project-setup-status",
    title: l10n("commands.status", "Read project setup status"),
    readOnly: true,
    run: (ctx) => state.status(ctx),
  }),
  preferences: defineCommand({
    id: "preferences",
    title: l10n("commands.preferences", "Read onboarding preferences"),
    cli: true,
    run: (ctx) => state.read(ctx),
  }),
  read: defineCommand({
    id: "read",
    cli: true,
    title: l10n("commands.read", "Read onboarding choices"),
    run: async (ctx) => {
      if (!ctx.extensions) throw new Error("This host does not support extension management.");
      const home = await ctx.workspaces.getDefault();
      const detectionPending = home?.initializing === true;
      const [saved, detectedHarnesses, inventory] = await Promise.all([
        state.load(ctx),
        detectionPending ? [] : detectHarnesses(ctx.process),
        ctx.extensions.list({ registryOrigins: true }),
      ]);
      return {
        info: {
          state: saved.current,
          resumeWork: saved.resumeWork,
          detectedHarnesses,
          installedExtensions: [...new Set(inventory.extensions.map((entry) => entry.extensionId))],
          platform: process.platform,
          packs: {
            coding: [...(packMembers(inventory, onboardingPacks.coding) ?? [])],
            planning: [...(packMembers(inventory, onboardingPacks.planning) ?? [])],
          },
        },
        inventory,
        detectionPending,
      };
    },
  }),
  update: defineCommand({
    id: "update",
    cli: true,
    title: l10n("commands.update", "Save onboarding choices"),
    mutating: true,
    params: { request: params.json({ required: true }) },
    run: (ctx, input) => state.update(ctx, updateOnboardingSchema.parse(input.request)),
  }),
};
