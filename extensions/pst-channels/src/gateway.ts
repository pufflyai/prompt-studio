import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { encodeGatewayFrame, type GatewayFrame, slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { openSlackOutbound, SlackConnectionError } from "./slack-outbound";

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

const run = async () => {
  const [teamId, generationText] = process.argv.slice(2);
  const generation = Number(generationText);
  if (!teamId || !slackTeamId.test(teamId) || !Number.isSafeInteger(generation) || generation < 1) return 1;
  const report = (health: GatewayFrame["health"]) => {
    process.stdout.write(encodeGatewayFrame({ version: 1, generation, teamId, health }));
  };
  try {
    const transport = await openSlackOutbound({
      stateRoot: stateDirectory(),
      teamId,
      token: process.env[slackTokenVariable],
    });
    try {
      report("verified");
      // C1 keeps an outbound transport only. The child never accepts inbound Slack events or posts.
      // Its host supervisor closes stdin on stop or terminates the owned process tree.
      for await (const _chunk of Bun.stdin.stream()) {
        // There are no callable child methods before production send authority is available.
      }
    } finally {
      await transport.close();
    }
  } catch (error) {
    report(error instanceof SlackConnectionError ? error.code : "offline");
    return 1;
  }
  return 0;
};

if (import.meta.main) process.exitCode = await run();
