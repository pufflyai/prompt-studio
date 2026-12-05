import type { HarnessContext, HarnessProvider } from "@pstdio/sdk/extensions";
import { l10n, params, reconcileMessageHistory } from "@pstdio/sdk/extensions";
import { cloudTransport, cloudWorkspace } from "./cloud";
import { configuredLocal, parseTarget, projectTarget, targets } from "./instance";
import { type HermesProcessOptions, resolveHermesCommand, startHermesProcess } from "./process";
import {
  ensureProfile,
  hermesProfile,
  localServer,
  serverHealthy,
  syncProfileSkills,
  WORKSPACE_SKILLS_DIR,
} from "./profile";
import { hermesServer, httpTransport, startRemoteTurn, startServerTurn } from "./remote";
import { type HermesTurnInput, startHermesTurn } from "./turn";

export const MINIMUM_VERSION = "0.23.0";
const DETECT_TIMEOUT_MS = 30_000;

export const detectHermes = async (
  ctx: HarnessContext,
  options: HermesProcessOptions = {},
): Promise<{ available: boolean; version?: string; reason?: string; busy?: boolean }> => {
  const command = options.command ?? resolveHermesCommand();
  const startedAt = Date.now();
  try {
    // Hermes is a Python program: a cold start while the host catches up on startup work can take
    // several seconds. Five seconds was too short and stopped a supervisor on 2026-11-29.
    const result = await ctx.process.run({
      command: [...command, "--version"],
      env: options.env,
      timeoutMs: DETECT_TIMEOUT_MS,
    });
    const version = `${result.stdout}\n${result.stderr}`.match(/\d+\.\d+\.\d+/)?.[0];
    if (result.exitCode === 0 && version && Bun.semver.satisfies(version, `>=${MINIMUM_VERSION}`))
      return { available: true, version };
    return {
      available: false,
      ...(version ? { version } : {}),
      reason: `Requires Hermes Agent ${MINIMUM_VERSION} or newer. Install Hermes or set PSTDIO_HERMES_BINARY.`,
    };
  } catch (error) {
    if (Date.now() - startedAt >= DETECT_TIMEOUT_MS - 250)
      return {
        available: false,
        busy: true,
        reason: `Hermes did not answer within ${DETECT_TIMEOUT_MS / 1000} seconds. It may still be starting.`,
      };
    ctx.logger.warn("Hermes is not available", { command: command.join(" "), error: String(error) });
    return { available: false, reason: "Install Hermes Agent, set PSTDIO_HERMES_BINARY, or connect a Hermes server." };
  }
};

async function sessionTarget(ctx: HarnessContext, input: HermesTurnInput) {
  const selection = input.params?.target;
  const sessionKey = `hermes-target:${ctx.projectId}:${input.sessionId}`;
  const target =
    selection && selection !== "project"
      ? parseTarget(selection)
      : ((input.agentSessionId ? await ctx.state.get<ReturnType<typeof parseTarget>>(sessionKey) : undefined) ??
        (await projectTarget(ctx)));
  await ctx.state.set(sessionKey, target);
  return target;
}

async function startProfileTurn(ctx: HarnessContext, input: HermesTurnInput, options: HermesProcessOptions) {
  const detection = await detectHermes(ctx, options);
  if (!detection.available) throw new Error(detection.reason);
  const profile = hermesProfile(ctx.projectId);
  await ensureProfile(profile, (args) => {
    const child = startHermesProcess(args, options);
    child.child.stdin.end();
    child.child.stdout.resume();
    return child;
  });
  if (input.cwd)
    await syncProfileSkills(input.cwd, profile).catch((error: unknown) => {
      ctx.logger.warn("Could not copy project skills into the Hermes profile", { error: String(error) });
    });
  // Prefer the local gateway's API server: its runs can be stopped. `hermes chat` only detaches
  // on interrupt and leaves the turn running, so it is the fallback when the API server is off.
  const server = options.command ? undefined : await localServer(profile).catch(() => undefined);
  if (server) {
    if (!(await serverHealthy(server.baseUrl))) {
      const ensure = startHermesProcess(["-p", profile, "gateway", "ensure"], options);
      ensure.child.stdin.end();
      ensure.child.stdout.resume();
      await ensure.exited;
    }
    if (await serverHealthy(server.baseUrl)) {
      const session = await startServerTurn(httpTransport(server.baseUrl, server.apiKey), input, {
        workdir: input.cwd,
      });
      return session;
    }
    ctx.logger.warn("The Hermes API server did not answer; running the turn through hermes chat");
  }
  const turn = startHermesTurn(input, { ...options, profile });
  return turn.session;
}

export const createHermesHarness = (options: HermesProcessOptions = {}) => {
  const operations = new Map<{ stop(): Promise<void> }, string | undefined>();
  const run = async (ctx: HarnessContext, input: HermesTurnInput) => {
    input.signal?.throwIfAborted();
    const target = await sessionTarget(ctx, input);
    if (target !== "local") {
      const session =
        target === "cloud"
          ? await startServerTurn(await cloudTransport(ctx, input.signal), input)
          : await startRemoteTurn(ctx.connections, input);
      operations.set(session, ctx.projectId);
      void session.done.finally(() => operations.delete(session)).catch(() => {});
      return session;
    }
    const local = options.command ? undefined : await configuredLocal(ctx.connections);
    if (local) {
      const session = await startServerTurn(local, input, { workdir: input.cwd });
      operations.set(session, ctx.projectId);
      void session.done.finally(() => operations.delete(session)).catch(() => {});
      return session;
    }
    const session = await startProfileTurn(ctx, input, options);
    operations.set(session, ctx.projectId);
    void session.done.finally(() => operations.delete(session)).catch(() => {});
    return session;
  };
  return {
    id: "hermes",
    label: l10n("harness.hermes", "Hermes"),
    // The host installs project skills here; each turn copies them into the project's Hermes profile.
    skills: { dir: WORKSPACE_SKILLS_DIR },
    params: {
      target: params.select({
        label: l10n("params.target", "Runs on"),
        defaultValue: "project",
        options: [{ label: "Project Supervisor instance", value: "project" }, ...targets],
      }),
    },
    capabilities: () => [],
    detect: async (ctx) => {
      const local = await detectHermes(ctx, options);
      if (local.available) return local;
      if (await configuredLocal(ctx.connections).catch(() => undefined))
        return { available: true, version: "local gateway" };
      // A connected server is enough to run turns remotely.
      const server = await ctx.connections
        .request(hermesServer.id, { method: "GET", path: "/v1/models", timeoutMs: 3000 })
        .catch(() => undefined);
      if (server?.status === 200) return { available: true, version: "server" };
      const cloud = await cloudWorkspace(ctx).catch(() => undefined);
      return cloud?.state === "ready" ? { available: true, version: "cloud" } : local;
    },
    start: run,
    resume: (ctx, input) => run(ctx, input),
    recoverMessages: (_ctx, input) => reconcileMessageHistory(input),
    dispose: async (ctx) => {
      await Promise.all(
        [...operations].filter(([, projectId]) => projectId === ctx.projectId).map(([operation]) => operation.stop()),
      );
    },
  } satisfies Omit<HarnessProvider, "ref">;
};
