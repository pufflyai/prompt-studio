import { viewDataEvents, workbenchCommands } from "@pstdio/sdk/extensions";
import { featureFlagsSchema } from "pstdio-api-contracts";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { publishExtensionEvent } from "@/shared/extensions/extension-webview-broadcast";
import { getInstallationSettings, readConfirmedSettings } from "@/shared/settings/synced-settings";
import type { WorkbenchModuleContext } from "@/workbench/public/index";

const flagKeys = featureFlagsSchema.keyof().options;
const patchSchema = featureFlagsSchema
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const registerFeatureFlagCommands = (ctx: WorkbenchModuleContext) => {
  const settings = getInstallationSettings();
  ctx.commands.registerCommand(
    { id: workbenchCommands.readFeatureFlags.id, label: "Read feature flags" },
    {
      execute: async (input, context) => {
        if (!readConfirmedSettings()) await settings.bootstrap(context?.signal ?? new AbortController().signal);
        const confirmed = readConfirmedSettings();
        const preview =
          input && typeof input === "object" && "includePending" in input && input.includePending === true;
        return featureFlagsSchema.parse(preview ? { ...confirmed, ...settings.pending() } : confirmed);
      },
    },
  );
  ctx.commands.registerCommand(
    { id: workbenchCommands.updateFeatureFlags.id, label: "Update feature flags" },
    {
      execute: async (input) => {
        const patch = patchSchema.parse(input);
        await settings.saveFlags(patch);
        return featureFlagsSchema.parse(readConfirmedSettings());
      },
    },
  );
  let previous = readConfirmedSettings();
  let pending = settings.pending();
  const dispose = settings.subscribe(() => {
    const confirmed = readConfirmedSettings();
    const next = settings.pending();
    if (confirmed === previous && flagKeys.every((key) => next[key] === pending[key])) return;
    previous = confirmed;
    pending = next;
    const projectId = getDashboardSelectedProjectId(ctx);
    if (projectId) publishExtensionEvent({ id: viewDataEvents.featureFlagsChanged.id, projectId });
  });
  return { dispose };
};
