import { Box, CloseButton, Input } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { SettingsGroup, SettingsList, type SettingsListGroup, SettingsRow } from "@/components/settings/settings-list";
import { ScopedDialog as Dialog } from "@/utils/scoped-overlays";
import { createExamples } from "../../create-examples";

const themes = [
  { id: "prompt-light", name: "Prompt Light", icon: "lightbulb" },
  { id: "prompt-dark", name: "Prompt Dark", icon: "eye" },
  { id: "windows-98", name: "Windows 98", icon: "layers" },
];

/** A settings screen with its own state, so switches and selections respond in the canvas. */
const ProjectSettings = (props: { width?: string }) => {
  const [theme, setTheme] = useState("prompt-light");
  const [notifications, setNotifications] = useState(true);
  const [tokens, setTokens] = useState(false);
  const [folder, setFolder] = useState("~/Projects/prompt-studio/workspaces/default");
  const groups: SettingsListGroup[] = [
    {
      id: "appearance",
      title: "Appearance",
      fields: [
        {
          id: "theme",
          type: "selection",
          label: "Theme",
          description: "Colors and shapes for every panel and extension view.",
          value: theme,
          options: themes,
          onChange: setTheme,
        },
      ],
    },
    {
      id: "beta",
      title: "Beta features",
      description: "Early features that may change before they ship.",
      fields: [
        {
          id: "notifications",
          type: "boolean",
          label: "Notifications",
          description: "Show a desktop notification when a long run finishes.",
          value: notifications,
          onChange: setNotifications,
        },
        {
          id: "tokens",
          type: "boolean",
          label: "Machine tokens",
          description: "Let scripts on this machine call the API with a scoped token.",
          value: tokens,
          onChange: setTokens,
        },
      ],
    },
    {
      id: "storage",
      title: "Storage",
      fields: [
        {
          id: "folder",
          type: "action",
          label: "Project folder",
          description: "New workspaces are created here.",
          value: folder,
          actionLabel: "Change",
          onActivate: () => setFolder("~/Documents/Prompt Studio"),
        },
      ],
    },
  ];
  return (
    <Box w={props.width ?? "full"} maxW="3xl" p="lg">
      <SettingsList groups={groups} />
    </Box>
  );
};

/** Rows composed by hand, for a control the field types do not cover. */
const ComposedRows = () => {
  const [name, setName] = useState("Prompt Studio");
  return (
    <Box maxW="3xl" p="lg">
      <SettingsGroup title="Project" description="Shown in the sidebar and window title.">
        <SettingsRow label="Name" description="Up to 40 characters." wide>
          {(control) => <Input {...control} size="sm" value={name} onChange={(event) => setName(event.target.value)} />}
        </SettingsRow>
        <SettingsRow label="Sync" description="Changes save as you make them." status="Saving…" disabled>
          <Box textStyle="label/S/regular" color="fg.muted">
            On
          </Box>
        </SettingsRow>
      </SettingsGroup>
    </Box>
  );
};

const meta = {
  component: ProjectSettings,
} satisfies CanvasMeta<typeof ProjectSettings>;
type Story = CanvasFrame<typeof meta>;

const Page: Story = { id: "recipes-settings--page" };
const Narrow: Story = {
  id: "recipes-settings--narrow",
  name: "Narrow panel",
  description: "Selections and actions move under their label below 28rem; switches stay beside it.",
  args: { width: "20rem" },
};
const Composed: Story = {
  id: "recipes-settings--composed",
  name: "Composed rows",
  render: () => <ComposedRows />,
};
const InDialog: Story = {
  id: "recipes-settings--in-dialog",
  name: "In a dialog",
  decorators: [
    (Story) => (
      <Dialog.Root defaultOpen size="md" scrollBehavior="inside">
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Settings</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body p="0">
              <Story />
            </Dialog.Body>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" aria-label="Close settings" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    ),
  ],
};

export const SettingsListExamples = createExamples(meta, { Page, Narrow, Composed, InDialog });
