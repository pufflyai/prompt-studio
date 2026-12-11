import { describe, expect, test } from "bun:test";
import { createRuntimeLoginUrl } from "./runtime-session";

describe("runtime browser login", () => {
  test("asks the runtime for a single-use login link with the token in a header", async () => {
    const calls: string[] = [];
    const fetchFn = async (input: string, init: RequestInit) => {
      calls.push(`${init.method} ${input} ${new Headers(init.headers).get("authorization")}`);
      return Response.json({ url: "http://127.0.0.1:43127/#browser-login=one-time" });
    };

    const url = await createRuntimeLoginUrl(fetchFn, { origin: "http://127.0.0.1:43127", token: "runtime-secret" });

    expect(url).toBe("http://127.0.0.1:43127/#browser-login=one-time");
    expect(calls).toEqual(["POST http://127.0.0.1:43127/runtime/browser-login Bearer runtime-secret"]);
  });

  test("fails when the runtime refuses the login link", async () => {
    const fetchFn = async () => Response.json({ error: "Unauthorized" }, { status: 401 });

    await expect(
      createRuntimeLoginUrl(fetchFn, { origin: "http://127.0.0.1:43127", token: "runtime-secret" }),
    ).rejects.toThrow("status 401");
  });
});

test("the native shell uses its separate owner bootstrap without exposing it in the URL", async () => {
  let headers = new Headers();
  const url = await createRuntimeLoginUrl(
    async (_url, init) => {
      headers = new Headers(init.headers);
      return Response.json({ url: "http://127.0.0.1:43127/#browser-login=owner-code" });
    },
    { origin: "http://127.0.0.1:43127", token: "api-token", browserOwnerToken: "native-bootstrap" },
  );
  expect(headers.get("authorization")).toBe("Bearer api-token");
  expect(headers.get("x-pstdio-owner-bootstrap")).toBe("native-bootstrap");
  expect(url).not.toContain("native-bootstrap");
});
