import { expect, test } from "bun:test";
import type { ProcessEvent } from "@pstdio/sdk/extensions";
import { hermesEvents, localArguments } from "./local-turn";

test("reads Hermes's native JSON events across byte boundaries, ignoring diagnostics", async () => {
  const encoder = new TextEncoder();
  async function* output(): AsyncIterable<ProcessEvent> {
    yield { type: "stdout", data: encoder.encode('startup diagnostic\n{"type":"te') };
    yield { type: "stderr", data: encoder.encode("a diagnostic") };
    yield { type: "stdout", data: encoder.encode('xt","text":"Mercury"}\n{"type":"result","exit_code":0,') };
    yield { type: "stdout", data: encoder.encode('"session_id":"local-42","text":"Mercury"}\n') };
  }
  expect(await Array.fromAsync(hermesEvents(output()))).toEqual([
    { type: "text", text: "Mercury" },
    { type: "result", exit_code: 0, session_id: "local-42", text: "Mercury" },
  ]);
});

test("sends prompts on stdin and resumes the accepted Hermes session by ID", () => {
  expect(localArguments("pstdio-session")).toEqual([
    "chat",
    "--query-file",
    "-",
    "--format",
    "stream-json",
    "--continue",
    "pstdio-session",
    "--create-if-missing",
  ]);
  expect(localArguments("pstdio-session", "hermes-model", "local-42")).toEqual([
    "chat",
    "--query-file",
    "-",
    "--format",
    "stream-json",
    "--resume",
    "local-42",
    "--model",
    "hermes-model",
  ]);
});
