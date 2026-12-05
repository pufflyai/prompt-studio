/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import {
  BrowserModal,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SettingsMenu,
  type SettingsMenuField,
} from "@pstdio/ui-core/components";
import { CodeXml, Folder, PanelTop } from "lucide-react";
import { useState } from "react";
import { Gallery } from "../gallery-frame";

const folders = [
  { id: "~/Documents/Prompt Studio", label: "Prompt Studio", detail: "~/Documents/Prompt Studio" },
  { id: "~/Documents/Chats", label: "Chats", detail: "~/Documents/Chats" },
  { id: "~/Projects", label: "Projects", detail: "~/Projects" },
];

const LearnMore = () => (
  <Popover>
    <PopoverTrigger
      css={{
        display: "inline",
        padding: 0,
        border: 0,
        background: "transparent",
        color: "var(--pstdio-fg-info)",
        font: "inherit",
        cursor: "pointer",
        textDecoration: "underline",
      }}
    >
      Learn more
    </PopoverTrigger>
    <PopoverContent aria-label="About full access">
      Full access includes the workspace permissions and also allows changes outside the workspace.
    </PopoverContent>
  </Popover>
);

const GeneralPreferences = () => {
  const [permissions, setPermissions] = useState<"ask" | "workspace" | "full">("full");
  const [folder, setFolder] = useState(folders[0].id);
  const [choosingFolder, setChoosingFolder] = useState(false);
  const [destination, setDestination] = useState("vscode");
  const [language, setLanguage] = useState("auto");
  const [closePolicy, setClosePolicy] = useState("shortcut");
  const [menuBar, setMenuBar] = useState(true);
  const [fullView, setFullView] = useState(false);
  const [preventSleep, setPreventSleep] = useState(false);

  const access: SettingsMenuField[] = [
    {
      id: "workspace",
      type: "boolean",
      label: "Default permissions",
      description:
        "By default, the agent can read and edit files in its workspace. It can ask for additional access when needed.",
      value: permissions !== "ask",
      disabled: permissions === "full",
      onChange: (checked) => setPermissions(checked ? "workspace" : "ask"),
    },
    {
      id: "full",
      type: "boolean",
      label: "Full access",
      description: (
        <>
          With full access, the agent can edit files outside its workspace and run commands with network access without
          asking for approval. <LearnMore /> about elevated risks.
        </>
      ),
      value: permissions === "full",
      onChange: (checked) => setPermissions(checked ? "full" : "workspace"),
    },
  ];

  const general: SettingsMenuField[] = [
    {
      id: "folder",
      type: "action",
      label: "Folder for chats outside projects",
      description: "Choose where new chats outside projects store their files.",
      value: folder,
      actionLabel: "Change",
      onActivate: () => setChoosingFolder(true),
    },
    {
      id: "destination",
      type: "selection",
      label: "Default file open destination",
      description: "Where files and folders open by default.",
      value: destination,
      options: [
        { label: "VS Code", value: "vscode", icon: <CodeXml aria-hidden="true" /> },
        { label: "Prompt Studio", value: "studio", icon: <PanelTop aria-hidden="true" /> },
        { label: "File manager", value: "files", icon: <Folder aria-hidden="true" /> },
      ],
      onChange: setDestination,
    },
    {
      id: "language",
      type: "selection",
      label: "App language",
      description: "Choose the language for menus and controls.",
      value: language,
      options: [
        { label: "Auto detect", value: "auto" },
        { label: "English", value: "en" },
        { label: "Français", value: "fr" },
        { label: "日本語", value: "ja" },
      ],
      onChange: setLanguage,
    },
    {
      id: "menu-bar",
      type: "boolean",
      label: "Show in menu bar",
      description: "Keep Prompt Studio in the macOS menu bar when the main window is closed.",
      value: menuBar,
      onChange: setMenuBar,
    },
    {
      id: "close",
      type: "selection",
      label: "Confirm before closing a window",
      description: "Warn when a tab-close shortcut would close the window.",
      value: closePolicy,
      options: [
        { label: "Close shortcut only", value: "shortcut" },
        { label: "Always", value: "always" },
        { label: "Never", value: "never" },
      ],
      onChange: setClosePolicy,
    },
    {
      id: "full-view",
      type: "boolean",
      label: "Full view by default",
      description: "Open content tabs in full view in new chats.",
      value: fullView,
      onChange: setFullView,
    },
    {
      id: "sleep",
      type: "boolean",
      label: "Prevent sleep while running",
      description: "Keep the computer awake while a session is running.",
      value: preventSleep,
      onChange: setPreventSleep,
    },
  ];

  return (
    <>
      <SettingsMenu
        title="General"
        description="Set your app language and other preferences"
        groups={[
          { id: "permissions", title: "Permissions", fields: access },
          { id: "general", title: "General", fields: general },
        ]}
      />
      <BrowserModal
        title="Choose a folder"
        searchLabel="Search folders"
        open={choosingFolder}
        onOpenChange={setChoosingFolder}
        groups={[{ label: "Folders", items: folders }]}
        onSelect={(item) => setFolder(item.id)}
      />
    </>
  );
};

export default {
  title: "Recipes/Settings menu",
  fullscreen: true,
} satisfies CanvasMeta;

export const General = {
  name: "General",
  defaultTheme: "pstdio-dark",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme}>
      <GeneralPreferences />
    </Gallery>
  ),
} satisfies CanvasFrame;
