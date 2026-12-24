import type { PreferenceRegistry } from "../../registries/preferences/preference-registry";
import { floatingSidePanelPreferences } from "./floating-side-panel-preferences";

export const sidePanelPreferences = {
  // The key predates the floating panel's own alignment; keep it so saved choices survive.
  alignment: "workbench.sidePanelBubble.alignment",
} as const;

export const registerSidePanelPreferences = (preferences: PreferenceRegistry) =>
  preferences.registerSchema({
    properties: {
      [sidePanelPreferences.alignment]: {
        type: "string",
        scope: "user",
        default: "right",
        enum: ["left", "center", "right"],
      },
      [floatingSidePanelPreferences.movement]: {
        type: "string",
        scope: "user",
        default: "snap",
        enum: ["snap", "free"],
      },
      [floatingSidePanelPreferences.frame]: { type: "object", scope: "user", default: {} },
    },
  });
