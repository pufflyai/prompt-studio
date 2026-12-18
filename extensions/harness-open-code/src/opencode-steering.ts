import type {
  HarnessAttachment,
  HarnessEventSink,
  HarnessExit,
  HarnessSteeringInput,
  HarnessSteeringResult,
} from "@pstdio/sdk/extensions";
import { buildHeaders, buildRequestUrl, type OpencodeFetcher, requestJson, requireResponseOk } from "./opencode-http";
import { promptBody } from "./opencode-prompt";
import type { WithServerUrl } from "./opencode-server";

// OpenCode saves this metadata with the user message, so native history keeps the host's delivery identity.
export const DELIVERY_ID_METADATA = "pstdioDeliveryId";

const DELIVERY_POLL_INTERVAL_MS = 250;

/** OpenCode answered with a client error, so it did not take the input. */
export class OpencodeSteerRefused extends Error {}

export type OpencodeSteerInput = {
  sessionId: string;
  cwd?: string;
  deliveryId: string;
  prompt: string;
  attachments: HarnessAttachment[];
  signal?: AbortSignal;
};

export const createSteeringApi = (input: { fetcher: OpencodeFetcher; withServerUrl: WithServerUrl }) => ({
  /** Add input to the running execution. OpenCode delivers it at its next step, after the current tool finishes. */
  steerSessionMessage: (steering: OpencodeSteerInput) => {
    const directory = steering.cwd?.trim() || process.cwd();
    // Never retried: a repeated POST could deliver the same input twice.
    return input.withServerUrl(async (baseUrl) => {
      const body = await promptBody(steering.prompt, steering.attachments);
      const result = await requestJson<{ data?: { id?: string } }>(
        input.fetcher,
        buildRequestUrl(baseUrl, `/api/session/${steering.sessionId}/prompt`, directory),
        {
          method: "POST",
          headers: buildHeaders(directory),
          signal: steering.signal,
          body: {
            ...body,
            metadata: { ...body.metadata, [DELIVERY_ID_METADATA]: steering.deliveryId },
            delivery: "steer",
          },
        },
      );
      const status = result.response.status;
      if (status >= 400 && status < 500)
        throw new OpencodeSteerRefused(`OpenCode refused the input: HTTP ${status} ${result.text.trim()}`.trim());
      // A server error can follow a saved input, so the caller cannot treat it as a refusal.
      requireResponseOk(result.response, result.text, "OpenCode session.prompt failed");
      if (!result.parsed?.data?.id) throw new Error("OpenCode did not accept the input.");
    });
  },
});

const delivered = (events: HarnessEventSink, deliveryId: string) =>
  events.getMessages().some((message) => message.role === "user" && message.id === deliveryId);

/**
 * Steering for one polled OpenCode run. The run's poller publishes native history,
 * so the input counts as taken once its user message appears there.
 */
export const createOpencodeSteer = (input: {
  events: HarnessEventSink;
  done: Promise<HarnessExit>;
  stopped: AbortSignal;
  post: (steering: HarnessSteeringInput) => Promise<void>;
  pollIntervalMs?: number;
}) => {
  let ended = false;
  void input.done.then(
    () => (ended = true),
    () => (ended = true),
  );
  return async (steering: HarnessSteeringInput): Promise<HarnessSteeringResult> => {
    steering.signal?.throwIfAborted();
    if (ended || input.stopped.aborted) return { status: "rejected", reason: "The OpenCode turn has ended." };
    try {
      await input.post(steering);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return { status: error instanceof OpencodeSteerRefused ? "rejected" : "uncertain", reason };
    }
    // OpenCode takes steered input after its current tool, which can run for a long time.
    // Wait until it does or the run ends rather than for a fixed time.
    while (!ended && !steering.signal?.aborted) {
      if (delivered(input.events, steering.deliveryId)) return { status: "accepted" };
      await Bun.sleep(input.pollIntervalMs ?? DELIVERY_POLL_INTERVAL_MS);
    }
    if (delivered(input.events, steering.deliveryId)) return { status: "accepted" };
    return { status: "uncertain", reason: "OpenCode did not confirm the input before the turn ended." };
  };
};
