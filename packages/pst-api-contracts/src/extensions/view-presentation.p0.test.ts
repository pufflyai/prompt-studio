import { expect, test } from "bun:test";
import { z } from "zod";
import { extensionRendererRecordBaseSchema } from "./renderers";

test("native presentations are describable in OpenAPI and enforce the component contract", () => {
  const schema = extensionRendererRecordBaseSchema.shape.presentation;
  expect(z.toJSONSchema(schema)).toMatchObject({
    type: "object",
    properties: { kind: { type: "string" }, layout: { type: "array" } },
  });
  const layout = [{ direction: "row" as const, children: ["editor", "header"] }];
  expect(schema.parse({ kind: "file", layout })).toEqual({ kind: "file", layout });
  expect(schema.safeParse({ kind: "chat", layout }).success).toBe(false);
});
