import { createToolOutputBuffer } from "@pstdio/sdk/extensions";
import type { RpcMessage } from "./app-server-rpc";
import { type AsyncUserInputQuestion, asyncQuestionItem } from "./async-question-items";
import type { CommandAction } from "./protocol/v2/CommandAction";
import type { CodexThreadItem, CodexUsage } from "./types";

interface NativeItem {
  id: string;
  type: string;
  text?: string;
  summary?: string[];
  command?: string;
  commandActions?: CommandAction[];
  aggregatedOutput?: string | null;
  exitCode?: number | null;
  status?: string;
  changes?: Array<{ path: string; kind: { type: string } }>;
  server?: string;
  tool?: string;
  query?: string;
  prompt?: string | null;
  model?: string | null;
  reasoningEffort?: string | null;
  receiverThreadIds?: string[];
  agentsStates?: Record<string, unknown>;
  result?: unknown;
  arguments?: unknown;
  namespace?: string | null;
  contentItems?: unknown;
  success?: boolean | null;
  name?: string;
  output?: unknown;
  durationMs?: number | null;
  kind?: string;
  agentPath?: string;
  delivery?: string | null;
  questions?: AsyncUserInputQuestion[] | null;
  clientId?: string | null;
  content?: Array<string | { type: string; text?: string }>;
  path?: string;
}

const nativeItemInput = (native: NativeItem) => {
  if (native.type !== "commandExecution" || !native.commandActions?.length) return native.arguments;
  return {
    command: native.command,
    commandActions: native.commandActions.map(({ command: _command, ...action }) => action),
  };
};

const toStandardThreadItem = (native: NativeItem) => {
  if (native.type === "agentMessage" && native.delivery === "async" && native.questions?.length) {
    return asyncQuestionItem(native.id, native.questions);
  }
  const types: Record<string, string> = {
    agentMessage: "agent_message",
    userMessage: "user_message",
    reasoning: "reasoning",
    commandExecution: "command_execution",
    fileChange: "file_change",
    mcpToolCall: "mcp_tool_call",
    webSearch: "web_search",
    plan: "agent_message",
    dynamicToolCall: "mcp_tool_call",
    functionCallOutput: "mcp_tool_call",
    imageView: "image_view",
  };
  if (!types[native.type]) return undefined;
  let output: unknown = native.aggregatedOutput ?? undefined;
  let serialized = false;
  if (native.type === "mcpToolCall" && native.result !== undefined) {
    output = native.result;
    serialized = true;
  }
  if (native.type === "dynamicToolCall") {
    output = native.contentItems;
    serialized = true;
  }
  if (native.type === "functionCallOutput") {
    output = native.output;
    serialized = typeof output !== "string";
  }
  let retained: ReturnType<ReturnType<typeof createToolOutputBuffer>["result"]> | undefined;
  if (output !== undefined) {
    const buffer = createToolOutputBuffer();
    if (serialized) buffer.appendJson(output);
    else buffer.append(String(output));
    retained = buffer.result();
  }
  return {
    id: native.id,
    type: types[native.type],
    text:
      native.type === "reasoning"
        ? native.summary?.join("\n")
        : (native.text ??
          native.content?.map((part) => (typeof part === "string" ? part : (part.text ?? ""))).join("")),
    command: native.command,
    aggregated_output: retained?.output,
    resultSummary: retained?.resultSummary,
    exit_code: native.exitCode,
    status:
      native.success === false
        ? "failed"
        : (native.status ?? (native.type === "functionCallOutput" ? "completed" : undefined)),
    changes: native.changes?.map((change) => ({ path: change.path, kind: change.kind.type })),
    server: native.server ?? native.namespace ?? undefined,
    tool: native.tool ?? native.name,
    input: nativeItemInput(native),
    query: native.query,
    path: native.path,
  };
};

export const toThreadItem = (native: NativeItem, completed = true) => {
  const base = { id: native.id, type: "mcp_tool_call" };
  if (native.type === "sleep") {
    return {
      ...base,
      server: "clock",
      tool: "sleep",
      input: { durationMs: native.durationMs },
      status: completed ? "completed" : "in_progress",
    };
  }
  if (native.type === "collabAgentToolCall") {
    const input = {
      prompt: native.prompt ?? undefined,
      model: native.model ?? undefined,
      reasoningEffort: native.reasoningEffort ?? undefined,
      receiverThreadIds: native.receiverThreadIds?.length ? native.receiverThreadIds : undefined,
    };
    return toStandardThreadItem({
      ...native,
      type: "mcpToolCall",
      server: "collaboration",
      arguments: Object.values(input).some((value) => value !== undefined) ? input : undefined,
      result: native.agentsStates && Object.keys(native.agentsStates).length ? native.agentsStates : undefined,
    });
  }
  if (native.type === "subAgentActivity") {
    return {
      ...base,
      server: "collaboration",
      tool: native.kind,
      input: { agentPath: native.agentPath },
      status: "completed",
    };
  }
  if (native.type === "webSearch" || native.type === "imageView") {
    return toStandardThreadItem({ ...native, status: completed ? "completed" : "in_progress" });
  }
  return toStandardThreadItem(native);
};

