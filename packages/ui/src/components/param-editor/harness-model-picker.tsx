import { HStack } from "@chakra-ui/react";
import { SettingsRow } from "../settings/settings-list";
import type { HarnessPresets } from "./harness-presets";
import { HarnessProfileMenu } from "./harness-profile-menu";
import { selectionOptionIcon } from "./inputs/selection-menu";
import { moveSelectedModelFirst } from "./model-option-order";
import type { SelectionOption, SelectionParam } from "./param-editor.types";
import { ParamEditorLabel } from "./param-editor-label";
import { ParamEditorRow } from "./param-editor-row";

interface HarnessModelPickerProps extends HarnessPresets {
  label: string;
  description?: string;
  /** `icon` is the harness extension's icon: an icon name or a `data:image/` URL. */
  harnesses: { id: string; name: string; disabled?: boolean; icon?: string }[];
  models: { id: string; name: string; description?: string }[];
  harnessId: string;
  model?: string;
  variant?: "settings";
  disabled?: boolean;
  lockHarness?: boolean;
  loadingHarnesses?: boolean;
  loadingModels?: boolean;
  onHarnessChange: (id: string) => void;
  onModelChange: (id: string) => void;
}

export const HarnessModelPicker = (props: HarnessModelPickerProps) => {
  const {
    label,
    description,
    harnesses,
    models,
    harnessId,
    model = "",
    disabled,
    loadingHarnesses,
    loadingModels,
    onHarnessChange,
    onModelChange,
  } = props;
  if (props.presets?.length) {
    const menu = (
      <HarnessProfileMenu
        {...props}
        fieldLabel={props.variant === "settings" ? label : undefined}
        agentOptions={harnesses.map((h) => ({
          value: h.id,
          label: h.name,
          icon: h.icon ? () => selectionOptionIcon(h, "3.5") : undefined,
          disabled: h.disabled,
        }))}
        modelOptions={models.map((m) => ({ value: m.id, label: m.name, description: m.description }))}
        selectedAgent={harnessId}
        selectedModel={model}
        onSelectAgent={onHarnessChange}
        onSelectModel={onModelChange}
        isDisabled={disabled}
        isAgentSwitchDisabled={props.lockHarness}
        isModelsLoading={loadingModels}
        form
      />
    );
    return props.variant === "settings" ? (
      <SettingsRow label={label} description={description} wide disabled={disabled}>
        {menu}
      </SettingsRow>
    ) : (
      <HStack px="sm" py="xs" justify="space-between">
        <ParamEditorLabel name={label} description={description} />
        {menu}
      </HStack>
    );
  }
  const options: SelectionOption[] = moveSelectedModelFirst(models, (modelOption) => modelOption.id === model).map(
    (modelOption) => ({ ...modelOption, icon: "Cpu" }),
  );
  if (loadingModels && options.length === 0)
    options.push({
      id: "model-loading",
      name: "Loading models…",
      icon: "Cpu",
      disabled: true,
    });
  const param: SelectionParam = {
    id: "model",
    name: label,
    description,
    type: "selection",
    defaultValue: model,
    options,
    placeholder: "Select model",
    searchable: models.length > 5,
    searchPlaceholder: "Search models…",
    emptyText: "No models available",
    disabled: disabled || (harnesses.length === 0 && !loadingHarnesses),
    group: {
      id: "harnessId",
      name: "Harness",
      defaultValue: harnessId,
      options: harnesses.map((harness) => ({ ...harness, icon: harness.icon ?? "Terminal" })),
      placeholder: loadingHarnesses ? "Loading harnesses…" : "Select harness",
      searchable: harnesses.length > 10,
      searchPlaceholder: "Search harnesses…",
      emptyText: "No harnesses available",
      disabled: disabled || props.lockHarness || loadingHarnesses,
    },
  };
  return (
    <ParamEditorRow
      onOpenSelection={props.onOpenPresets}
      variant={props.variant}
      param={param}
      values={{ model, harnessId }}
      onChange={(id, value) => {
        if (typeof value !== "string") return;
        if (id === "harnessId") onHarnessChange(value);
        if (id === "model") onModelChange(value);
      }}
    />
  );
};
