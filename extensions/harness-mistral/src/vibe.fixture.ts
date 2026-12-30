import { createInterface } from "node:readline";

const send = (event: object) => console.log(JSON.stringify({ jsonrpc: "2.0", ...event }));
const sessionId = "65a1d83c-f6af-449f-92e4-17eab8f874ca";
const update = (update: object) => send({ method: "session/update", params: { sessionId, update } });
const chunk = (text: string, role = "agent") =>
  update({ sessionUpdate: `${role}_message_chunk`, content: { type: "text", text }, messageId: role });
let pending = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line);
  const reply = (value: object) => send({ id, result: value });
  if (method === "initialize") reply({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
  if (method === "session/new") reply({ sessionId });
  if (method === "session/load") {
    if (params.sessionId !== sessionId) process.exit(1);
    chunk("first", "user");
    chunk("answer");
    reply({});
  }
  if (method === "session/prompt") {
    const prompt = params.prompt[0].text;
    if (prompt === "hang") continue;
    if (prompt === "partial") {
      for (const text of ["first", "second"])
        update({
          sessionUpdate: "tool_call_update",
          toolCallId: "tool",
          status: "in_progress",
          content: [{ type: "content", content: { type: "text", text } }],
        });
      process.stdin.destroy();
      break;
    }
    if (prompt === "tool") {
      update({
        sessionUpdate: "tool_call",
        title: "Read",
        toolCallId: "tool",
        status: "pending",
        rawInput: { path: "file" },
      });
      update({ sessionUpdate: "tool_call_update", toolCallId: "tool", status: "completed", rawOutput: "ok" });
    }
    if (prompt === "fail") process.exit(2);
    if (prompt === "approve") {
      pending = id;
      send({
        id: 900,
        method: "session/request_permission",
        params: {
          sessionId,
          toolCall: {
            toolCallId: "tool",
            title: "Read",
            locations: [{ path: "/external/document" }],
            rawInput: { path: "link" },
          },
          options: [
            { optionId: "always", kind: "allow_always", name: "Always" },
            { optionId: "once", kind: "allow_once", name: "Allow once (outside the workspace: /external/document)" },
          ],
        },
      });
      continue;
    }
    chunk("ans");
    chunk("wer");
    reply({ stopReason: "end_turn" });
  }
  if (id === 900) {
    chunk(result.outcome.optionId ?? "cancelled");
    send({ id: pending, result: { stopReason: "end_turn" } });
  }
}