const planItem = (params: Record<string, unknown>) => {
  const plan = params.plan as Array<{ step: string; status: string }>;
  return {
    id: `plan-${params.turnId}`,
    type: "todo_list",
    status: "completed",
    items: plan.map((step) => ({ text: step.step, completed: step.status === "completed" })),
  };
};

const commandPreviewIntervalMs = 100;

export const createAppServerItems = (
  publish: (item: CodexThreadItem) => void,
  {
    initialUserMessageId,
    onOutputError,
  }: { initialUserMessageId?: string; onOutputError?: (error: unknown) => void } = {},
) => {
  const items = new Map<string, CodexThreadItem>();
  const outputs = new Map<string, ReturnType<typeof createToolOutputBuffer>>();
  const pendingOutput = new Set<string>();
  let outputTimer: ReturnType<typeof setTimeout> | undefined;
  let usage: CodexUsage | undefined;
  const clearOutputTimer = () => {
    clearTimeout(outputTimer);
    outputTimer = undefined;
  };
  const flushCommandOutput = () => {
    clearOutputTimer();
    for (const id of pendingOutput) {
      pendingOutput.delete(id);
      const item = items.get(id)!;
      const result = outputs.get(id)!.result();
      const updated = { ...item, aggregated_output: result.output, resultSummary: result.resultSummary };
      items.set(id, updated);
      publish(updated);
    }
  };
  const discardCommandOutput = () => {
    clearOutputTimer();
    pendingOutput.clear();
    outputs.clear();
  };
  const retainCommandOutput = (native: NativeItem, item: CodexThreadItem, completed: boolean) => {
    if (native.type !== "commandExecution") return;
    pendingOutput.delete(item.id);
    if (!completed) {
      const buffer = createToolOutputBuffer();
      buffer.append(native.aggregatedOutput ?? "");
      outputs.set(item.id, buffer);
      return;
    }
    const buffer = outputs.get(item.id);
    if (native.aggregatedOutput == null && buffer) {
      const result = buffer.result();
      item.aggregated_output = result.output;
      item.resultSummary = result.resultSummary;
    }
    outputs.delete(item.id);
  };
  const publishNativeItem = (native: NativeItem, completed: boolean) => {
    // The initial prompt already carries host attachments; only later native user messages are added.
    if (native.type === "userMessage" && initialUserMessageId && native.clientId === initialUserMessageId) return;
    const item = toThreadItem(native, completed);
    if (!item) return;
    retainCommandOutput(native, item, completed);
    items.set(item.id, item);
    publish(item);
  };
  const publishDelta = (item: CodexThreadItem, field: "text" | "aggregated_output", delta: string) => {
    if (field === "text") {
      const updated = { ...item, text: (item.text ?? "") + delta };
      items.set(item.id, updated);
      publish(updated);
      return;
    }
    const buffer = outputs.get(item.id);
    if (!buffer) return;
    buffer.append(delta);
    pendingOutput.add(item.id);
    // Building a whole preview for every chunk can monopolize the runtime event loop.
    outputTimer ??= setTimeout(() => {
      try {
        flushCommandOutput();
      } catch (error) {
        if (!onOutputError) throw error;
        onOutputError(error);
      }
    }, commandPreviewIntervalMs);
  };
  const receive = (message: RpcMessage) => {
    const params = message.params ?? {};
    if (message.method === "turn/plan/updated") {
      publish(planItem(params));
    }
    if (message.method === "thread/tokenUsage/updated") {
      const last = (
        params.tokenUsage as { last?: { inputTokens: number; cachedInputTokens: number; outputTokens: number } }
      )?.last;
      if (last)
        usage = {
          input_tokens: last.inputTokens,
          cached_input_tokens: last.cachedInputTokens,
          output_tokens: last.outputTokens,
        };
    }
    if (message.method === "item/started" || message.method === "item/completed") {
      publishNativeItem(params.item as NativeItem, message.method === "item/completed");
    }
    const deltaFields: Record<string, "text" | "aggregated_output"> = {
      "item/agentMessage/delta": "text",
      "item/reasoning/summaryTextDelta": "text",
      "item/commandExecution/outputDelta": "aggregated_output",
    };
    const field = deltaFields[message.method ?? ""];
    const item = items.get(String(params.itemId));
    if (field && item && typeof params.delta === "string") {
      publishDelta(item, field, params.delta);
    }
  };
  return { receive, flushCommandOutput, discardCommandOutput, getUsage: () => usage };
};
