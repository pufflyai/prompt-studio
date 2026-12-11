import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  HarnessContext,
  HarnessRestrictedTargetV1,
  HarnessSession,
  HarnessStartInput,
} from "@pstdio/sdk/extensions";
import { startPiProcess } from "./process";
import { createRestrictedPiRoot } from "./restricted-cleanup";
import { restrictedPiConfig, restrictedPiProvider, restrictedPiTarget } from "./restricted-config";
import { readRestrictedTurn } from "./restricted-stream";

const targetMatches = (expected: HarnessRestrictedTargetV1, actual: ReturnType<typeof restrictedPiTarget>) =>
  !!actual &&
  expected.authorityRevision === actual.authorityRevision &&
  expected.label === actual.label &&
  expected.model === actual.model &&
  expected.params?.thinking === "off" &&
  Object.keys(expected.params).length === 1;

export const startRestrictedPiTurn = async (
  ctx: HarnessContext,
  input: HarnessStartInput & { agentSessionId?: string },
) => {
  const config = restrictedPiConfig();
  const policy = input.restriction;
  if (!config || policy?.kind !== "prompt-only-v1") throw new Error("restricted_execution_unavailable");
  const expected = policy.qualifiedTarget;
  if (!expected) throw new Error("restricted_target_required");
  if (!targetMatches(expected, restrictedPiTarget(config))) throw new Error("restricted_target_changed");
  if (
    input.agentSessionId ||
    input.cwd ||
    input.workspace ||
    input.attachments?.length ||
    input.model !== config.model ||
    input.params?.thinking !== "off" ||
    Object.entries(input.params ?? {}).some(([key, value]) => key !== "thinking" || value !== "off")
  )
    throw new Error("restricted_mode_unsupported");
  const remaining = Date.parse(policy.deadline) - Date.now();
  if (!(remaining > 0 && remaining <= 600000) || !(policy.maxOutputBytes > 0 && policy.maxOutputBytes <= 16384))
    throw new Error("restricted_limits_invalid");
  input.signal?.throwIfAborted();
  const root = await createRestrictedPiRoot(ctx, Date.parse(policy.deadline));
  try {
    const agent = join(root, "agent");
    const cwd = join(root, "cwd");
    await Promise.all([mkdir(agent, { mode: 0o700 }), mkdir(cwd, { mode: 0o700 })]);
    await writeFile(
      join(agent, "models.json"),
      JSON.stringify({
        providers: {
          [restrictedPiProvider]: {
            baseUrl: config.baseUrl,
            api: "openai-completions",
            apiKey: "$PSTDIO_RESTRICTED_PROVIDER_KEY",
            models: [
              {
                id: config.nativeModel,
                input: ["text"],
                reasoning: false,
                contextWindow: 262144,
                maxTokens: 4096,
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
              },
            ],
          },
        },
      }),
      { mode: 0o600 },
    );
    await writeFile(
      join(agent, "settings.json"),
      JSON.stringify({ retry: { enabled: false }, compaction: { enabled: false } }),
      { mode: 0o600 },
    );
    const command = [...config.command];
    command.splice(
      command.length - 1,
      0,
      "--preload",
      fileURLToPath(new URL("./restricted-preload.ts", import.meta.url)),
    );
    if (!targetMatches(expected, restrictedPiTarget())) throw new Error("restricted_target_changed");
    const child = startPiProcess(
      [
        "--mode",
        "rpc",
        "--no-session",
        "--offline",
        "--no-tools",
        "--no-extensions",
        "--no-skills",
        "--no-prompt-templates",
        "--no-themes",
        "--no-context-files",
        "--system-prompt",
        "Review only the supplied task. Return a text response. No actions or tools are available.",
        "--append-system-prompt",
        "",
        "--model",
        `${restrictedPiProvider}/${config.nativeModel}`,
        "--thinking",
        "off",
      ],
      {
        command,
        cwd,
        signal: input.signal,
        replaceEnv: true,
        env: {
          HOME: root,
          TMPDIR: root,
          PATH: "/usr/bin:/bin",
          BUN_BE_BUN: "1",
          CI: "1",
          PI_CODING_AGENT_DIR: agent,
          PI_OFFLINE: "1",
          PI_SKIP_VERSION_CHECK: "1",
          PSTDIO_RESTRICTED_PROVIDER_KEY: "pstdio-restricted-loopback",
          PSTDIO_RESTRICTED_INFERENCE_URL: config.inferenceUrl,
          PSTDIO_RESTRICTED_DEADLINE: String(Date.parse(policy.deadline)),
        },
      },
    );
    let stopped = false;
    const done = (async () => {
      try {
        return await readRestrictedTurn(child, input, () => stopped, policy.maxOutputBytes);
      } finally {
        await child.stop();
        await rm(root, { recursive: true, force: true });
      }
    })();
    const timer = setTimeout(() => {
      stopped = true;
      void child.stop();
    }, remaining);
    timer.unref();
    void done.finally(() => clearTimeout(timer)).catch(() => {});
    return {
      agentSessionId: `restricted-pi:${input.sessionId}`,
      pid: child.child.pid,
      timeoutStrategy: "provider",
      done,
      stop: async () => {
        stopped = true;
        await child.stop();
        await done;
      },
    } satisfies HarnessSession;
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
};
