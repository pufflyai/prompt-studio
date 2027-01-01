import {
  type ControlsQueryResult,
  defineSettingsPanel,
  defineView,
  type ExtensionContextBase,
  l10n,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { changed, fields, listProfiles, remove, save } from "./profiles";

const title = l10n("title", "Agent profiles");
export const query = async (ctx: ExtensionContextBase): Promise<ControlsQueryResult> => {
  const { profiles } = await listProfiles(ctx);
  const groups: NonNullable<ControlsQueryResult["groups"]> = [
    {
      id: "profiles",
      title: profiles.length ? "Saved profiles" : "No saved profiles",
      description:
        "Reuse a harness, model and run options across projects on this device. Removing a profile leaves its settings unavailable until you choose another.",
      params: [],
    },
  ];
  const actionBindings: NonNullable<ControlsQueryResult["actionBindings"]> = [{ id: "add", groupId: "profiles" }];
  for (const { id, name, harnessId, model, params, reason, updatedAt, appearance, instructions } of profiles) {
    const options = Object.entries(params ?? {}).map(([key, value]) => `${key.replaceAll("_", " ")} ${value}`);
    const summary = [harnessId.split(".").at(-1), model ?? "Default model", ...options].join(" · ");
    groups.push({
      id,
      ...(appearance && { appearance }),
      title: name,
      description: reason ? `${summary} · Unavailable. ${reason}` : summary,
      params: [],
    });
    const ref = { profileId: id, expected: updatedAt };
    actionBindings.push(
      {
        id: "edit",
        groupId: id,
        params: {
          ...ref,
          name,
          ...(appearance && { appearance }),
          ...(instructions && { instructions }),
          harness: { harnessId, model, params },
        },
      },
      { id: "remove", groupId: id, params: ref },
    );
  }
  return { groups, actionBindings };
};
const actions = [
  {
    id: "add",
    label: l10n("add", "Add profile"),
    icon: "Plus",
    command: save.ref,
    input: fields,
    submitLabel: "Add profile",
  },
  {
    id: "edit",
    label: l10n("edit", "Edit profile"),
    icon: "Pencil",
    command: save.ref,
    input: fields,
    submitLabel: "Save changes",
  },
  { id: "remove", label: l10n("remove", "Remove profile"), icon: "Trash2", command: remove.ref },
];
export const view = defineView({
  id: "profiles",
  title,
  body: { kind: "composed", render: () => <Controls refreshEvents={[changed]} actions={actions} query={query} /> },
});
export const panel = defineSettingsPanel({
  id: "profiles",
  view: view.ref,
  slot: workbenchSlots.extensionSettings,
  settingKeys: ["profiles"],
});
