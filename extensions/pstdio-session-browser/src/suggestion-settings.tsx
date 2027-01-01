import {
  type ControlsQueryResult,
  type ControlValueMap,
  defineSettingsPanel,
  defineView,
  type ExtensionContextBase,
  type ExtensionHarnessInput,
  type HarnessControl,
  l10n,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { type Choice, profileControl, resolveChoice } from "./agent-profiles";

const enabledSetting = "suggestedReplies.enabled";
const harnessSetting = "suggestedReplies.harness";
const unselected: ExtensionHarnessInput = { harnessId: "" };

export const suggestionSettingProperties = {
  [enabledSetting]: {
    type: "boolean",
    scope: "device",
    default: false,
    title: l10n("suggestions.enabled", "Suggest replies"),
  },
  [harnessSetting]: {
    type: "object",
    scope: "device",
    title: l10n("suggestions.model", "Suggestion model"),
  },
} as const;

const readSettings = async (ctx: ExtensionContextBase) => {
  const settings = await ctx.settings.all();
  return {
    enabled: settings[enabledSetting] === true,
    harness: (settings[harnessSetting] as Choice | undefined) ?? unselected,
  };
};

/** The chosen model, or nothing while suggestions are off or have no model. */
export const readSuggestionModel = async (ctx: ExtensionContextBase) => {
  const { enabled, harness } = await readSettings(ctx);
  if (!enabled) return;
  const selected = await resolveChoice(ctx, harness);
  return selected.harnessId ? selected : undefined;
};

// The last failed attempt per project. The chat stays quiet; Settings explains why nothing appears.
const failures = new Map<string, string>();
export const suggestionSucceeded = (projectId: string) => failures.delete(projectId);
export const suggestionFailed = (ctx: ExtensionContextBase, error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  failures.set(ctx.projectId, message);
  ctx.logger.warn(`Could not suggest a reply: ${message}`);
};

const modelDescription = (failure: string | undefined) => {
  const description =
    "Receives your last message and the agent's reply after each turn. A small, fast model works best.";
  return failure ? `${description} The last suggestion failed: ${failure}` : description;
};

export const querySuggestionSettings = async (ctx: ExtensionContextBase): Promise<ControlsQueryResult> => {
  const { enabled, harness } = await readSettings(ctx);
  const picker = await profileControl(ctx, harness);
  const custom = "harnessId" in harness ? harness : unselected;
  const model = {
    id: harnessSetting,
    name: "Suggestion model",
    description: picker ? undefined : modelDescription(failures.get(ctx.projectId)),
    type: "harness",
    // Opening this page must not select a model or drop a saved one that is unavailable right now.
    preserveSettings: true,
    // TODO(SDK): drop the cast once the released SDK types `requires`.
    requires: "text-generation",
    defaultValue: { ...custom },
  } as HarnessControl;
  return {
    params: [
      {
        id: enabledSetting,
        name: "Suggest replies",
        description:
          "When the agent finishes, show a likely reply in the empty chat input. Press Space to fill it in. It is never sent for you.",
        type: "boolean",
        defaultValue: enabled,
      },
      ...(picker
        ? [
            {
              ...picker,
              name: "Suggestion model",
              description: `${picker.description} ${modelDescription(failures.get(ctx.projectId))}`,
            },
          ]
        : []),
      ...("profileId" in harness ? [] : [{ ...model, name: picker ? "Custom harness and model" : model.name }]),
    ],
    values: {
      [enabledSetting]: enabled,
      ...(picker ? { profileId: picker.defaultValue } : {}),
      [harnessSetting]: { ...custom },
    },
  };
};

export const saveSuggestionSetting = async (
  ctx: ExtensionContextBase,
  input: { controlId: string; value: ControlValueMap[string] },
) => {
  const { controlId, value } = input;
  if (controlId === enabledSetting && typeof value === "boolean") await ctx.settings.set(controlId, value);
  else if (controlId === "profileId" && typeof value === "string" && value)
    await ctx.settings.set(harnessSetting, value === "custom" ? unselected : { profileId: value });
  else if (controlId === harnessSetting && value && typeof value === "object" && "harnessId" in value)
    await ctx.settings.set(controlId, value);
  else throw new Error("Unknown suggestion setting.");
  // A failure belongs to the setup it happened with.
  failures.delete(ctx.projectId);
};

export const suggestionSettings = defineView({
  id: "suggestion-settings",
  title: l10n("suggestions.title", "Chat input suggestions"),
  body: {
    kind: "composed",
    render: () => <Controls query={querySuggestionSettings} onValueChange={saveSuggestionSetting} />,
  },
});

export const suggestionSettingsPanel = defineSettingsPanel({
  id: "suggestion-settings",
  view: suggestionSettings.ref,
  settingKeys: Object.keys(suggestionSettingProperties),
  slot: workbenchSlots.extensionSettings,
});
