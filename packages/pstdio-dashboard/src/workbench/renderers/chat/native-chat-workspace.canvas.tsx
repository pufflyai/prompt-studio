import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { NativeChatWorkspace } from "./native-chat-workspace";

export default { title: "UI V1/Renderers/Native chat workspace" };

export const WorkspaceAvailability = () => {
  const [enabled, setEnabled] = useState(false);
  const conversation: ChatRendererSnapshot = {
    workspace: {
      controlId: "workspace",
      deviceControlId: "device",
      ...(enabled ? { additions: 12, deletions: 3, openResourceId: "workspace" } : {}),
    },
    controls: [
      {
        id: "device",
        type: "selection",
        name: "Device",
        defaultValue: "laptop",
        readOnly: true,
        options: [{ id: "laptop", name: "Research laptop" }],
      },
      ...(enabled
        ? [
            {
              id: "workspace",
              type: "selection" as const,
              name: "Workspace",
              defaultValue: "workspace",
              readOnly: true,
              options: [{ id: "workspace", name: "feature/session-header" }],
            },
          ]
        : []),
    ],
  };
  return (
    <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)" }}>
      <SdkButton onClick={() => setEnabled(!enabled)}>{enabled ? "Remove Workspaces" : "Install Workspaces"}</SdkButton>
      <NativeChatWorkspace
        conversation={conversation}
        draft={{ text: "", attachments: [], values: {} }}
        run={async () => ({})}
        changeValues={() => {}}
      />
    </div>
  );
};
