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

test("errors caught around a webview retain their causes and connection", () => {
  const view = { extensionId: "test.webview", id: "frame" };
  const body = clientErrorBody(new Error("render", { cause: new Error("child") }), "", view);
  expect(body.causes).toMatchObject([{ message: "child" }]);
  expect(body.connectionId).toBe(clientErrorBody(new Error("another"), "").connectionId);
});

test("the 8 KB limit never splits a multi-byte character", () => {
  const message = "x".repeat(8191);
  const body = clientErrorBody(new Error(`${message}é`), "");
  expect(body.message).toBe(message);
  expect(new TextEncoder().encode(body.stack).length).toBeLessThanOrEqual(8192);
});
