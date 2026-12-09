import type { HarnessContext, HarnessStartInput, ProcessEvent } from "@pstdio/sdk/extensions";
import { findHermes, setupMessage } from "./local-install";

interface HermesEvent {
  type?: string;
  session_id?: string;
  exit_code?: number;
  text?: string;
}

export async function* hermesEvents(events: AsyncIterable<ProcessEvent>) {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const event of events) {
    if (event.type !== "stdout") continue;
    const records = (pending + decoder.decode(event.data, { stream: true })).split("\n");
    pending = records.pop() ?? "";
    for (const record of records) {
      try {
        const value = JSON.parse(record) as HermesEvent | null;
        if (value?.type === "text" || value?.type === "result") yield value;
      } catch {
        // Hermes or a provider can print startup diagnostics before the JSON records.
      }
    }
  }
}

export const localArguments = (name: string, model?: string | null, nativeId?: string) => [
  "chat",
  "--query-file",
  "-",
  "--format",
  "stream-json",
  ...(nativeId ? ["--resume", nativeId] : ["--continue", name, "--create-if-missing"]),
  ...(model ? ["--model", model] : []),
];

export async function startLocal(ctx: HarnessContext, input: HarnessStartInput, onText: (text: string) => void) {
  if (input.workspace?.executionTarget.kind === "remote")
    throw new Error("Choose a local workspace or configure a Hermes gateway for this project.");
  const installation = await findHermes(ctx.process);
  if (!installation) throw new Error(setupMessage);
  input.signal?.throwIfAborted();
  const key = `native-session:${input.sessionId}`;
  const nativeId = await ctx.state.get<string>(key);
  const name = `pstdio-${input.sessionId}`;
  const child = ctx.process.spawn({
    command: [installation.executable, ...localArguments(name, input.model, nativeId)],
    cwd: input.cwd ?? undefined,
    workspaceId: input.workspace?.workspaceId,
    lifetime: "extension",
  });
  const stop = () => child.kill("SIGINT");
  const result = (async () => {
    let output: HermesEvent | undefined;
    let streamed = "";
    const consume = (async () => {
      for await (const event of hermesEvents(child.events())) {
        if (event.type === "text" && typeof event.text === "string") {
          streamed += event.text;
          onText(streamed);
        }
        if (event.type === "result") output = event;
      }
    })();
    try {
      await child.started;
      await child.write(input.prompt);
      await child.end();
      await consume;
      const exit = await child.exited;
      if (output?.session_id) await ctx.state.set(key, output.session_id);
      if (exit.code !== 0 || output?.exit_code !== 0 || !output.text?.trim())
        throw new Error(
          "Hermes did not complete the turn. Use Configure Hermes model to check the provider and model.",
        );
      return output.text;
    } catch (error) {
      await stop().catch(() => {});
      await consume.catch(() => {});
      throw error;
    }
  })();
  return { result, stop };
}
