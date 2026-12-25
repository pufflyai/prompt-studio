import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { e2eExtensions } from "../default-extensions";
import { cleanupDirs, createGitRepo, runPstdioAsync } from "./helpers";
import { type ApiInstance, getFreePort, startApi } from "./start-api";
import { FLOW_TIMEOUT, SETUP_TIMEOUT } from "./timeouts";

type OpencodeRequest = {
  type: "session.create" | "session.model" | "session.message";
  directory: string | null;
  body: unknown;
};

type SessionResponse = {
  id: string;
  status: string;
  agent: string | null;
  last_selected_model: string | null;
  agent_session_id: string | null;
};

let api: ApiInstance;
let opencodeServer: ReturnType<typeof Bun.serve>;
const dirs: string[] = [];
const opencodeRequests: OpencodeRequest[] = [];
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

// This is a hermetic OpenCode binary stub. It supports the discovery commands
// pstdio needs for availability/model listing, forwards its server to the mock,
// and fails every other invocation, so CI cannot launch a real token-backed provider.
const createOpencodeBinary = (serverUrl: string) => {
  const binDir = join(tmpdir(), `pstdio-e2e-opencode-bin-${crypto.randomUUID()}`);
  mkdirSync(binDir, { recursive: true });
  dirs.push(binDir);

  const serverPath = join(binDir, "serve.ts");
  writeFileSync(
    serverPath,
    `const [hostname, port] = process.argv.slice(2);
Bun.serve({
  hostname,
  port: Number(port),
  fetch: (request) => {
    const url = new URL(request.url);
    return fetch(new Request(new URL(url.pathname + url.search, ${JSON.stringify(serverUrl)}), request));
  },
});
console.log(\`server listening on http://\${hostname}:\${port}\`);
`,
  );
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
      `  exec "${process.execPath}" "${serverPath}" "$3" "$5"`,
      "fi",
      'echo "unexpected opencode command: $*" >&2',
      "exit 1",
      "",
    ].join("\n"),
  );
  chmodSync(opencodePath, 0o755);

  return binDir;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isCreateModel = (body: unknown) => {
  if (!isRecord(body) || !isRecord(body.model)) return false;
  return body.model.providerID === "openai" && body.model.id === "gpt-5.5";
};

const invalidModelResponse = (body: unknown) =>
  new Response(JSON.stringify({ success: false, error: "invalid model payload", body }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const completedMessages = () => [
  { type: "user", id: "msg_e2e_user", time: { created: 1 }, text: "external repo session smoke" },
  {
    type: "assistant",
    id: "msg_e2e_assistant",
    agent: "build",
    model: { id: "gpt-5.5", providerID: "openai" },
    time: { created: 2 },
    content: [{ type: "text", text: "done" }],
  },
  { type: "idle", id: "msg_e2e_idle", outcome: "succeeded", time: { created: 3 } },
];

// This is a protocol mock for the OpenCode HTTP server. The test exercises
// pstdio's OpenCode adapter payloads without starting OpenCode itself.
const startOpencodeServer = async () => {
  const port = await getFreePort();

  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      const url = new URL(request.url);
      const route = `${request.method} ${url.pathname}`;

      if (url.pathname === "/api/info") {
        return jsonResponse({ version: "2.2.5" });
      }

      if (route === "POST /api/session") {
        const body = await request.json();
        opencodeRequests.push({ type: "session.create", directory: url.searchParams.get("location[directory]"), body });

        if (!isCreateModel(body)) return invalidModelResponse(body);
        return jsonResponse({ data: { id: sessionId } });
      }

      if (route === `POST /api/session/${sessionId}/model`) {
        const body = await request.json();
        opencodeRequests.push({ type: "session.model", directory: url.searchParams.get("location[directory]"), body });
        if (!isCreateModel(body)) return invalidModelResponse(body);
        return new Response(null, { status: 204 });
      }
      if (/\/(environment|wait)$/.test(url.pathname)) return new Response(null, { status: 204 });
      if (["/api/provider", "/api/integration", "/api/command"].includes(url.pathname))
        return jsonResponse({ data: [] });

      if (route === `POST /api/session/${sessionId}/prompt`) {
        const body = await request.json();
        opencodeRequests.push({
          type: "session.message",
          directory: url.searchParams.get("location[directory]"),
          body,
        });

        return jsonResponse({ data: { id: "msg_e2e_prompt" } });
      }

      if (route === `GET /api/session/${sessionId}/message`) {
        return jsonResponse({ data: completedMessages(), cursor: {} });
      }

      return jsonResponse({ error: `Unexpected OpenCode request ${request.method} ${url.pathname}` }, 404);
    },
  });
};

const waitForCompletedSession = async (createdSessionId: string) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const res = await fetch(`${api.url}/v1/sessions/${createdSessionId}`);
    expect(res.status).toBe(200);
    const session = (await res.json()) as SessionResponse;

    if (session.status === "completed") return session;
    if (session.status === "failed") {
      throw new Error(`OpenCode session failed. Requests: ${JSON.stringify(opencodeRequests)}`);
    }

    await Bun.sleep(100);
  }

  throw new Error(`OpenCode session did not complete. Requests: ${JSON.stringify(opencodeRequests)}`);
};

beforeAll(async () => {
  opencodeServer = await startOpencodeServer();
  const binDir = createOpencodeBinary(opencodeServer.url.toString());
  api = await startApi({
    env: {
      PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("harness-open-code"),
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
    },
  });
}, SETUP_TIMEOUT);

afterAll(async () => {
  await api?.stop();
  opencodeServer?.stop(true);
});

afterEach(() => {
  opencodeRequests.length = 0;
  cleanupDirs(dirs);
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

      expect(opencodeRequests).toEqual([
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
