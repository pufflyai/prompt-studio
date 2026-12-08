import { parseQuestionPrompt } from "../tool-rendering/question-prompt";
import { normalizeToolName } from "../utils/tool-name";
import { type ChatMessagePart, getToolPartStatus, type ToolPart } from "./message-types";

export const isTimelineToolPart = (part: ChatMessagePart | undefined): part is ToolPart =>
  part?.type === "tool" && !(part.tool === "question" && parseQuestionPrompt(part.state?.input));

export const isRunningTool = (part: ChatMessagePart) => {
  if (part.type !== "tool") return false;
  const status = getToolPartStatus(part);
  return status === "pending" || status === "running";
};

const commandTools = new Set(["bash", "shell", "exec_command", "command_execution"]);

export const getToolGroupLabel = (tools: ToolPart[]) => {
  const commands = tools.every((tool) => commandTools.has(normalizeToolName(tool.tool)));
  const running = tools.some(isRunningTool);
  if (running) return commands ? `Running ${tools.length} commands…` : `Running ${tools.length} tools…`;
  return commands ? `Ran ${tools.length} commands` : `Used ${tools.length} tools`;
};
