import { SocketModeClient } from "@slack/socket-mode";
import {
  acknowledgeSlackEvent,
  type IngressDisposition,
  type SlackInstallation,
  type SlackMessage,
} from "./slack-ingress";
import { SlackConnectionError, slackLogger } from "./slack-outbound";

const maxConcurrentEnvelopes = 16;

export const openSlackIngress = async ({
  apiUrl,
  token,
  installation,
  ingest,
  disconnected,
}: {
  apiUrl?: string;
  token: string | undefined;
  installation: SlackInstallation;
  ingest: (message: SlackMessage) => Promise<IngressDisposition>;
  disconnected: () => void;
}) => {
  if (!token?.startsWith("xapp-")) {
    throw new SlackConnectionError(
      "credential_unavailable",
      "Grant a Slack Socket Mode app token to enable inbound messages.",
    );
  }
  const client = new SocketModeClient({
    appToken: token,
    logger: slackLogger,
    autoReconnectEnabled: false,
    clientOptions: {
      slackApiUrl: apiUrl,
      retryConfig: { retries: 0 },
      timeout: 8000,
    },
  });
  let active = 0;
  let connected = false;
  client.on("error", () => {
    if (connected) disconnected();
  });
  client.on("disconnected", () => {
    if (connected) disconnected();
  });
  client.on("slack_event", ({ type, body, ack }: { type: string; body: unknown; ack: () => Promise<unknown> }) => {
    if (type !== "events_api") {
      void ack().catch(() => undefined);
      return;
    }
    if (active >= maxConcurrentEnvelopes) return;
    active++;
    void acknowledgeSlackEvent(body, installation, ingest, ack)
      .catch(() => undefined)
      .finally(() => {
        active--;
      });
  });

  try {
    await client.start();
    connected = true;
  } catch (error) {
    await client.disconnect();
    const response = error && typeof error === "object" && "data" in error ? error.data : undefined;
    if (response && typeof response === "object" && "ok" in response && response.ok === false) {
      throw new SlackConnectionError("credential_unavailable", "Slack did not accept the Socket Mode app token.");
    }
    throw new SlackConnectionError("offline", "Could not connect to Slack Socket Mode.");
  }
  return async () => {
    connected = false;
    await client.disconnect();
  };
};
