import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { Readable, Writable } from "node:stream";
import {
  ClientSideConnection,
  ndJsonStream,
  PROTOCOL_VERSION,
  type RequestPermissionRequest,
  type SessionNotification,
} from "@agentclientprotocol/sdk";
import type { HarnessApprovalChannel } from "@pstdio/sdk/extensions";
import spawn from "cross-spawn";

const permission = async (request: RequestPermissionRequest, approvals?: HarnessApprovalChannel) => {
  const once = request.options.find((option) => option.kind === "allow_once");
  if (approvals && once) {
    const tool = request.toolCall;
    const answer = await approvals.requestApproval({
      id: crypto.randomUUID(),
      toolName: `${tool.title ?? tool.kind ?? "Mistral tool"} — ${once.name}`,
      toolInput: {
        input: tool.rawInput,
        content: tool.content,
        locations: tool.locations,
        reason: tool._meta?.approval_reason,
      },
      toolUseId: tool.toolCallId,
    });
    if (answer.decision === "approve") return { outcome: { outcome: "selected" as const, optionId: once.optionId } };
  }
  return { outcome: { outcome: "cancelled" as const } };
};

const terminate = (child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals) => {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    const task = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    task.on("error", () => child.kill(signal));
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

export const connect = (
  command: string[],
  cwd: string,
  env: Record<string, string>,
  onUpdate: (event: SessionNotification) => void,
  signal?: AbortSignal,
  approvals?: HarnessApprovalChannel,
) => {
  signal?.throwIfAborted();
  const child = spawn(command[0], command.slice(1), {
    cwd,
    env: { ...process.env, ...env },
    windowsHide: true,
    stdio: "pipe",
    detached: process.platform !== "win32",
  }) as ChildProcessWithoutNullStreams;
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const closed = new Promise<void>((resolve) => {
    child.once("error", () => resolve());
    child.once("close", () => resolve());
  });
  let stopped = false;
  const stop = async () => {
    if (!stopped) {
      stopped = true;
      child.stdin.end();
      terminate(child, "SIGTERM");
      const timer = setTimeout(() => terminate(child, "SIGKILL"), 2000);
      await closed;
      clearTimeout(timer);
    }
    await closed;
  };
  signal?.addEventListener("abort", stop, { once: true });
  void closed.then(() => signal?.removeEventListener("abort", stop));
  const stream = ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
  );
  const client = new ClientSideConnection(
    () => ({
      sessionUpdate: onUpdate,
      requestPermission: (request) => permission(request, approvals),
    }),
    stream,
  );
  const initialize = async () => {
    const result = await client.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} });
    if (!result.agentCapabilities?.loadSession)
      throw new Error("Update Mistral Vibe to a release with ACP session loading.");
  };
  return { client, stop, initialize, closed, pid: child.pid, isStopped: () => stopped };
};
