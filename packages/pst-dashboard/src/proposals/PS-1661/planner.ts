import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { FileText, Keyboard, PanelsTopLeft, Sparkles, Terminal } from "lucide-react";
import type { ContributionRecordRow } from "@/modules/extensions/components/extension-contributions";

export const planner: ProjectExtensionInstance = {
  projectId: "example",
  id: "planner-instance",
  installedExtensionId: "installed-planner",
  extensionId: "pstdio.planner",
  installName: "planner",
  name: "planner",
  displayName: "Project Planner",
  description: "Plan work on a board, assign tickets to agents, and review changes in one place.",
  icon: "Kanban",
  author: { kind: "publisher", publisher: "pstdio" },
  version: "0.52.1",
  sourcePath: "~/.pstdio/extensions/pstdio.planner",
  scope: "global",
  status: "loaded",
  enabled: true,
  config: {},
  canUpgrade: false,
  updateAvailable: false,
};

const records = (kind: string, rows: string[][]): ContributionRecordRow[] =>
  rows.map(([name, title, meta, keys]) => ({
    title,
    id: `pstdio.planner.${kind}.${name}`,
    meta,
    keys,
    cli: kind === "command" ? `pst pstdio.planner ${name}` : undefined,
  }));

export const shortcuts = records("keybinding", [
  ["create-ticket", "Create ticket", "Project", "Create+T"],
  ["go-tickets", "Open tickets", "Project", "Go+K"],
  ["current-status", "Change status", "Selected ticket", "Current+S"],
  ["current-refine", "Refine ticket", "Selected ticket", "Current+R"],
  ["current-implement", "Start work", "Selected ticket", "Current+I"],
  ["current-children", "Create sub-tickets", "Selected ticket", "Current+B"],
]);

export const groups = [
  {
    label: "Views",
    icon: PanelsTopLeft,
    summary: "Board, list and timeline",
    rows: records("view", [
      ["board", "Board", "Track tickets by status"],
      ["list", "List", "Compare priorities and assignees"],
      ["timeline", "Timeline", "Plan around milestones"],
    ]),
  },
  {
    label: "Commands",
    icon: Terminal,
    summary: "Create, update and organize tickets",
    rows: records("command", [
      ["create-ticket", "Create ticket", "Add a ticket to the project"],
      ["list-tickets", "List tickets", "Find tickets by status or tag"],
      ["get-ticket", "Get ticket", "Read a ticket and its attachments"],
      ["update-ticket", "Update ticket", "Change the title, tags or status"],
      ["link", "Link workspace", "Connect a workspace to a ticket"],
      ["start-work", "Start work", "Ask an agent to implement a ticket"],
      ["request-review", "Request review", "Ask for a decision on a ticket"],
      ["archive-ticket", "Archive ticket", "Move a ticket off the board"],
    ]),
  },
  { label: "Keyboard shortcuts", icon: Keyboard, summary: "Open tickets and change status", rows: shortcuts },
  {
    label: "Agent skills",
    icon: Sparkles,
    summary: "Refine, split and implement tickets",
    rows: records("skill", [
      ["create-ticket", "Create a ticket", "Turn a request into a ticket"],
      ["refine-ticket", "Refine a ticket", "Research requirements and acceptance criteria"],
      ["create-sub-tickets", "Create sub-tickets", "Split larger work into smaller tasks"],
      ["implement-ticket", "Implement a ticket", "Make and verify changes in a workspace"],
    ]),
  },
  {
    label: "Templates",
    icon: FileText,
    summary: "Ticket, bug report and proposal",
    rows: records("template", [
      ["ticket", "Ticket", "Describe the expected outcome"],
      ["bug-fix", "Bug report", "Capture steps to reproduce a problem"],
      ["proposal", "Proposal", "Compare options and tradeoffs"],
    ]),
  },
];

export const access = "Access & source";
