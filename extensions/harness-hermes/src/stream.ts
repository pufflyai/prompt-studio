import type { SessionMessage, SessionMessagePart, ToolPart } from "@pstdio/sdk/extensions";
import { normalizeToolResult } from "@pstdio/sdk/extensions";

/**
 * One `hermes chat --format stream-json` record, as emitted by Hermes 0.23.4:
 * `system` (init; session_id is empty), `text` (streamed chunks), `tool_use` / `tool_result`
 * (paired by tool_call_id) and `result` (session_id, exit_code, text, tokens, error).
 */
export type HermesEvent =
  | { type: "system"; sessionId?: string; model?: string }
  | { type: "text"; text: string; delta: boolean }
  | { type: "reasoning"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; output: string; isError: boolean }
  | {
      type: "result";
      sessionId?: string;
      exitCode?: number;
      error?: string;
      tokens?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
    };

const str = (value: unknown) => (typeof value === "string" ? value : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const text = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value))
    return value
      .map((part) => (typeof part === "string" ? part : (str((part as { text?: unknown })?.text) ?? "")))
      .join("");
  if (value === undefined || value === null) return "";
  return JSON.stringify(value);
};

/** Parse one stream-json record. Unknown records return undefined and are ignored. */
export function parseHermesRecord(record: Record<string, unknown>): HermesEvent | undefined {
  const type = str(record.type);
  const sessionId = str(record.session_id) || str(record.sessionId) || undefined;
  switch (type) {
    case "system":
      return { type: "system", sessionId, model: str(record.model) };
    case "text":
      // Hermes streams a reply as several `text` records; each one continues the previous.
      return { type: "text", text: str(record.delta) ?? text(record.text ?? record.content), delta: true };
    case "reasoning":
    case "thinking":
      return { type: "reasoning", text: text(record.text ?? record.content) };
    case "tool_use":
      return {
        type: "tool_use",
        id: str(record.tool_call_id) ?? str(record.id) ?? str(record.tool_use_id) ?? crypto.randomUUID(),
        name: str(record.name) ?? str(record.tool) ?? "tool",
        input: record.input ?? record.arguments ?? record.args ?? {},
      };
    case "tool_result":
      return {
        type: "tool_result",
        id: str(record.tool_call_id) ?? str(record.tool_use_id) ?? str(record.id) ?? "",
        output: text(record.content ?? record.output ?? record.result),
        isError: record.is_error === true || record.isError === true,
      };
    case "result": {
      const tokens = (record.tokens ?? record.usage) as Record<string, unknown> | undefined;
      return {
        type: "result",
        sessionId,
        exitCode: num(record.exit_code) ?? num(record.exitCode),
        error: str(record.error),
        ...(tokens
          ? {
              tokens: {
                input: num(tokens.input) ?? num(tokens.input_tokens),
                output: num(tokens.output) ?? num(tokens.output_tokens),
                cacheRead: num(tokens.cache_read) ?? num(tokens.cache_read_tokens),
                cacheWrite: num(tokens.cache_write) ?? num(tokens.cache_write_tokens),
              },
            }
          : {}),
      };
    }
    default:
      return undefined;
  }
}

/** Accumulates one Hermes turn into a user message and an assistant message. */
export class HermesTranscript {
  sessionId?: string;
  exitCode?: number;
  error?: string;
  private readonly parts: SessionMessagePart[] = [];
  private readonly tools = new Map<string, ToolPart>();
  private model?: string;

  constructor(
    private readonly offset: number,
    private readonly user: SessionMessagePart[],
    private readonly createdAt = Date.now(),
  ) {}

  accept(event: HermesEvent) {
    if (event.type === "system") {
      this.sessionId = event.sessionId ?? this.sessionId;
      this.model = event.model ?? this.model;
    } else if (event.type === "text") this.addText(event.text, event.delta);
    else if (event.type === "reasoning") {
      const last = this.parts.at(-1);
      if (last?.type === "reasoning") last.text += event.text;
      else this.parts.push({ type: "reasoning", text: event.text });
    } else if (event.type === "tool_use") {
      const part: ToolPart = {
        type: "tool",
        tool: event.name,
        callId: event.id,
        status: "running",
        state: { input: event.input },
      };
      this.tools.set(event.id, part);
      this.parts.push(part);
    } else if (event.type === "tool_result") this.completeTool(event);
    else this.finish(event);
  }

  private addText(value: string, delta: boolean) {
    const last = this.parts.at(-1);
    if (delta && last?.type === "text") last.text += value;
    else this.parts.push({ type: "text", text: value });
  }

  private completeTool(event: Extract<HermesEvent, { type: "tool_result" }>) {
    const tool = this.tools.get(event.id);
    if (!tool) return;
    const bounded = normalizeToolResult({
      type: "tool",
      tool: tool.tool,
      state: { output: event.output, ...(event.isError ? { errorText: event.output } : {}) },
    });
    tool.status = event.isError ? "failed" : "completed";
    tool.state = { ...tool.state, ...bounded.state };
  }

  private finish(event: Extract<HermesEvent, { type: "result" }>) {
    this.sessionId = event.sessionId ?? this.sessionId;
    this.exitCode = event.exitCode;
    this.error = event.error;
    if (event.error) this.parts.push({ type: "error", errorType: "other", message: event.error });
    if (event.tokens)
      this.parts.push({
        type: "token_usage",
        inputTokens: event.tokens.input ?? 0,
        outputTokens: event.tokens.output ?? 0,
        cacheReadTokens: event.tokens.cacheRead,
        cacheWriteTokens: event.tokens.cacheWrite,
      });
    // A tool that never reported back did not finish.
    for (const tool of this.tools.values()) if (tool.status === "running") tool.status = "failed";
  }

  messages(): SessionMessage[] {
    const user: SessionMessage = {
      id: `hermes-${this.offset}`,
      role: "user",
      createdAt: this.createdAt,
      parts: this.user,
    };
    if (!this.parts.length) return [user];
    return [
      user,
      {
        id: `hermes-${this.offset + 1}`,
        role: "assistant",
        createdAt: this.createdAt,
        ...(this.model ? { modelId: this.model } : {}),
        parts: this.parts.map((part) => ({ ...part })),
      },
    ];
  }
}
