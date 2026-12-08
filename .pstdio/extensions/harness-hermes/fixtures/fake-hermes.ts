#!/usr/bin/env bun
// A stand-in for `hermes` that speaks `chat --format stream-json` exactly as Hermes 0.23.4 does
// (recorded 2026-11-27): an init record with an empty session_id, streamed `text` chunks, tool records
// paired by tool_call_id, and a final `result` carrying the session id. It calls no model.
// A prompt containing WAIT keeps the turn open until SIGINT (exit 130).
import { appendFileSync } from "node:fs";

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("Hermes Agent v0.23.4 (fake)");
  process.exit(0);
}
const flag = (name: string) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
if (process.env.FAKE_HERMES_LOG) appendFileSync(process.env.FAKE_HERMES_LOG, `${JSON.stringify(args)}\n`);
const prompt = flag("-q") ?? "";
const sessionId = `local-${Buffer.from(flag("-c") ?? "anonymous")
  .toString("hex")
  .slice(0, 32)}`;
const now = () => Date.now();
const emit = (value: Record<string, unknown>) =>
  process.stdout.write(`${JSON.stringify({ ...value, timestamp: now() })}\n`);

emit({ type: "system", subtype: "init", model: flag("--model") ?? "", session_id: "" });
const firstLine = prompt.split("\n").find((line) => line.trim()) ?? "";
const reply = `Hermes (${flag("-p")}) received: ${firstLine.slice(0, 120)}`;
emit({ type: "text", text: reply.slice(0, 8) });
emit({ type: "text", text: reply.slice(8) });
emit({
  type: "tool_use",
  name: "terminal",
  tool_call_id: "call_1",
  input: { command: "pst pstdio.planner next-tickets" },
});
emit({
  type: "tool_result",
  name: "terminal",
  tool_call_id: "call_1",
  output: '{"output": "{\\"notes\\":[]}", "exit_code": 0, "error": null}',
  duration_ms: 12,
  is_error: false,
});
if (prompt.includes("WAIT")) {
  process.on("SIGINT", () => {
    emit({ type: "result", session_id: sessionId, exit_code: 130, text: "", tokens: { input: 0, output: 0 } });
    process.exit(130);
  });
  setInterval(() => {}, 1000);
} else {
  emit({ type: "text", text: "\n\nNothing to dispatch right now." });
  emit({
    type: "result",
    session_id: sessionId,
    exit_code: 0,
    text: "Nothing to dispatch right now.",
    tokens: { input: 1200, output: 48, total: 1248, cache_read: 0, cache_write: 0 },
    duration_ms: 40,
  });
}
