import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gatewayIngress } from "./gateway-ingress";
import { gatewayWritePermissions } from "./gateway-permissions";
import { encodeGatewayFrame, type GatewayFrame, slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { receiveReactions, retryCleanup } from "./gateway-reactions";
import { receiveStatus } from "./gateway-status";
import { serveGatewayPost } from "./gateway-transport";
import { gatewayInput } from "./gateway-uploads";
import { slackAppId, slackAppTokenVariable } from "./slack-ingress";
import { openSlackOutbound, SlackConnectionError } from "./slack-outbound";
import { openSlackIngress } from "./slack-socket";

const requestLane = (frame: unknown) =>
  frame && typeof frame === "object" && "kind" in frame && frame.kind === "reaction" && "correlationId" in frame
    ? String(frame.correlationId)
    : "post";

const stateDirectory = () => {
  let root = realpathSync(process.cwd());
  for (const component of [".pstdio", "extension-storage", "pstdio.channel-slack", "gateway"]) {
    root = join(root, component);
    try {
      mkdirSync(root, { mode: 0o700 });
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) throw error;
    }
    if (!lstatSync(root).isDirectory()) throw new Error("Gateway state needs a local directory.");
  }
  return root;
};

export const runGatewayProgram = async (args: string[]) => {
  const [teamId, generationText, appId] = args;
  const generation = Number(generationText);
  if (!teamId || !slackTeamId.test(teamId) || !Number.isSafeInteger(generation) || generation < 1) return 1;
  const report = (health: GatewayFrame["health"]) => {
    process.stdout.write(encodeGatewayFrame({ version: 1, generation, teamId, health }));
  };
  if (appId && !slackAppId.test(appId)) return 1;
  const address = { teamId, generation };
  try {
    const transport = await openSlackOutbound({
      stateRoot: stateDirectory(),
      teamId,
      token: process.env[slackTokenVariable],
    });
    const read = gatewayInput();
    const write = (frame: Uint8Array) => {
      process.stdout.write(frame);
    };
    const reaction = receiveReactions(address, transport.botUserId, transport.react, write);
    const ingress = gatewayIngress(address, write);
    const writePermissions = gatewayWritePermissions(address, write);
    let closeInbound: (() => Promise<void>) | undefined;
    const cleanup = new AbortController();
    const status = receiveStatus(
      address,
      transport.botUserId,
      transport.statusMarkers,
      transport.setStatus,
      write,
      cleanup.signal,
      { audience: transport.statusAudience },
    );
    const pending = new Map<string, Promise<void>>();
    try {
      if (appId) {
        closeInbound = await openSlackIngress({
          token: process.env[slackAppTokenVariable],
          installation: { teamId, appId, botUserId: transport.botUserId },
          async ingest(message) {
            const senderName = await transport.senderName(message.senderId);
            return ingress.ingest(senderName ? { ...message, senderName } : message);
          },
          disconnected: () => {
            process.stdin.destroy();
          },
        });
      }
      report("verified");
      if (appId)
        void retryCleanup(
          () =>
            transport.recoverReactions((channelId, messageTs) => {
              write(
                encodeGatewayFrame({
                  version: 1,
                  ...address,
                  kind: "checkReaction",
                  botUserId: transport.botUserId,
                  channelId,
                  messageTs,
                }),
              );
            }),
          cleanup.signal,
          () => write(encodeGatewayFrame({ version: 1, ...address, kind: "reactionFailed", action: "remove" })),
        );
      for await (const chunk of process.stdin) {
        for (const frame of read(chunk)) {
          if (status(frame) || reaction(frame) || ingress.receive(frame) || writePermissions.receive(frame)) continue;
          const lane = requestLane(frame);
          if (pending.has(lane)) throw new Error("Unexpected concurrent Slack write.");
          // Keep the read loop available for Slack ingress acknowledgements while a post is in flight.
          const posting = serveGatewayPost(address, transport, frame, writePermissions.check, (chunk) => {
            process.stdout.write(encodeGatewayFrame(chunk));
          })
            .then(
              (receipt) => {
                process.stdout.write(encodeGatewayFrame(receipt));
              },
              () => {
                process.stdin.destroy();
              },
            )
            .finally(() => {
              pending.delete(lane);
            });
          pending.set(lane, posting);
        }
      }
    } finally {
      cleanup.abort();
      ingress.close();
      writePermissions.close();
      await closeInbound?.();
      process.stdin.destroy();
      await Promise.all(pending.values());
      await transport.close();
    }
  } catch (error) {
    report(error instanceof SlackConnectionError ? error.code : "offline");
    return 1;
  }
  return 0;
};
