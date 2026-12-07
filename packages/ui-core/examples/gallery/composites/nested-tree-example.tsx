import { type NestedTreeItem, NestedTreeNavigation } from "@pstdio/ui-core/components";
import { Bell, Building2, Link2, Palette, Settings, Users } from "lucide-react";
import { useState } from "react";

const settings: readonly NestedTreeItem[] = [
  {
    value: "project",
    label: "Project settings",
    icon: <Settings aria-hidden="true" />,
    children: [
      { value: "appearance", label: "Appearance", icon: <Palette aria-hidden="true" /> },
      { value: "notifications", label: "Notifications", icon: <Bell aria-hidden="true" /> },
      {
        value: "integrations",
        label: "Integrations",
        icon: <Link2 aria-hidden="true" />,
        children: [
          { value: "github", label: "GitHub" },
          { value: "slack", label: "Slack", disabled: true },
        ],
      },
    ],
  },
  {
    value: "workspace",
    label: "Workspace settings",
    icon: <Building2 aria-hidden="true" />,
    children: [{ value: "members", label: "Members", icon: <Users aria-hidden="true" /> }],
  },
];

export const NestedTreeExample = () => {
  const [value, setValue] = useState<string | null>(null);

  return <NestedTreeNavigation label="Settings" items={settings} value={value} onSelect={setValue} />;
};
