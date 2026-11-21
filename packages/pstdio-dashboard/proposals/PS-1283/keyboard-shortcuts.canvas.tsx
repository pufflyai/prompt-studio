import { Button, Stack } from "@chakra-ui/react";
import { SettingsPage } from "@pstdio/ui";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { useState } from "react";

export default { title: "Proposals/PS-1283 Keyboard shortcuts" };
export const EditShortcut = () => {
  const defaults: Record<string, string> = { Settings: "Mod+,", "Keyboard shortcuts": "Mod+/" };
  const [action, select] = useState("Settings");
  const [overrides, save] = useState<Record<string, string>>({});
  const [draft, edit] = useState<string>();
  const current = overrides[action] ?? defaults[action]!;
  const dirty = draft !== undefined && draft !== current;
  return (
    <SettingsPage
      title="Keyboard shortcuts"
      changes={{
        dirty,
        disabled: !draft?.trim(),
        onReset: () => edit(undefined),
        onSave: () => {
          save({ ...overrides, [action]: draft! });
          edit(undefined);
        },
      }}
    >
      <Stack>
        <ParamEditorRow
          fullWidth
          param={{
            id: "action",
            name: "Action",
            type: "selection",
            searchable: true,
            defaultValue: action,
            disabled: dirty,
            options: Object.keys(defaults).map((id) => ({ id, name: id })),
          }}
          onChange={(_, value) => {
            select(String(value));
            edit(undefined);
          }}
        />
        <ParamEditorRow
          fullWidth
          changeDelay={0}
          param={{
            id: "keys",
            name: "Shortcut",
            type: "text",
            singleLine: true,
            defaultValue: draft ?? current,
            description: "Type a shortcut, for example Alt+Shift+K.",
          }}
          onChange={(_, value) => edit(String(value))}
        />
        <Button
          alignSelf="start"
          variant="ghost"
          size="sm"
          disabled={(draft ?? current) === defaults[action]}
          onClick={() => edit(defaults[action])}
        >
          Restore default
        </Button>
      </Stack>
    </SettingsPage>
  );
};
