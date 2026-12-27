import type { ControlsQueryResult, ControlValueMap } from "@pstdio/sdk/extensions";
import type { InputGroup, Param } from "@pstdio/ui/param-editor";
import type { ViewToolbarAction } from "../../model/registries/renderers/view-toolbar-action";
import { uniqueToolbarActions } from "../view-toolbar-actions";

export const controlActions = (
  toolbarActions?: ViewToolbarAction[],
  bindings?: ControlsQueryResult["actionBindings"],
  groupId?: string,
) => {
  const declared = uniqueToolbarActions(toolbarActions);
  const actions =
    bindings?.flatMap((binding) => {
      if (binding.groupId !== groupId) return [];
      const action = declared?.find((item) => item.id === binding.id);
      if (!action) return [];
      return [{ ...action, args: { ...(typeof action.args === "object" ? action.args : {}), ...binding.params } }];
    }) ?? declared;
  const forms = actions?.filter((action) => action.params && Object.keys(action.params).length);
  return { actions, inlineAction: forms?.length === 1 ? forms[0] : undefined };
};

export interface ControlsViewState {
  params: Param[];
  groups: InputGroup[];
  actionBindings?: ControlsQueryResult["actionBindings"];
  values: ControlValueMap;
  readOnly: boolean;
  loading: boolean;
  changed: Record<string, number>;
  error?: string;
  /** Rejected changes, by control. */
  fieldErrors?: Record<string, string>;
}

export const withoutKey = <T>(record: Record<string, T> | undefined, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record ?? {}).filter(([id]) => id !== key));

/** A rejected change gives way to the saved value, with the reason beside its control. Newer edits stay. */
export const rejectControlChange = (
  previous: ControlsViewState,
  change: { id: string; revision: number; saved: ControlValueMap; message: string },
): ControlsViewState => {
  const { id, revision, saved, message } = change;
  if (previous.changed[id] !== revision) return previous;
  return {
    ...previous,
    values: { ...previous.values, [id]: saved[id] },
    changed: withoutKey(previous.changed, id),
    fieldErrors: { ...previous.fieldErrors, [id]: message },
  };
};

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

export const credentialPlacement = ({
  params,
  groups,
}: {
  params?: unknown[];
  groups?: { id: string; collapsible?: boolean; params?: unknown[] }[];
}) => {
  if (
    !params?.length &&
    groups?.[0] &&
    ((groups.length === 1 && groups[0].collapsible) || (groups[0].params?.length === 0 && !groups[0].collapsible))
  )
    return `group/${groups[0].id}`;
  return params?.length || groups?.length ? "footer" : "standalone";
};

// A dirty password needs a stable parent, but restrictions on ordinary fields must refresh.
const retainCredentialLayout = (previous: { params: Param[]; groups: InputGroup[] }, result: ControlsQueryResult) => {
  const params = [...(result.params ?? []), ...(result.groups ?? []).flatMap((group) => group.params)];
  const current = new Map(params.map((param) => [param.id, param]));
  const refresh = (param: Param): Param => current.get(param.id) ?? { ...param, readOnly: true };
  return {
    params: previous.params.map(refresh),
    groups: previous.groups.map((group) => ({ ...group, params: group.params.map(refresh) })),
  };
};

export const canHostInlineForm = (group: InputGroup, placement: string) =>
  group.title &&
  group.collapsible &&
  group.defaultCollapsed &&
  !group.params.length &&
  placement !== `group/${group.id}`;

export const reconcileControls = (
  previous: ControlsViewState,
  result: ControlsQueryResult,
  saved: ControlValueMap,
  editingSettings: boolean,
  credentialDirty: boolean,
  dirtyGroups: ReadonlySet<string>,
  toolbarActions?: ViewToolbarAction[],
) => {
  const readOnly = Boolean(result.readOnly);
  let actionBindings = result.actionBindings;
  // A partial refresh must not unmount a staged form. Keep it until reset or recovery.
  for (const id of dirtyGroups) {
    if (!previous.groups.some((group) => group.id === id)) continue;
    const next = result.groups?.find((group) => group.id === id);
    if (!next || !canHostInlineForm(next, credentialPlacement(result)) || !actionBindings)
      return { ...previous, readOnly: true };

    // Keep refreshed arguments, but never submit through a missing or ambiguous binding.
    const ids = new Set(
      previous.actionBindings?.filter((binding) => binding.groupId === id).map((binding) => binding.id),
    );
    const refreshed = actionBindings.filter((binding) => binding.groupId === id);
    for (const actionId of ids) {
      if (refreshed.filter((binding) => binding.id === actionId).length !== 1) return { ...previous, readOnly: true };
    }
    if (controlActions(toolbarActions, refreshed, id).inlineAction) continue;

    // Defer newly competing forms on this row until Save or Reset.
    actionBindings = actionBindings.filter((binding) => binding.groupId !== id || ids.has(binding.id));
    if (!controlActions(toolbarActions, actionBindings, id).inlineAction) return { ...previous, readOnly: true };
  }
  // Changing parents would discard the host's uncontrolled password inputs.
  const layout =
    credentialDirty && credentialPlacement(previous) !== credentialPlacement(result)
      ? retainCredentialLayout(previous, result)
      : result;
  return {
    ...previous,
    params: layout.params ?? [],
    groups: layout.groups ?? [],
    actionBindings,
    values: mergeControlDraft(previous.values, saved, previous.changed, editingSettings ? result : undefined),
    readOnly,
    loading: false,
  };
};
