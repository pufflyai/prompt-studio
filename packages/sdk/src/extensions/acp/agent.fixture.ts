import { createInterface } from "node:readline";

const send = (msg: object) => console.log(JSON.stringify({ jsonrpc: "2.0", ...msg }));
const sessionId = "external";
const update = (kind: string, text: string) =>
  send({
    method: "session/update",
    params: { sessionId, update: { sessionUpdate: kind, content: { type: "text", text } } },
  });
let promptId = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params, result } = JSON.parse(line);
  switch (method) {
    case "initialize":
      send({
        id,
        result: {
          protocolVersion: 1,
          agentCapabilities: process.argv.includes("minimal")
            ? {}
            : { loadSession: true, sessionCapabilities: { list: {} } },
        },
      });
      break;
    case "session/list":
      send({
        id,
        result: {
          sessions: [
            { sessionId, cwd: process.cwd(), title: "Local" },
            { sessionId: "other", cwd: "/elsewhere" },
          ],
          nextCursor: "next",
        },
      });
      break;
    case "session/new":
      send({ id, result: { sessionId } });
      break;
    case "session/load":
      update("user_message_chunk", "Past");
      update("agent_message_chunk", "History");
      send({ id, result: {} });
      break;
    case "session/prompt":
      promptId = id;
      if (params.prompt[0].text === "wait") break;
      update("agent_message_chunk", "Live");
      send({
        id: 42,
        method: "session/request_permission",
        params: {
          sessionId,
          toolCall: { toolCallId: "tool", title: "Read", rawInput: { path: "test" } },
          options: [
            { kind: "allow_always", optionId: "always", name: "Always" },
            { kind: "allow_once", optionId: "once", name: "Once" },
          ],
        },
      });
      break;
    case "session/cancel":
      send({ id: promptId, result: { stopReason: "cancelled" } });
      break;
    default:
      update("agent_message_chunk", result.outcome.optionId ?? result.outcome.outcome);
      send({ id: promptId, result: { stopReason: "end_turn" } });
  }
}
