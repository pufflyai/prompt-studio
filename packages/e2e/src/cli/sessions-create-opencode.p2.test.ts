import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { e2eExtensions } from "../default-extensions";
import { cleanupDirs, createGitRepo, runPstdioAsync } from "./helpers";
import { type ApiInstance, startApi } from "./start-api";
import { FLOW_TIMEOUT, SETUP_TIMEOUT } from "./timeouts";

type SessionResponse = {
  id: string;
  status: string;
  agent: string | null;
  last_selected_model: string | null;
  agent_session_id: string | null;
};

let api: ApiInstance;
let requestLog: string;
const dirs: string[] = [];
const readRequests = () =>
  readFileSync(requestLog, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const sessionId = "opencode-e2e-session";

const run = (args: string[], cwd: string, timeout?: number) =>
  runPstdioAsync(args, cwd, { PSTDIO_API_URL: api.url }, timeout);

const createInitializedRepo = async (name: string) => {
  const repo = createGitRepo();
  dirs.push(repo);
  execSync("git commit --allow-empty -m init", { cwd: repo, stdio: "pipe" });
  await run(["projects", "create", name], repo, FLOW_TIMEOUT);
  return repo;
};

const readProjectId = (repo: string) => {
  const configPath = join(repo, ".pstdio", "config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8")) as { project_id: string };
  return config.project_id;
};

// Run the mock as the harness-owned child. OpenCode ignores previously stored server URLs.
const createOpencodeBinary = () => {
  const binDir = join(tmpdir(), `pstdio-e2e-opencode-bin-${crypto.randomUUID()}`);
  mkdirSync(binDir, { recursive: true });
  dirs.push(binDir);

  requestLog = join(binDir, "opencode.requests");
  writeFileSync(requestLog, "");
  const opencodePath = join(binDir, "opencode");
  writeFileSync(
    opencodePath,
    [
      "#!/bin/sh",
      'if [ "$1" = "--version" ]; then',
      '  echo "opencode 2.2.5"',
      "  exit 0",
      "fi",
      'if [ "$1" = "api" ]; then',
      '  echo \'[{"id":"openai/gpt-5.5"},{"id":"openai/gpt-5.3-codex"}]\'',
      "  exit 0",
      "fi",
      'if [ "$1" = "serve" ]; then',
      '  exec bun "$OPENCODE_FIXTURE" "$0.requests" "$@"',
      "fi",
      'echo "unexpected opencode command: $*" >&2',
      "exit 1",
      "",
    ].join("\n"),
  );
  chmodSync(opencodePath, 0o755);

  return binDir;
};

const waitForCompletedSession = async (createdSessionId: string) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const res = await fetch(`${api.url}/v1/sessions/${createdSessionId}`);
    expect(res.status).toBe(200);
    const session = (await res.json()) as SessionResponse;

    if (session.status === "completed") return session;
    if (session.status === "failed") {
      throw new Error(`OpenCode session failed. Requests: ${JSON.stringify(readRequests())}`);
    }

    await Bun.sleep(100);
  }

  throw new Error(`OpenCode session did not complete. Requests: ${JSON.stringify(readRequests())}`);
};

beforeAll(async () => {
  const binDir = createOpencodeBinary();

  api = await startApi({
    env: {
      PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("harness-open-code"),
      OPENCODE_FIXTURE: join(import.meta.dir, "opencode-server.fixture.ts"),
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
    },
  });
}, SETUP_TIMEOUT);

afterAll(async () => {
  try {
    await api?.stop();
  } finally {
    cleanupDirs(dirs);
  }
});

describe("pst sessions create with mocked OpenCode protocol", () => {
  test(
    "creates and completes a mocked OpenCode session from a non-prompt-studio repo with the selected model",
    async () => {
      const repo = await createInitializedRepo("external-opencode-session");
      const repoPath = realpathSync(repo);
      const projectId = readProjectId(repo);

      const output = await run(
        [
          "sessions",
          "create",
          "--agent",
          "pstdio.harness-open-code.harness.opencode",
          "--model",
          "openai/gpt-5.5",
          "--prompt",
          "external repo session smoke",
        ],
        repo,
        FLOW_TIMEOUT,
      );

      const createdSessionId = output.match(/Created session (\S+)/)?.[1];
      if (!createdSessionId) throw new Error(`Session id missing from CLI output: ${output}`);

      const session = await waitForCompletedSession(createdSessionId);
      expect(session.agent).toBe("pstdio.harness-open-code.harness.opencode");
      expect(session.last_selected_model).toBe("openai/gpt-5.5");
      expect(session.agent_session_id).toBe(sessionId);

      expect(readRequests()).toEqual([
        {
          type: "session.create",
          directory: repoPath,
          body: {
            location: { directory: repoPath },
            model: { providerID: "openai", id: "gpt-5.5", variant: "medium" },
          },
        },
        {
          type: "session.model",
          directory: repoPath,
          body: { model: { providerID: "openai", id: "gpt-5.5", variant: "medium" } },
        },
        {
          type: "session.message",
          directory: repoPath,
          body: {
            text: "external repo session smoke",
          },
        },
      ]);

      const sessionsRes = await fetch(`${api.url}/v1/projects/${encodeURIComponent(projectId)}/sessions`);
      const sessions = (await sessionsRes.json()).items as Array<{ id: string }>;
      expect(sessions.some((s) => s.id === createdSessionId)).toBe(true);
    },
    FLOW_TIMEOUT,
  );
});
