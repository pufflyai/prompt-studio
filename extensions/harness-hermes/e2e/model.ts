/** Deterministic OpenAI-compatible inference for live Hermes gateway tests. Only the model is a fixture. */
export function startTestModel() {
  return Bun.serve({
    hostname: "0.0.0.0",
    port: 0,
    async fetch(request) {
      if (request.method === "GET")
        return Response.json({ object: "list", data: [{ id: "hermes-e2e", object: "model" }] });
      const input = (await request.json()) as {
        messages?: Array<{ role: string; content: unknown }>;
        model: string;
        stream?: boolean;
      };
      const history =
        input.messages
          ?.filter((row) => row.role === "user")
          .map((row) => JSON.stringify(row.content))
          .join("\n") ?? "";
      const nonce = [...history.matchAll(/Remember (hermes-[a-f0-9-]+)/g)].at(-1)?.[1];
      const text = history.includes("Select ready work")
        ? JSON.stringify({ dispatch: [], summary: "Checked ready tickets." })
        : `${input.model} remembers ${nonce ?? "nothing"}`;
      const base = {
        id: `chatcmpl-${crypto.randomUUID()}`,
        created: Math.floor(Date.now() / 1000),
        model: input.model,
      };
      if (!input.stream)
        return Response.json({
          ...base,
          object: "chat.completion",
          choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
          usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
        });
      const record = (delta: object, finish_reason: string | null) =>
        "data: " +
        JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] }) +
        "\n\n";
      return new Response(
        `${record({ role: "assistant", content: text }, null) + record({}, "stop")}data: [DONE]\n\n`,
        { headers: { "Content-Type": "text/event-stream" } },
      );
    },
  });
}
