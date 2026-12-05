/** @jsxImportSource @emotion/react */
import { BrowserModal, type BrowserModalProps } from "@pstdio/ui-core/components";
import { FileText, Folder, History, ListChecks, Plus, Presentation } from "lucide-react";
import { useState } from "react";
import { row, stack } from "./layout";

const resources: BrowserModalProps["groups"] = [
  {
    label: "Recent resources",
    items: [
      { id: "handoff", label: "UI Core handoff", icon: <FileText />, detail: "Document" },
      { id: "releases", label: "Releases", icon: <Folder />, detail: "Folder" },
      { id: "design", label: "Component review", icon: <Presentation />, detail: "Canvas" },
    ],
  },
  {
    label: "Project files",
    items: [
      { id: "checks", label: "Validation checklist", icon: <FileText />, detail: "Document" },
      { id: "notes", label: "Release notes", icon: <FileText />, detail: "Document" },
    ],
  },
];

const commands: BrowserModalProps["groups"] = [
  {
    label: "Workspace",
    items: [
      { id: "create", label: "Create prompt", icon: <Plus />, shortcut: "mod+shift+p" },
      { id: "history", label: "Open run history", icon: <History />, keywords: ["activity", "runs"] },
      { id: "validate", label: "Review validation", icon: <ListChecks /> },
    ],
  },
];

export const BrowserModalExamples = () => {
  const [view, setView] = useState<"resources" | "commands">();
  const [status, setStatus] = useState("");

  return (
    <div css={stack}>
      <div css={row}>
        <BrowserModal
          title="Browse resources"
          open={view === "resources"}
          onOpenChange={(open) => setView(open ? "resources" : undefined)}
          trigger={{ label: "Browse resources" }}
          searchLabel="Search resources"
          placeholder="Search resources…"
          groups={resources}
          onSelect={({ label }) => setStatus(`Opened ${label}`)}
        />
        <BrowserModal
          title="Command palette"
          open={view === "commands"}
          onOpenChange={(open) => setView(open ? "commands" : undefined)}
          trigger={{ label: "Open command palette", shortcut: "mod+j" }}
          searchLabel="Search commands"
          placeholder="Search commands…"
          emptyMessage="No commands match."
          groups={commands}
          onSelect={({ label }) => setStatus(`Ran ${label}`)}
        />
      </div>
      <p role="status">{status}</p>
    </div>
  );
};
