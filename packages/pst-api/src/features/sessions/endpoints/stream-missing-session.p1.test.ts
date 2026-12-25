import { expect } from "bun:test";
import { openSessionStream } from "../../../test-utils/session-stream";
import { testWithApp } from "../../../test-utils/test-with-app";

testWithApp("a missing session stream closes with the unknown end event", async (openApp) => {
  const handle = await openApp();
  try {
    const response = await openSessionStream(handle.app, "missing-session");
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("event: ready");
    expect(body).toContain("event: end");
    expect(body).toContain('"status":"unknown"');
  } finally {
    await handle.close();
  }
});
