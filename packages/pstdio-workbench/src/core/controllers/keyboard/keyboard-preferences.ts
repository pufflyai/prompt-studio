import { getKeybindingSteps } from "../../registries/keybindings/keybinding-registry";
import {
  readShortcutPreferences,
  SHORTCUT_PREFERENCE_KEY,
  type ShortcutAssignment,
} from "../../registries/keybindings/shortcut-preferences";
import type { WorkbenchCore } from "../../workbench-core-types";
import {
  validateDirectShortcutCollision,
  validateShortcutAlias,
  validateShortcutAssignment,
} from "./shortcut-validation";

type ShortcutPreferences = ReturnType<typeof readShortcutPreferences>;

export const createKeyboardPreferences = (getCore: () => WorkbenchCore, refresh: () => void) => {
  let pending = Promise.resolve();
  const update = (apply: (core: WorkbenchCore, config: ShortcutPreferences) => ShortcutPreferences | undefined) => {
    // Aliases and assignments share one preference. Each write needs the outcome of the previous write.
    const operation = pending.then(async () => {
      const core = getCore();
      const next = apply(core, readShortcutPreferences(core.preferences));
      if (!next) return;
      await core.preferences.setValue(SHORTCUT_PREFERENCE_KEY, { ...next }, { scope: "user" });
      refresh();
    });
    pending = operation.catch(() => {});
    return operation;
  };
  return {
    getAssignment(id: string) {
      return readShortcutPreferences(getCore().preferences).overrides[id];
    },
    setAssignment(id: string, assignment: ShortcutAssignment) {
      return update((core, config) => {
        validateShortcutAssignment(core, id, assignment);
        return { ...config, overrides: { ...config.overrides, [id]: assignment } };
      });
    },
    resetAssignment(id: string) {
      return update((core, config) => {
        if (!config.overrides[id]) return;
        const declared = core.keybindings.listKeybindings().find((binding) => core.keybindings.getId(binding) === id);
        const steps = getKeybindingSteps(declared?.keybinding ?? "");
        if (!declared?.layer && steps.length) validateDirectShortcutCollision(core, id, steps);
        const overrides = { ...config.overrides };
        delete overrides[id];
        return { ...config, overrides };
      });
    },
    /** @deprecated Assign the action to a shared layer instead. */
    getAlias(extensionId: string) {
      return readShortcutPreferences(getCore().preferences).aliases[extensionId];
    },
    /** @deprecated Assign the action to a shared layer instead. */
    setAlias(extensionId: string, alias: string) {
      return update((_core, config) => {
        const normalized = alias.trim().toUpperCase();
        validateShortcutAlias(config.aliases, extensionId, normalized);
        const aliases = { ...config.aliases };
        if (normalized) aliases[extensionId] = normalized;
        else delete aliases[extensionId];
        return { ...config, aliases };
      });
    },
  };
};
