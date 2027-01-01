import { type HarnessPresets, presetOptions } from "./harness-presets";
import { moveSelectedModelFirst } from "./model-option-order";
import type { SelectionOption, SelectionParam } from "./param-editor.types";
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
  const presets = presetOptions(
    props,
    models.map((m) => m.id),
  );
  const selected = presets.find((p) => p.selected)?.key ?? model;
  const options: (SelectionOption & { section?: string })[] = moveSelectedModelFirst(
    models,
    (modelOption) => modelOption.id === model,
  ).map((modelOption) => ({ ...modelOption, icon: "Cpu", section: presets.length ? "Models" : undefined }));
  if (loadingModels && options.length === 0)
    options.push({
      id: "model-loading",
      name: "Loading models…",
      icon: "Cpu",
      disabled: true,
    });
  options.unshift(
    ...presets.map((p) => ({
      id: p.key,
      name: p.name,
      description: p.description,
      disabled: p.disabled,
      icon: "Bookmark",
      section: "Presets",
      actionOnly: true,
    })),
  );
  const param: SelectionParam = {
    id: "model",
    name: label,
    description,
    type: "selection",
    defaultValue: selected,
    options,
    placeholder: "Select model",
    searchable: options.length > 5,
    searchPlaceholder: "Search models…",
    emptyText: "No models available",
    disabled: disabled || (!presets.length && harnesses.length === 0 && !loadingHarnesses),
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
      values={{ model: selected, harnessId }}
      onChange={(id, value) => {
        if (typeof value !== "string") return;
        if (id === "harnessId") onHarnessChange(value);
        if (id === "model") {
          const preset = presets.find((p) => p.key === value);
          if (!preset) onModelChange(value);
          else if (!preset.disabled) props.onPresetChange?.(preset.id);
        }
      }}
    />
  );
};
