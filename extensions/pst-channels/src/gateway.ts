import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { gatewayIngress } from "./gateway-ingress";
import {
  encodeGatewayFrame,
  type GatewayFrame,
  gatewayStream,
  slackTeamId,
  slackTokenVariable,
} from "./gateway-protocol";
import { receiveReactions } from "./gateway-reactions";
import { gatewayWritePermissions, serveGatewayPost } from "./gateway-transport";
import { slackAppId, slackAppTokenVariable } from "./slack-ingress";
import { openSlackOutbound, SlackConnectionError } from "./slack-outbound";
import { openSlackIngress } from "./slack-socket";

const stateDirectory = () => {
  let root = realpathSync(process.cwd());
  for (const component of [".pstdio", "extension-storage", "pstdio.channels", "gateway"]) {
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
    const read = gatewayStream();
    const write = (frame: Uint8Array) => {
      process.stdout.write(frame);
    };
    const reaction = receiveReactions(address, transport.botUserId, transport.react, write);
    // Adds only originate from a confirmed admission inside this gateway.
    const cleanup = (frame: unknown) =>
      typeof frame === "object" && frame !== null && "action" in frame && frame.action === "remove" && reaction(frame);
    const ingress = gatewayIngress(address, write);
    const writePermissions = gatewayWritePermissions(address, write);
    let closeInbound: (() => Promise<void>) | undefined;
    let posting: Promise<void> | undefined;
    try {
      if (appId) {
        closeInbound = await openSlackIngress({
          token: process.env[slackAppTokenVariable],
          installation: { teamId, appId, botUserId: transport.botUserId },
          ingest: ingress.ingest,
          disconnected: () => {
            process.stdin.destroy();
          },
        });
      }
      report("verified");
      if (appId)
        void transport
          .recoverReactions((channelId, messageTs) => {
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
          })
          .catch(() => write(encodeGatewayFrame({ version: 1, ...address, kind: "reactionFailed", action: "remove" })));
      for await (const chunk of process.stdin) {
        for (const frame of read(chunk)) {
          if (cleanup(frame) || ingress.receive(frame) || writePermissions.receive(frame)) continue;
          if (posting) throw new Error("Unexpected concurrent Slack post.");
          // Keep the read loop available for Slack ingress acknowledgements while a post is in flight.
          posting = serveGatewayPost(
            address,
            transport,
            frame,
            writePermissions.check,
            (chunk) => {
              process.stdout.write(encodeGatewayFrame(chunk));
            },
            reaction,
          )
            .then(
              (receipt) => {
                process.stdout.write(encodeGatewayFrame(receipt));
              },
              () => {
                process.stdin.destroy();
              },
            )
            .finally(() => {
              posting = undefined;
            });
        }
      }
    } finally {
      ingress.close();
      writePermissions.close();
      await closeInbound?.();
      process.stdin.destroy();
      await posting;
      await transport.close();
    }
  } catch (error) {
    report(error instanceof SlackConnectionError ? error.code : "offline");
    return 1;
  }
  return 0;
};
