import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { startHermesProcess } from "./process";
import { ensureProfile, hermesProfile, localServer, serverHealthy } from "./profile";

type Ctx = ExtensionContextBase;

const runHermes = async (args: string[]) => {
  const child = startHermesProcess(args);
  child.child.stdin.end();
  child.child.stdout.resume();
  return { ...(await child.exited), diagnostics: child.diagnostics() };
};

/** The project's route on the local Hermes API server, starting the profile and gateway when needed. */
export async function projectServer(ctx: Pick<Ctx, "projectId">) {
  const profile = hermesProfile(ctx.projectId);
  await ensureProfile(profile, (args) => {
    const child = startHermesProcess(args);
    child.child.stdin.end();
    child.child.stdout.resume();
    return child;
  });
  const server = await localServer(profile);
  if (!server) throw new Error("Hermes's API server is off. Set API_SERVER_ENABLED=true in Hermes's .env.");
  if (!(await serverHealthy(server.baseUrl))) await runHermes(["-p", profile, "gateway", "ensure"]);
  if (!(await serverHealthy(server.baseUrl))) throw new Error("Hermes's gateway did not start.");
  return server;
}
