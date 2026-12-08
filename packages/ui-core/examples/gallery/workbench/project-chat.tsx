/** @jsxImportSource @emotion/react */
import {
  ChatComposer,
  type ChatMessage,
  ChatMessageList,
  ComposerToolbar,
  EmptyState,
  SessionChoice,
} from "@pstdio/ui-core/components";
import { WorkbenchBody } from "@pstdio/ui-core/workbench";
import { Folder, Monitor } from "lucide-react";
import { useState } from "react";
import { fixtureFiles } from "../chat-transcript";

export const reviewMessages = (now: number): ChatMessage[] => [
  { kind: "user", createdAt: now - 240_000, text: "Which pieces are part of the dashboard release?" },
  {
    kind: "assistant",
    createdAt: now - 180_000,
    text: "The dashboard includes the project navigator, the files panel, and the session conversation.",
  },
  { kind: "user", createdAt: now - 120_000, text: "Where should I check the new interactions?" },
  {
    kind: "assistant",
    createdAt: now - 90_000,
    text: "Open the Workbench Canvas and try a keyboard pass through the navigation and panel controls.",
  },
  {
    kind: "user",
    createdAt: now - 60_000,
    text: "What still needs to be checked before release?",
    sender: { type: "session", id: "release-checks", name: "Release checks" },
  },
  {
    kind: "assistant",
    createdAt: now,
    text: "Two items remain on the release checklist:\n\n- Verify keyboard navigation.\n- Review the release notes.",
  },
];

const WorkspaceControls = () => {
  const [device, setDevice] = useState("This device");
  const [workspace, setWorkspace] = useState("Project folder");
  return (
    <ComposerToolbar>
      <SessionChoice
        icon={Monitor}
        label="Device"
        value={device}
        options={["This device", "Cloud workspace"]}
        onChange={setDevice}
      />
      <SessionChoice
        icon={Folder}
        label="Workspace"
        value={workspace}
        options={["Project folder", "Release workspace"]}
        onChange={setWorkspace}
      />
    </ComposerToolbar>
  );
};

const ModelControls = () => {
  const [model, setModel] = useState("GPT-6.2-Sol");
  const [mode, setMode] = useState("Standard");
  const [effort, setEffort] = useState("High");
  return (
    <>
      <SessionChoice label="Model" value={model} options={["GPT-6.2-Sol", "GPT-6.2-Astra"]} onChange={setModel} />
      <SessionChoice label="Mode" value={mode} options={["Standard", "Plan"]} onChange={setMode} />
      <SessionChoice label="Reasoning effort" value={effort} options={["Medium", "High"]} onChange={setEffort} />
    </>
  );
};

interface ProjectChatProps {
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (draft: string) => void;
  onSend: (text: string, attachments: string[]) => void;
  onOpenSession: (id: string) => void;
}

export const ProjectChat = (props: ProjectChatProps) => {
  const { messages, draft, onDraftChange, onSend, onOpenSession } = props;

  return (
    <WorkbenchBody
      label="Session conversation"
      footer={
        <ChatComposer
          draft={draft}
          availableFiles={fixtureFiles}
          onDraftChange={onDraftChange}
          workspaceControls={<WorkspaceControls />}
          sessionControls={<ModelControls />}
          allowLocalFiles
          onSend={(text, attachments, uploads) => onSend(text, [...attachments, ...uploads.map((file) => file.name)])}
        />
      }
    >
      {messages.length > 0 ? (
        <ChatMessageList
          css={{ "--pstdio-chat-prompt-background": "var(--ui-muted)" }}
          messages={messages}
          outline="compact"
          onOpenSession={onOpenSession}
        />
      ) : (
        <EmptyState>
          <strong>No messages yet</strong>
          <span>Send a message to start this session.</span>
        </EmptyState>
      )}
    </WorkbenchBody>
  );
};
