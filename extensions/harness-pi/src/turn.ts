import type {
  HarnessExit,
  HarnessSession,
  HarnessStartInput,
  HarnessSteeringInput,
  HarnessSteeringResult,
  SessionMessagePart,
} from "@pstdio/sdk/extensions";
import { publishConversationChanges } from "@pstdio/sdk/extensions";
import { normalizePiMessages, type PiMessage, retainPiToolResult } from "./messages";
import { type PiProcessOptions, piRecords, startPiProcess } from "./process";
import { piPromptInput, promptParts } from "./prompt-input";

type PiRecord = Record<string, unknown>;
interface PiState {
  isStreaming?: boolean;
  isCompacting?: boolean;
  sessionId?: string;
}
interface Delivery {
  deliveryId: string;
  message: string;
  parts: SessionMessagePart[];
  settle: (result: HarnessSteeringResult) => void;
}

// Pi asks extension dialogs over RPC. Without a person to answer, decline them as a non-interactive run does.
const dialogs = new Set(["select", "confirm", "input", "editor"]);

const userText = (message: PiMessage) =>
  typeof message.content === "string"
    ? message.content
    : (message.content ?? []).flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("");

// Queue before sending: Pi can deliver the input before its response is read.
const deliverSteering = async (
  steering: HarnessSteeringInput,
  message: Awaited<ReturnType<typeof piPromptInput>>,
  pending: Delivery[],
  send: (command: PiRecord) => Promise<PiRecord>,
) => {
  const delivered = Promise.withResolvers<HarnessSteeringResult>();
  const delivery: Delivery = {
    deliveryId: steering.deliveryId,
    message: message.message,
    parts: promptParts(steering.prompt, steering.attachments),
    settle: delivered.resolve,
  };
  pending.push(delivery);
  const cancel = () =>
    delivered.resolve({ status: "uncertain", reason: "Delivery was cancelled before Pi confirmed it." });
  steering.signal?.addEventListener("abort", cancel, { once: true });
  try {
    const response = await send({ type: "steer", ...message });
    // Without a response, Pi may still have queued the input; the exit settles it.
    if (!response.success && !response.exited) {
      const index = pending.indexOf(delivery);
      if (index !== -1) {
        pending.splice(index, 1);
        delivered.resolve({ status: "rejected", reason: String(response.error ?? "Pi refused the input.") });
      }
    }
    return await delivered.promise;
  } finally {
    steering.signal?.removeEventListener("abort", cancel);
  }
};

