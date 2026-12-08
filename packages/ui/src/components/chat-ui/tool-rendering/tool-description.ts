import type { ToolPart } from "../components/message-types";
import { isRunningTool } from "../components/tool-invocation-parts";
import { basenameSafe } from "../utils/diff";
import { getInputObject, getObjectValue, getStringValue } from "./shared";

const summarizeCommandAction = (value: unknown, running: boolean) => {
  const action = getObjectValue(value);
  const path = getStringValue(action?.path);
  switch (action?.type) {
    case "read":
      return `${running ? "Reading" : "Read"} ${getStringValue(action.name) ?? (path ? basenameSafe(path) : "a file")}`;
    case "listFiles":
      return `${running ? "Listing" : "Listed"} ${path ? basenameSafe(path) || path : "files"}`;
    case "search": {
      const query = getStringValue(action.query);
      return `${running ? "Searching" : "Searched"} for ${query ? `“${query}”` : "matches"}`;
    }
  }
  return undefined;
};

export const getToolDescription = (tool: ToolPart) => {
  const input = getInputObject(tool);
  const description = getStringValue(input?.description);
  if (description) return description.trim().replace(/\s+/g, " ");
  const actions = input?.commandActions;
  if (!Array.isArray(actions)) return;
  const running = isRunningTool(tool);
  const summaries = [...new Set(actions.map((action) => summarizeCommandAction(action, running)).filter(Boolean))];
  return summaries.slice(0, 2).join(" · ") || undefined;
};
