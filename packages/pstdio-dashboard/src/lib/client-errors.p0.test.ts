import { expect, test } from "bun:test";
import { clientErrorBody } from "./client-errors";

test("webview reports take identity from the frame and remove the browser credential", () => {
  const body = clientErrorBody(
    { extensionId: "other", viewId: "forged", message: "failed key-value", causes: [{ message: "reason key-value" }] },
    "key-value",
    { extensionId: "real", id: "frame" },
  );
  expect(body).toMatchObject({
    source: "webview",
    extensionId: "real",
    viewId: "frame",
    causes: [{ message: "reason [Redacted]" }],
  });
  expect(JSON.stringify(body)).not.toContain("key-value");
});
