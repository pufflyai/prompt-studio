import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { normalizeHotkey, parseHotkey } from "@tanstack/hotkeys";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { isShortcutInputKey, withNamedKeyCase } from "pstdio-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getKeybindingSteps, type WorkbenchCore } from "../../../workbench/model";
import { useShortcutCatalog } from "../../../workbench/shell/keybindings/use-shortcut-catalog";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../../workbench/shell/settings/settings-module";
import { useSettingsChanges } from "../../../workbench/shell/settings/settings-page-context";

const directShortcuts = (workbench: WorkbenchCore, catalog: ReturnType<WorkbenchCore["keyboard"]["catalog"]>) => {
  const defaults = new Map<string, string>();
  const seen = new Set<string>();
  for (const binding of workbench.keybindings.listKeybindings()) {
    const id = workbench.keybindings.getId(binding);
    // Overrides are keyed by id. A shared id cannot be edited independently.
    if (seen.has(id)) defaults.delete(id);
    else if (
      !binding.layer &&
      !(binding.action.kind === "command" && binding.action.commandId === WORKBENCH_SETTINGS_OPEN_COMMAND_ID)
    ) {
      // The desktop application menu owns the Settings accelerator independently of the workbench.
      defaults.set(id, getKeybindingSteps(binding.keybinding).join(" "));
    }
    seen.add(id);
  }
  return catalog
    .flatMap(({ id, label, binding }) => {
      const original = defaults.get(id);
      if (!original || binding.layer) return [];
      const current = getKeybindingSteps(binding.keybinding).join(" ");
      return [{ id, name: label, description: current, original }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

export const KeyboardShortcutsSettingsPanel = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { t } = useTranslation("settings");
  const { catalog } = useShortcutCatalog(workbench);
  const options = directShortcuts(workbench, catalog);
  const [id, select] = useState("");
  const [draft, setDraft] = useState<string | null>();
  const [saving, setSaving] = useState(false);
  const selected = options.find((option) => option.id === id);
  const assignment = selected && workbench.keyboard.getAssignment(id);
  const current = assignment?.disabled ? "" : (selected?.description ?? "");
  // null stages removal of the override so future changes to the registered default still apply.
  const value = draft === null ? (selected?.original ?? "") : (draft ?? current);
  const dirty = draft === null ? Boolean(assignment) || !selected : draft !== undefined && draft !== current;
  useSettingsChanges({
    dirty,
    saving,
    disabled: !selected || !value.trim(),
    onReset: () => setDraft(undefined),
    onSave: async () => {
      if (!selected || !value.trim()) throw new Error(t("keyboardShortcuts.unavailable"));
      const chord = withNamedKeyCase(value.trim());
      if (draft !== null && (/\s/.test(chord) || !isShortcutInputKey(parseHotkey(chord).key ?? ""))) {
        throw new Error(t("keyboardShortcuts.invalidChord"));
      }
      // A pre-existing override can free these keys in the catalog while Electron still owns them.
      if (normalizeHotkey(chord) === normalizeHotkey("Mod+,")) throw new Error(t("keyboardShortcuts.reserved"));
      setSaving(true);
      try {
        if (draft === null) await workbench.keyboard.resetAssignment(id);
        else await workbench.keyboard.setAssignment(id, { keybinding: chord });
        setDraft(undefined);
      } finally {
        setSaving(false);
      }
    },
  });

  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      <ParamEditorRow
        fullWidth
        param={{
          id: "action",
          name: t("keyboardShortcuts.action"),
          type: "selection",
          searchable: true,
          searchPlaceholder: t("keyboardShortcuts.search"),
          placeholder: t("keyboardShortcuts.select"),
          disabled: dirty || saving,
          defaultValue: id,
          options,
        }}
        onChange={(_, choice) => {
          select(String(choice));
          setDraft(undefined);
        }}
      />
      {selected && (
        <>
          <ParamEditorRow
            fullWidth
            changeDelay={0}
            readOnly={saving}
            param={{
              id: "shortcut",
              name: t("keyboardShortcuts.keys"),
              type: "text",
              singleLine: true,
              defaultValue: value,
              description: t("keyboardShortcuts.example"),
            }}
            onChange={(_, keys) => setDraft(String(keys))}
          />
          <SdkButton
            data-size="sm"
            data-variant="ghost"
            disabled={saving || draft === null || (!assignment && !dirty)}
            onClick={() => setDraft(assignment ? null : undefined)}
            style={{ alignSelf: "start" }}
          >
            {t("keyboardShortcuts.restore")}
          </SdkButton>
        </>
      )}
      {!selected && dirty && <p role="status">{t("keyboardShortcuts.unavailable")}</p>}
    </div>
  );
};
