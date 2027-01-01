export interface HarnessPresets {
  presets?: { id: string; name: string; description: string; disabled?: boolean }[];
  selectedPreset?: string;
  onPresetChange?: (id: string) => void;
  onOpenPresets?: () => void;
}

// Model IDs are supplied by harnesses. Keep preset keys distinct even if a model uses the same prefix.
export const presetOptions = (props: HarnessPresets, modelIds: string[]) => {
  const keys = new Set(modelIds);
  return (props.presets ?? []).map((preset) => {
    let key = `preset:${preset.id}`;
    while (keys.has(key)) key = `:${key}`;
    keys.add(key);
    return { ...preset, key, selected: preset.id === props.selectedPreset };
  });
};
