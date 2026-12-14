import type { ControlsQueryResult, ControlValueMap } from "@pstdio/sdk/extensions";

export const mergeControlDraft = (
  draft: ControlValueMap,
  saved: ControlValueMap,
  changed: Record<string, number>,
  editingSettings?: ControlsQueryResult,
) => {
  const values = { ...saved };
  // Settings can include hidden metadata such as revisions. Keep those paired
  // with the edit, while untouched controls still follow remote changes.
  if (editingSettings) {
    const params = [
      ...(editingSettings.params ?? []),
      ...(editingSettings.groups ?? []).flatMap((group) => group.params),
    ];
    const controls = new Set(params.map((param) => param.id));
    for (const id of Object.keys(saved)) {
      if (!controls.has(id) && id in draft) values[id] = draft[id];
    }
  }
  for (const id of Object.keys(changed)) {
    if (id in draft) values[id] = draft[id];
  }
  return values;
};
