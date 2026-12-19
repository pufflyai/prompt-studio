import { expect, test } from "bun:test";
import type { SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { finalSlackText, planReplySegments, reconcileReplySegments } from "./reply-segments";

test("the same request and text get the same bounded segment identities across restarts", () => {
  const text = `${"😀".repeat(1550)}\n\n${"b".repeat(3300)}`;
  const plan = planReplySegments("thread", "request-a", text);
  expect(plan.map((item) => item.text).join("")).toBe(text);
  expect(
    plan.every(
      (part) => part.text.length <= 3000 && part.text === new TextDecoder().decode(new TextEncoder().encode(part.text)),
    ),
  ).toBe(true);
  expect(planReplySegments("thread", "request-a", text)).toEqual(plan);
  expect(planReplySegments("thread", "request-b", text).map(({ id }) => id)).not.toEqual(plan.map(({ id }) => id));
});

test("reconciliation skips confirmed segments, resumes in order and pauses at an uncertain result", async () => {
  const plan = planReplySegments("thread", "request-a", "a".repeat(7000));
  const outcomes = new Map([
    [plan[0]!.id, "delivered"],
    [plan[1]!.id, "uncertain"],
  ] as const);
  const attempts: string[] = [];
  const result = () =>
    reconcileReplySegments(plan, {
      async read(id) {
        return outcomes.get(id);
      },
      async send(part) {
        attempts.push(part.id);
        return "delivered";
      },
    });
  expect(await result()).toBe("uncertain");
  expect(attempts).toEqual([]);
  outcomes.set(plan[1]!.id, "delivered");
  expect(await result()).toBe("delivered");
  expect(attempts).toEqual([plan[2]!.id]);
});

test("blank multipart segments are skipped with the original delivery IDs for visible parts", () => {
  const leading = "a".repeat(3000);
  const baseline = planReplySegments("thread", "request-a", `${leading}${"b".repeat(3000)}c`);
  const actual = planReplySegments("thread", "request-a", `${leading}${" ".repeat(3000)}c`);
  expect(actual).toEqual([baseline[0]!, baseline[2]!]);
});

test("a final text cut at the limit ends with a marker and never splits a character", () => {
  const receipt = { assistantMessageIds: ["answer"] } as SessionSubmissionReceipt;
  const answer = (text: string) => [
    { id: "answer", role: "assistant" as const, parts: [{ type: "text" as const, text }] },
  ];
  const cut = finalSlackText(receipt, answer(`${"a".repeat(9)}😀😀`), 11);
  expect(cut).toBe(`${"a".repeat(9)}…`);
  expect(finalSlackText(receipt, answer("a".repeat(20)), 10)).toBe(`${"a".repeat(9)}…`);
  expect(finalSlackText(receipt, answer("a".repeat(10)), 10)).toBe("a".repeat(10));
});

test("a final text whose first part exactly fills the limit still marks the cut", () => {
  const receipt = { assistantMessageIds: ["answer"] } as SessionSubmissionReceipt;
  const parts = [
    { type: "text" as const, text: "a".repeat(10) },
    { type: "text" as const, text: "b" },
  ];
  expect(finalSlackText(receipt, [{ id: "answer", role: "assistant", parts }], 10)).toBe(`${"a".repeat(9)}…`);
});
