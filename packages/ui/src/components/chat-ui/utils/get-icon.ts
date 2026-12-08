import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  CircleQuestionMark,
  Clock,
  Code,
  DotIcon,
  File,
  FileDiff,
  FileDown,
  FilePen,
  FileText,
  FileUp,
  GitPullRequest,
  Globe,
  Image,
  ListTodo,
  ListTree,
  MessageSquare,
  Move,
  Search,
  Terminal,
  Trash2,
  Users,
} from "lucide-react";
import { normalizeToolName } from "./tool-name";

const toolIconMap = {
  shell: Terminal,
  ls: ListTree,
  read_file: FileText,
  write_file: FilePen,
  delete_file: Trash2,
  patch: FileDiff,
  upload_files: FileUp,
  download_file: FileDown,
  move_file: Move,
} as const satisfies Record<string, LucideIcon>;

const iconMap = {
  dot: DotIcon,
  danger: AlertTriangle,
  search: Search,
  browser: Globe,
  file: File,
  question: CircleQuestionMark,
  todo: ListTodo,
  terminal: Terminal,
  agents: Users,
  clock: Clock,
  code: Code,
  image: Image,
  message: MessageSquare,
  pull_request: GitPullRequest,
  ...toolIconMap,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof iconMap;
export type ToolIconName = keyof typeof toolIconMap;

const toolPresentations: Record<string, { icon: IconName; label: string }> = {
  "clock.sleep": { icon: "clock", label: "Wait" },
  "codex_apps.github.search_prs": { icon: "pull_request", label: "Find pull requests" },
  "collaboration.close_agent": { icon: "agents", label: "Close agent" },
  "collaboration.completed": { icon: "agents", label: "Agent finished" },
  "collaboration.followup_task": { icon: "message", label: "Send agent follow-up" },
  "collaboration.interacted": { icon: "message", label: "Contact agent" },
  "collaboration.interrupted": { icon: "agents", label: "Agent interrupted" },
  "collaboration.interrupt_agent": { icon: "agents", label: "Interrupt agent" },
  "collaboration.list_agents": { icon: "agents", label: "List agents" },
  "collaboration.resume_agent": { icon: "agents", label: "Resume agent" },
  "collaboration.send_input": { icon: "message", label: "Send agent input" },
  "collaboration.send_message": { icon: "message", label: "Message agent" },
  "collaboration.spawn_agent": { icon: "agents", label: "Start agent" },
  "collaboration.started": { icon: "agents", label: "Agent started" },
  "collaboration.wait": { icon: "agents", label: "Wait for agents" },
  "collaboration.wait_agent": { icon: "agents", label: "Wait for agents" },
  "cua_repl.js": { icon: "browser", label: "Use browser" },
  "functions.exec": { icon: "code", label: "Run code" },
  "functions.wait": { icon: "terminal", label: "Wait for command" },
  request_user_input_async: { icon: "question", label: "Ask a question" },
  send_message_to_user_async: { icon: "message", label: "Send update" },
  update_plan: { icon: "todo", label: "Update plan" },
  view_image: { icon: "image", label: "View image" },
  web_search: { icon: "browser", label: "Search the web" },
};

export const getToolPresentation = (name: string) => {
  const normalized = normalizeToolName(name);
  return Object.hasOwn(toolPresentations, normalized) ? toolPresentations[normalized] : undefined;
};

const DEFAULT_TOOL_ICON: IconName = "dot";

const isToolIconName = (value: string): value is ToolIconName => Object.hasOwn(toolIconMap, value);

export const getIconComponent = (name: IconName): LucideIcon => {
  return iconMap[name];
};

export const toolTypeToIconName = (type?: string): IconName => {
  if (!type) return DEFAULT_TOOL_ICON;
  const presentation = getToolPresentation(type);
  if (presentation) return presentation.icon;

  const normalized = normalizeToolName(type);
  if (isToolIconName(normalized)) return normalized;

  const compact = normalized.replace(/_/g, "");

  switch (normalized) {
    case "read":
      return "file";
    case "bash":
      return "terminal";
    case "edit":
      return "write_file";
    case "apply_patch":
      return "patch";
    case "grep":
      return "search";
    case "glob":
      return "file";
    case "todowrite":
      return "todo";
    case "search":
      return "search";
    case "browser":
      return "browser";
    case "question":
      return "question";
    case "fs":
    case "file":
      return "file";
    default:
      return compact === "todowrite" || compact === "todo" ? "todo" : DEFAULT_TOOL_ICON;
  }
};

export { getFileTypeIcon } from "../../../utils/get-file-type-icon";
