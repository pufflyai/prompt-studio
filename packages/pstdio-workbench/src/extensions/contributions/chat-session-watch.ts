import type { createChatEventReader } from "./chat-event-reader";
import type { ChatSessionInput } from "./chat-session";

const overflowed = (error: unknown) => (error as { code?: unknown } | null)?.code === "command_stream_overflow";
const errorCode = (error: unknown) => String((error as { code?: unknown } | null)?.code);
// The contribution cannot stream at all; asking again cannot succeed.
const UNSUPPORTED = new Set(["chat_stream_unsupported", "command_not_streamable"]);
// Missing while an extension reloads or a workspace is created; retry at the slowest pace.
const MISSING = new Set(["command_not_found", "project_not_found", "workspace_not_found"]);
const MAX_DELAY = 30_000;

const waitForRecovery = (signal: AbortSignal, delay: number) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });

const watchOnce = async (
  watch: NonNullable<ChatSessionInput["watch"]>,
  signal: AbortSignal,
  active: () => boolean,
  reader: ReturnType<typeof createChatEventReader>,
  fail: (error: unknown) => (cause?: unknown) => void,
) => {
  let replaceIncomplete: ((cause: unknown) => void) | undefined;
  let incomplete = false;
  let result: Promise<unknown> | undefined;
  let resultFailure: { error: unknown } | undefined;
  try {
    const stream = watch(signal);
    result = stream.result;
    // Command failure can end the iterator normally, with its cause available
    // only through result. Keep incomplete assembly prompt even if result hangs.
    void result?.catch((error: unknown) => {
      resultFailure = { error };
      if (active()) replaceIncomplete?.(error);
    });
    for await (const event of stream) {
      if (signal.aborted) break;
      if (active()) reader.accept(event);
    }
    if (active()) {
      try {
        reader.finish();
      } catch (error) {
        incomplete = true;
        throw resultFailure ? resultFailure.error : error;
      }
    }
    await result;
  } catch (error) {
    if (!active()) return;
    reader.reset();
    if (overflowed(error)) return error;
    const replace = fail(error);
    const pending = result;
    if (incomplete && !resultFailure && pending)
      return await new Promise<unknown>((resolve) => {
        const finish = (overflow?: unknown) => {
          signal.removeEventListener("abort", abort);
          resolve(overflow);
        };
        const abort = () => finish();
        replaceIncomplete = (cause) => {
          if (!active()) return finish();
          const overflow = overflowed(cause);
          replace(overflow ? undefined : cause);
          finish(overflow ? cause : undefined);
        };
        // A command that still succeeds leaves the incomplete error; reconnecting replaces it.
        // Its rejection is reported through replaceIncomplete.
        void pending.then(
          () => finish(),
          () => {},
        );
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
  }
};

/** A watch that stayed open this long was healthy, so the next drop starts over at the shortest delay. */
const HEALTHY_MS = 30_000;

/**
 * Observation can restart from a canonical snapshot without replaying user actions. A watch that
 * ends, fails or stalls while the conversation is open reconnects with backoff, so nobody has to
 * press Retry. A failure stays visible only until events arrive again.
 */
export const watchChatSession = async (
  watch: NonNullable<ChatSessionInput["watch"]>,
  signal: AbortSignal,
  active: () => boolean,
  reader: ReturnType<typeof createChatEventReader>,
  fail: (error: unknown) => (cause?: unknown) => void,
) => {
  let delay = 1000;
  let restore: ((cause?: unknown) => void) | undefined;
  let delivered = false;
  const observed = {
    ...reader,
    accept: (...args: Parameters<typeof reader.accept>) => {
      delivered = true;
      const result = reader.accept(...args);
      // Events flow again, so the earlier failure no longer describes the conversation.
      restore?.();
      restore = undefined;
      return result;
    },
  };
  let rejected = false;
  const report = (error: unknown) => {
    rejected = UNSUPPORTED.has(errorCode(error));
    if (MISSING.has(errorCode(error))) delay = MAX_DELAY;
    // The latest failure owns the visible error; its restore returns to the state before the first.
    restore = fail(error);
    return restore;
  };
  while (active()) {
    const opened = performance.now();
    delivered = false;
    const overflow = await watchOnce(watch, signal, active, observed, report);
    if (!active() || rejected) return;
    if (overflow) console.warn("Conversation observation overflowed; reconnecting.", overflow);
    if (delivered && performance.now() - opened >= HEALTHY_MS) delay = 1000;
    await waitForRecovery(signal, delay);
    if (!active()) return;
    reader.restart();
    delay = Math.min(delay * 2, MAX_DELAY);
  }
};
