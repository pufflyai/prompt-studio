import { expect, test } from "bun:test";
import { buildChatTranscript } from "./chat-message-rows";
import type { SessionMessage } from "./message-types";
import {
  advanceWorkingOutput,
  getLatestWorkingOutput,
  getTrailingToolActivity,
  getWorkingActivityLabel,
} from "./working-activity";

const getWorkingActivity = (messages: SessionMessage[], startedAt?: number, trailingTools?: { running: boolean }) =>
  getWorkingActivityLabel(getLatestWorkingOutput(messages, startedAt), trailingTools);

const assistant = (id: string, ...parts: SessionMessage["parts"]): SessionMessage => ({ id, role: "assistant", parts });
const user: SessionMessage = { id: "user", role: "user", parts: [{ type: "text", text: "Run the timer." }] };
const timer = assistant("timer", { type: "tool", tool: "clock.sleep", status: "pending" });
const output = assistant("output", { type: "text", text: "I started the timer." });

test("shows thinking before any output and after a tool finishes", () => {
  expect(getWorkingActivity([])).toBe("Thinking…");
  expect(getWorkingActivity([user, assistant("reasoning", { type: "reasoning", text: "" })])).toBe("Thinking…");
  expect(
    getWorkingActivity([
      user,
      output,
      assistant("completed", { type: "tool", tool: "clock.sleep", status: "completed" }),
    ]),
  ).toBe("Thinking…");
});

test("shows responding when text follows a tool in the current turn", () => {
  expect(getWorkingActivity([user, timer, output])).toBe("Responding…");
  expect(getWorkingActivity([user, output])).toBe("Responding…");
  expect(getWorkingActivity([timer, user])).toBe("Thinking…");
  expect(getWorkingActivity([{ ...timer, createdAt: 100 }], 200)).toBe("Thinking…");
});

test("places activity on the trailing tool group, and leaves earlier groups alone", () => {
  const turn = (messages: SessionMessage[]) => buildChatTranscript(messages, true).rows;
  expect(getTrailingToolActivity(turn([user, timer]))?.rowKey).toBe(turn([user, timer]).at(-1)?.key);
  expect(getTrailingToolActivity(turn([user, timer, output]))).toBeUndefined();
  expect(getTrailingToolActivity(turn([timer, user]))).toBeUndefined();
  expect(getTrailingToolActivity(turn([user, { ...timer, createdAt: 100 }]), 200)).toBeUndefined();
});

test.each(["unsent", "pending"] as const)("a %s follow-up does not become the active turn boundary", (delivery) => {
  const followUp: SessionMessage = { ...user, id: "follow-up", delivery };
  expect(getWorkingActivity([user, output, followUp])).toBe("Responding…");
  const rows = buildChatTranscript([user, timer, followUp], true).rows;
  // The tool the agent is still running keeps its spinner above input it has not read yet.
  expect(getTrailingToolActivity(rows)).toEqual({ rowKey: rows.at(-2)!.key, running: true });
  // Once the agent reads the input, a new turn starts.
  const read = buildChatTranscript([user, timer, { ...followUp, delivery: undefined }], true).rows;
  expect(getTrailingToolActivity(read)).toBeUndefined();
});

test("workspace activity follows a command that is still running in the trailing group", () => {
  const completed = assistant("completed", { type: "tool", tool: "shell", status: "completed" });
  const messages = [user, timer, completed];
  const trailingTools = getTrailingToolActivity(buildChatTranscript(messages, true).rows);
  expect(trailingTools?.running).toBe(true);
  expect(getWorkingActivity(messages, undefined, trailingTools)).toBe("Running tools…");
});

test("uses a current command even if its projected row inherited an older timestamp", () => {
  const reasoning = { ...assistant("reasoning", { type: "reasoning", text: "Earlier reasoning" }), createdAt: 100 };
  const rows = buildChatTranscript([user, reasoning, { ...timer, createdAt: 201 }], true).rows;
  expect(getTrailingToolActivity(rows, 200, timer.parts[0])?.running).toBe(true);
});

test("observes changed output in an older message without mistaking rebuilt history for new output", () => {
  const older = { ...output, createdAt: 100 };
  const initial = advanceWorkingOutput(undefined, [user, older]);
  const rebuilt = { ...older, parts: [{ type: "text" as const, text: "I started the timer." }] };
  const same = advanceWorkingOutput(initial, [user, rebuilt], 200);
  expect(getLatestWorkingOutput(same.messages, 200, same.updated)).toBeUndefined();

  const updated = { ...rebuilt, parts: [{ type: "text" as const, text: "The timer is finished." }] };
  const current = advanceWorkingOutput(same, [user, updated], 200);
  expect(getWorkingActivityLabel(getLatestWorkingOutput(current.messages, 200, current.updated))).toBe("Responding…");

  const oldTool = { ...timer, createdAt: 100 };
  const before = advanceWorkingOutput(undefined, [user, oldTool]);
  const running = { ...oldTool, parts: [{ type: "tool" as const, tool: "clock.sleep", status: "running" as const }] };
  const after = advanceWorkingOutput(before, [user, running], 200);
  const latestOutput = getLatestWorkingOutput(after.messages, 200, after.updated);
  expect(getTrailingToolActivity(buildChatTranscript([user, running], true).rows, 200, latestOutput)?.running).toBe(
    true,
  );
});

test("notices updated input and structured output even when an older command was already running", () => {
  const runningCommand = (command: string, stdout: string) => ({
    ...assistant("shell", {
      type: "tool",
      tool: "shell",
      status: "running",
      state: { input: { command }, output: { stdout } },
    }),
    createdAt: 100,
  });
  const original = runningCommand("echo start", "start");
  const previous = advanceWorkingOutput(undefined, [user, original]);
  const rebuilt = advanceWorkingOutput(previous, [user, runningCommand("echo start", "start")], 200);
  expect(getLatestWorkingOutput(rebuilt.messages, 200, rebuilt.updated)).toBeUndefined();

  for (const changed of [runningCommand("echo progress", "start"), runningCommand("echo start", "progress")]) {
    const current = advanceWorkingOutput(rebuilt, [user, changed], 200);
    expect(getLatestWorkingOutput(current.messages, 200, current.updated)).toBe(changed.parts[0]);
  }
});
