import { expect, test } from "bun:test";
import { chatRendererActionSchema, chatRendererEventSchema } from "./chat-renderer";

test("queue moves preserve optional drop placement and the legacy direction", () => {
  const action = {
    type: "queue" as const,
    operation: "move" as const,
    item: { id: "source", prompt: "First", position: 0, revision: "first-revision" },
    target: { id: "target", prompt: "Second", position: 1, revision: "second-revision" },
    direction: "down" as const,
    steps: 1,
    values: {},
    attachments: [],
  };

  expect(chatRendererActionSchema.parse(action)).toEqual(action);
  for (const placement of ["before", "after"] as const) {
    const placed = { ...action, placement };
    expect(chatRendererActionSchema.parse(placed)).toEqual(placed);
  }
  expect(chatRendererActionSchema.safeParse({ ...action, placement: "middle" }).success).toBe(false);
});

test("message patches require a value matching the target and operation", () => {
  const message = { id: "m", role: "assistant", parts: [{ type: "text", text: "Hi" }] };
  const valid = (patch: unknown) => chatRendererEventSchema.safeParse({ revision: 0, patch }).success;
  expect(valid({ op: "replace", path: "/messages", value: [message] })).toBe(true);
  expect(valid({ op: "add", path: "/messages/0", value: message })).toBe(true);
  expect(valid({ op: "remove", path: "/messages/0" })).toBe(true);
  expect(valid({ op: "replace", path: "/messages", value: message })).toBe(false);
  expect(valid({ op: "replace", path: "/messages/0", value: [message] })).toBe(false);
  expect(valid({ op: "add", path: "/messages/0" })).toBe(false);
  expect(valid({ op: "remove", path: "/messages" })).toBe(false);
});
