import type { CommandContext, ExtensionSessionStreamEvent } from "@pstdio/sdk/extensions";
import { createRecoveryBackoff } from "./recovery-backoff";

export const createTranscriptWatch = (
  ctx: CommandContext,
  id: string,
  receive: (event: ExtensionSessionStreamEvent, shouldPublishEnd: () => boolean) => Promise<void>,
  report: (error: unknown) => Promise<void>,
) => {
  const controller = new AbortController();
  const signal = AbortSignal.any([ctx.signal, controller.signal]);
  const options = { signal, follow: true };
  let stream = Promise.resolve();
  let active = false;
  let ended = false;
  let streamRun: number | undefined;
  let latestRun: number | undefined;
  const recovery = createRecoveryBackoff(() => connect());
  const connect = () => {
    if (signal.aborted || active) return;
    active = true;
    ended = false;
    streamRun = latestRun;
    let followsConversation = false;
    // The host follows the conversation; this uses the existing shared command connection.
    stream = Promise.resolve()
      .then(() =>
        ctx.sessions.stream(
          id,
          async (event) => {
            if (signal.aborted) return;
            if (event.event === "ready")
              followsConversation = "observation" in event.data && Boolean(event.data.observation);
            else if (event.event === "end") ended = true;
            else recovery.succeeded();
            await receive(event, () => followsConversation || latestRun === streamRun);
          },
          options,
        ),
      )
      .catch(async (error) => {
        if (!signal.aborted) await report(error);
      })
      .finally(() => {
        active = false;
        if (signal.aborted) return;
        // An older host may ignore follow and complete its stream at the end of the run.
        if (ended && !followsConversation) {
          if (latestRun !== streamRun) connect();
        } else recovery.failed();
      });
    void stream.catch(() => undefined);
  };
  return {
    connect,
    updateLegacyRun(run?: number) {
      latestRun = run;
      if (ended && !active && run !== streamRun) connect();
    },
    close() {
      recovery.close();
      controller.abort();
      return stream;
    },
  };
};
