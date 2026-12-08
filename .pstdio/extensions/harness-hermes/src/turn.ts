import type { HarnessExit, HarnessSession, HarnessStartInput, SessionMessagePart } from "@pstdio/sdk/extensions";
import { publishConversationChanges } from "@pstdio/sdk/extensions";
import { type HermesProcessOptions, jsonLines, startHermesProcess } from "./process";
import { type HermesEvent, HermesTranscript, parseHermesRecord } from "./stream";

export type HermesTurnInput = HarnessStartInput & { agentSessionId?: string };

export const userParts = (input: HarnessStartInput): SessionMessagePart[] => [
  { type: "text", text: input.prompt },
  ...(input.attachments ?? []).map((file) => ({
    type: "file" as const,
    fileId: file.fileId,
    filename: file.fileName,
    mediaType: file.mimeType ?? undefined,
    size: file.sizeBytes,
    url: file.url,
  })),
];

/** Shared by the local CLI and the remote server: events in, conversation patches out. */
export const createTurnSink = (input: HermesTurnInput) => {
  const prefix = [...input.events.getMessages()];
  const transcript = new HermesTranscript(prefix.length, userParts(input));
  const publish = () => publishConversationChanges(input.events, [...prefix, ...transcript.messages()]);
  publish();
  return {
    transcript,
    accept(event: HermesEvent) {
      transcript.accept(event);
      publish();
    },
  };
};

/** Exit code 130: Hermes interrupted the turn. */
const exitStatus = (code: number | null | undefined, interrupted: boolean, error?: string): HarnessExit["status"] => {
  if (interrupted || code === 130) return "cancelled";
  return code === 0 && !error ? "completed" : "failed";
};

/**
 * Hermes reports its session id only in the final `result` record. A named session gives the host a
 * stable id before the turn ends: `-c <name> --create-if-missing` creates it once and resumes it later.
 */
export const hermesSessionName = (input: HermesTurnInput) => input.agentSessionId ?? `pstdio-${input.sessionId}`;

/** One local turn: `hermes -p <profile> chat -c <name> --create-if-missing -q <prompt> --format stream-json`. */
export const startHermesTurn = (input: HermesTurnInput, options: HermesProcessOptions & { profile: string }) => {
  const name = hermesSessionName(input);
  const args = ["-p", options.profile, "chat", "-c", name, "--create-if-missing", "-q", input.prompt];
  args.push("--format", "stream-json");
  if (input.model) args.push("--model", input.model);
  const child = startHermesProcess(args, { ...options, cwd: input.cwd, signal: input.signal });
  const sink = createTurnSink(input);
  let stopped = false;
  const { promise: ready, resolve: resolveReady, reject: rejectReady } = Promise.withResolvers<string>();
  resolveReady(name);
  const interrupted = () => stopped || Boolean(input.signal?.aborted);
  const started = () => Boolean(sink.transcript.sessionId);
  const read = async () => {
    child.child.stdin.end();
    for await (const record of jsonLines(child.child.stdout)) {
      const event = parseHermesRecord(record);
      if (event) sink.accept(event);
    }
    return child.exited;
  };
  const done = (async (): Promise<HarnessExit> => {
    try {
      const exit = await read();
      if (interrupted() || exit.code === 130) return { status: "cancelled" };
      if (!started()) throw new Error(`Hermes exited before starting a session. ${child.diagnostics()}`);
      return { status: exitStatus(sink.transcript.exitCode ?? exit.code, interrupted(), sink.transcript.error) };
    } catch (error) {
      rejectReady(error);
      await child.stop();
      if (!started()) throw error;
      return { status: interrupted() ? "cancelled" : "failed" };
    }
  })();
  void done.catch(() => {});
  const stop = async () => {
    stopped = true;
    await child.stop();
    await done.catch(() => {});
  };
  const session = ready.then(
    (agentSessionId) =>
      ({ agentSessionId, done, stop, pid: child.child.pid, timeoutStrategy: "provider" }) satisfies HarnessSession,
  );
  return { session, done, stop, transcript: sink.transcript };
};
