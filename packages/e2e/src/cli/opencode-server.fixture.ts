import { appendFileSync } from "node:fs";

const sessionId = "opencode-e2e-session";
const authorization = `Basic ${Buffer.from(`opencode:${process.env.OPENCODE_PASSWORD}`).toString("base64")}`;
// Only capture the three protocol requests under test. Environment writes contain credentials.
const record = (request: unknown) => appendFileSync(process.argv[2]!, `${JSON.stringify(request)}\n`);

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

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.argv[process.argv.indexOf("--port") + 1]),
  async fetch(request) {
    if (request.headers.get("authorization") !== authorization) return new Response(null, { status: 401 });
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    if (route === `PUT /api/session/${sessionId}/environment`) return new Response(null, { status: 204 });
    if (url.pathname === "/api/info") {
      return jsonResponse({ version: "2.2.5" });
    }

    if (route === "POST /api/session") {
      const body = await request.json();
      record({ type: "session.create", directory: url.searchParams.get("location[directory]"), body });

      if (!isCreateModel(body)) return invalidModelResponse(body);
      return jsonResponse({ data: { id: sessionId } });
    }

    if (route === `POST /api/session/${sessionId}/model`) {
      const body = await request.json();
      record({ type: "session.model", directory: url.searchParams.get("location[directory]"), body });
      if (!isCreateModel(body)) return invalidModelResponse(body);
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/wait")) return new Response(null, { status: 204 });
    if (["/api/provider", "/api/integration", "/api/command"].includes(url.pathname)) return jsonResponse({ data: [] });

    if (route === `POST /api/session/${sessionId}/prompt`) {
      const body = await request.json();
      record({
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
console.log(`server listening on ${server.url.origin}`);