export const startPiTurn = (input: HarnessStartInput & { agentSessionId?: string }, options: PiProcessOptions = {}) => {
  const args = ["--mode", "rpc"];
  if (input.agentSessionId) args.push("--session", input.agentSessionId);
  if (input.model) args.push("--model", input.model);
  if (typeof input.params?.thinking === "string") args.push("--thinking", input.params.thinking);
  const process = startPiProcess(args, { ...options, cwd: input.cwd, signal: input.signal });
  const prefix = [...input.events.getMessages()];
  const native: PiMessage[] = [];
  // Host identity and parts of user input by native index. The turn prompt keeps its positional id.
  const users = new Map<number, { id?: string; parts: SessionMessagePart[] }>();
  // Steered input Pi accepted but has not added to the conversation yet, in Pi's delivery order.
  const pending: Delivery[] = [];
  const responses = new Map<string, (record: PiRecord) => void>();
  let requests = 0;
  let current = -1;
  let stopped = false;
  let ended = false;
  let promptFailed = false;
  let running = false;
  let retrying = false;
  // Counts events that start more work, so an idle reading taken before them is ignored.
  let activity = 0;
  let sessionId: string | undefined;
  const { promise: ready, resolve: resolveReady, reject: rejectReady } = Promise.withResolvers<string>();

  const send = (command: PiRecord) => {
    const id = `pstdio-${++requests}`;
    const response = new Promise<PiRecord>((resolve) => responses.set(id, resolve));
    process.child.stdin.write(`${JSON.stringify({ ...command, id })}\n`);
    return response;
  };

  const publish = () => {
    const positions = new Map<string, number>();
    const messages = normalizePiMessages(native, prefix.length, (id, nativeIndex) => {
      if (!positions.has(id)) positions.set(id, nativeIndex);
    });
    for (const message of messages) {
      const user = users.get(positions.get(message.id) ?? -1);
      if (!user) continue;
      message.parts = user.parts;
      if (user.id) message.id = user.id;
    }
    publishConversationChanges(input.events, [...prefix, ...messages]);
  };

  // Pi can start more work after agent_end: a retry, compaction, or input queued at the last moment.
  const finishWhenIdle = async () => {
    if (ended || running || retrying) return;
    const seen = activity;
    const response = await send({ type: "get_state" }).catch(() => undefined);
    if (ended || running || retrying || activity !== seen) return;
    const state = response?.success ? (response.data as PiState) : undefined;
    // Input queued after Pi's last check stays queued while idle. It is settled as not taken when Pi exits.
    if (state?.isStreaming || state?.isCompacting) {
      setTimeout(() => void finishWhenIdle(), 50);
      return;
    }
    finish();
  };

  const finish = () => {
    if (ended) return;
    ended = true;
    process.child.stdin.end();
  };

  const acceptUser = (index: number, message: PiMessage) => {
    if (users.size === 0) {
      users.set(index, { parts: promptParts(input.prompt, input.attachments) });
      return;
    }
    // Pi delivers steering in order. Prefer the exact text in case another source added a user message.
    const text = userText(message);
    const position = Math.max(
      pending.findIndex((delivery) => delivery.message === text),
      0,
    );
    const [delivery] = pending.splice(position, 1);
    if (delivery) users.set(index, { id: delivery.deliveryId, parts: delivery.parts });
    return delivery;
  };

  const acceptMessage = (record: PiRecord) => {
    if (record.type === "message_start") {
      current = native.length;
      const message = retainPiToolResult(record.message as PiMessage);
      native.push(message);
      const delivered = message.role === "user" ? acceptUser(current, message) : undefined;
      publish();
      delivered?.settle({ status: "accepted" });
    } else if (record.message) {
      native[current] = retainPiToolResult(record.message as PiMessage);
      publish();
    }
  };

  // Work state decides when the turn ends; see finishWhenIdle.
  const lifecycle: Record<string, () => void> = {
    agent_start: () => {
      activity++;
      running = true;
      retrying = false;
    },
    agent_end: () => {
      running = false;
      void finishWhenIdle();
    },
    auto_retry_start: () => {
      activity++;
      retrying = true;
    },
    compaction_start: () => {
      activity++;
    },
    auto_retry_end: () => {
      retrying = false;
      void finishWhenIdle();
    },
    compaction_end: () => void finishWhenIdle(),
  };

  const accept = (record: PiRecord) => {
    const type = String(record.type);
    if (type === "response" && typeof record.id === "string") {
      responses.get(record.id)?.(record);
      responses.delete(record.id);
    } else if (type === "message_start" || type === "message_update" || type === "message_end") {
      acceptMessage(record);
    } else if (type === "extension_ui_request" && dialogs.has(String(record.method))) {
      process.child.stdin.write(
        `${JSON.stringify({ type: "extension_ui_response", id: record.id, cancelled: true })}\n`,
      );
    } else lifecycle[type]?.();
  };

  const begin = async () => {
    const state = await send({ type: "get_state" });
    const id = state.success ? (state.data as PiState).sessionId : undefined;
    if (!id) throw new Error(`Pi did not report its session. ${String(state.error ?? "")}`);
    if (input.agentSessionId && input.agentSessionId !== id)
      throw new Error("Pi opened a different session. Provide the full Pi session ID.");
    sessionId = id;
    resolveReady(id);
    const prompt = await send({ type: "prompt", ...(await piPromptInput(input.prompt, input.attachments)) });
    if (!prompt.success) {
      promptFailed = true;
      finish();
    }
  };

  const closeResponses = () => {
    for (const resolve of responses.values()) resolve({ type: "response", success: false, exited: true });
    responses.clear();
  };

  const completion = (exit: { code: number | null }): HarnessExit => {
    if (stopped || input.signal?.aborted) return { status: "cancelled" };
    const failed = native.filter((message) => message.role === "assistant").at(-1)?.stopReason === "error";
    return { status: exit.code === 0 && !failed && !promptFailed ? "completed" : "failed" };
  };

  // Pi printed every delivered message before a clean exit. Any other exit leaves delivery unknown.
  const settlePending = async () => {
    const exit = await process.exited.catch(() => undefined);
    const clean = exit?.code === 0 && !stopped;
    for (const delivery of pending.splice(0))
      delivery.settle(
        clean
          ? { status: "rejected", reason: "The Pi turn ended before taking the input." }
          : { status: "uncertain", reason: "Pi stopped before confirming the input." },
      );
  };

  const done = (async () => {
    const started = begin().catch((error: unknown) => {
      promptFailed = true;
      rejectReady(error);
      finish();
    });
    try {
      for await (const record of piRecords(process.child.stdout)) accept(record);
      // Pi closed its output. An open input pipe can keep the process from reporting its exit.
      finish();
      process.child.stdin.destroy();
      const exit = await process.exited;
      closeResponses();
      await started;
      if (!sessionId) throw new Error(`Pi exited before starting a session. ${process.diagnostics()}`);
      return completion(exit);
    } catch (error) {
      rejectReady(error);
      await process.stop();
      closeResponses();
      if (!sessionId) throw error;
      return { status: stopped || input.signal?.aborted ? "cancelled" : "failed" } satisfies HarnessExit;
    } finally {
      ended = true;
      closeResponses();
      await settlePending();
    }
  })();
  void done.catch(() => {});

  const stop = async () => {
    stopped = true;
    await process.stop();
    await done.catch(() => {});
  };

  /** Deliver input into the running turn. Pi takes it after the current tool calls, before its next model call. */
  const steer = async (steering: HarnessSteeringInput): Promise<HarnessSteeringResult> => {
    steering.signal?.throwIfAborted();
    const closed = { status: "rejected", reason: "The Pi turn has ended." } satisfies HarnessSteeringResult;
    if (ended || stopped || !sessionId) return closed;
    let message: Awaited<ReturnType<typeof piPromptInput>>;
    try {
      message = await piPromptInput(steering.prompt, steering.attachments);
    } catch (error) {
      return { status: "rejected", reason: error instanceof Error ? error.message : String(error) };
    }
    if (ended || stopped) return closed;
    return deliverSteering(steering, message, pending, send);
  };

  const session = ready.then(
    (agentSessionId) =>
      ({
        agentSessionId,
        done,
        stop,
        steer,
        pid: process.child.pid,
        timeoutStrategy: "provider",
      }) satisfies HarnessSession,
  );
  return { session, done, stop };
};
