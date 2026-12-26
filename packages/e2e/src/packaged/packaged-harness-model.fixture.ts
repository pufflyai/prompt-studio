// Use the Responses API so the packaged harness launches the real Codex CLI.
export const startHarnessModelFixture = () => {
  let requests = 0;
  const reply = (turn: number) => `Release smoke reply from codex, turn ${turn}.`;
  const stream = (events: { type: string; [key: string]: unknown }[]) =>
    new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method !== "POST" || pathname !== "/v1/responses") return new Response(null, { status: 404 });
      const { model } = (await request.json()) as { model: string };
      const turn = ++requests;
      const id = `resp_release_${turn}`;
      const item = {
        type: "message",
        id: `msg_release_${turn}`,
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: reply(turn), annotations: [] }],
      };
      const response = { id, object: "response", model, output: [], status: "in_progress" };
      return stream([
        { type: "response.created", response },
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response: { ...response, output: [item], status: "completed" } },
      ]);
    },
  });
  return {
    reply,
    close: () => server.stop(true),
    env: {
      OPENAI_API_KEY: "release-test-key",
      OPENAI_BASE_URL: `${server.url.origin}/v1`,
    },
  };
};
