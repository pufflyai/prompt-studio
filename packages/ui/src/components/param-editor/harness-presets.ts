export interface HarnessPresets {
  presets?: { id: string; name: string; icon?: string; color?: string; description: string; disabled?: boolean }[];
  selectedPreset?: string;
  onPresetChange?: (id: string) => void;
  onOpenPresets?: () => void;
  /** Browsing a different harness must not commit an unfinished choice. */
  onBrowseHarness?: (id: string) => void;
  browsedModels?: { value: string; label: string; description?: string }[];
  browseError?: string;
  onChooseModel?: (agent: string, model: string) => void;
}
