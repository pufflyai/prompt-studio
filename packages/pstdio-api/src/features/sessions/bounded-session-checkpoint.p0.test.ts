import { expect, test } from "bun:test";
import type { SessionMessage } from "pstdio-api-contracts";
import { parseBoundedMessageArray } from "./bounded-session-checkpoint";

const message: SessionMessage = {
  id: "source",
  role: "assistant",
  parts: [{ type: "text", text: 'Unicode 🦉 and nested {"x":"\\"}' }],
};
async function* chunks(text: string) {
  for (const char of text) yield char;
}
test("bounded checkpoint parsing preserves escaped and Unicode text across chunk boundaries", async () => {
  expect(await Array.fromAsync(parseBoundedMessageArray(chunks(JSON.stringify([message]))))).toEqual([message]);
});
test("bounded checkpoint parsing refuses incomplete or invalid array framing", async () => {
  for (const text of ['[{"id":"x"}', JSON.stringify([message]).replace(/]$/, ",]"), "{}"]) {
    let error: unknown;
    try {
      await Array.fromAsync(parseBoundedMessageArray(chunks(text)));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
  }
});
test("bounded checkpoint parsing enforces per-message and total scan bounds without truncating", async () => {
  for (const limits of [
    { scan: 10, message: 1000 },
    { scan: 1000, message: 10 },
  ]) {
    let error: unknown;
    try {
      await Array.fromAsync(parseBoundedMessageArray(chunks(JSON.stringify([message])), limits));
    } catch (caught) {
      error = caught;
    }
    expect((error as Error).message).toBe("restricted_source_limit");
  }
});
