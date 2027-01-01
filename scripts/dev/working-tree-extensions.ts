import { resolve } from "node:path";

const WORKING_TREE_EXTENSIONS = [
  ["cloud", "extensions/pstdio-cloud"],
  ["home", "extensions/pstdio-home"],
  ["session-browser", "extensions/pstdio-session-browser"],
  ["agent-quotas", "extensions/pstdio-agent-quotas"],
  ["agent-profiles", "extensions/pstdio-agent-profiles"],
  ["files", "extensions/pstdio-files"],
  ["workspaces", "extensions/pstdio-workspaces"],
  ["harness-claude-code", "extensions/harness-claude-code"],
  ["harness-codex", "extensions/harness-codex"],
  ["harness-open-code", "extensions/harness-open-code"],
  ["base-themes", "extensions/pstdio-base-themes"],
  ["notes", "extensions/pstdio-notes"],
  ["performance", "extensions/pstdio-performance"],
  ["github", "extensions/github"],
  ["planner", "extensions/pstdio-planner"],
  ["skills", "extensions/pstdio-skills"],
  ["local-example", "infra/local/extensions/local-example"],
] as const;

export const resolveWorkingTreeDefaultExtensions = (repoRoot: string, resolvePath = resolve) => ({
  defaultExtensions: WORKING_TREE_EXTENSIONS.map(([installName, source]) => ({
    force: true,
    installName,
    skipInstall: true,
    source: resolvePath(repoRoot, source),
  })),
});
