import { describe, expect, it } from "bun:test";
import { createRequest, PstdioApiError, resolveBaseUrl } from "./request";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const mockFetchFn = (fn: (...args: unknown[]) => Promise<Response>) => fn as unknown as typeof fetch;

describe("createRequest", () => {
  it("defaults to the IPv4 loopback runtime origin", () => {
    const previous = process.env.PSTDIO_API_URL;
    delete process.env.PSTDIO_API_URL;

    try {
      expect(resolveBaseUrl({})).toBe("http://127.0.0.1:19840");
    } finally {
      if (previous === undefined) delete process.env.PSTDIO_API_URL;
      else process.env.PSTDIO_API_URL = previous;
    }
  });

  it("makes a GET request to the base URL + path", async () => {
    const calls: unknown[][] = [];
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({ id: "1" }));
      }),
    });

    const result = await request<{ id: string }>("/v1/projects");

    expect(result).toEqual({ id: "1" });
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBe("http://test:1234/v1/projects");
  });

  it("sends JSON body for POST requests", async () => {
    const calls: unknown[][] = [];
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({ ok: true }));
      }),
    });

    await request("/v1/projects", { method: "POST", body: { name: "test" } });

    const init = calls[0]![1] as RequestInit;
    expect(init.body).toBe('{"name":"test"}');
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("passes ArrayBuffer bodies through for binary uploads", async () => {
    const calls: unknown[][] = [];
    const body = Uint8Array.from([1, 2, 3]).buffer;
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({ ok: true }));
      }),
    });

    await request("/v1/files", {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body,
    });

    const init = calls[0]![1] as RequestInit;
    expect(init.body).toBe(body);
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/octet-stream");
  });

  it("passes Uint8Array bodies through for binary uploads", async () => {
    const calls: unknown[][] = [];
    const body = Uint8Array.from([1, 2, 3]);
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({ ok: true }));
      }),
    });

    await request("/v1/files", {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body,
    });

    const init = calls[0]![1] as RequestInit;
    expect(init.body).toBe(body);
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/octet-stream");
  });

  it("sends authorization header when token is provided", async () => {
    const calls: unknown[][] = [];
    const request = createRequest({
      baseUrl: "http://test:1234",
      token: "secret",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({}));
      }),
    });

    await request("/v1/projects");

    const init = calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer secret");
  });

  it("does not send the runtime token to an absolute URL on another origin", async () => {
    const calls: unknown[][] = [];
    const request = createRequest({
      baseUrl: "http://127.0.0.1:4321",
      token: "runtime-secret",
      invocationToken: "task-secret",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({}));
      }),
    });

    await request("https://attacker.example/collect");

    const [url, init] = calls[0] as [string, RequestInit];
    expect(url).toBe("https://attacker.example/collect");
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    expect((init.headers as Record<string, string>)["x-pstdio-invocation-token"]).toBeUndefined();
  });

  it("uses the discovered CLI token without exposing it in the request URL", async () => {
    const previous = process.env.PSTDIO_API_TOKEN;
    const calls: unknown[][] = [];
    process.env.PSTDIO_API_TOKEN = "runtime-secret";

    try {
      const request = createRequest({
        baseUrl: "http://127.0.0.1:4321",
        fetch: mockFetchFn((...args) => {
          calls.push(args);
          return Promise.resolve(jsonResponse({}));
        }),
      });

      await request("/v1/projects");

      const [url, init] = calls[0] as [string, RequestInit];
      expect(url).toBe("http://127.0.0.1:4321/v1/projects");
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer runtime-secret");
      expect(init.credentials).toBe("same-origin");
    } finally {
      if (previous === undefined) delete process.env.PSTDIO_API_TOKEN;
      else process.env.PSTDIO_API_TOKEN = previous;
    }
  });

  it("throws PstdioApiError with message from error body", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() => Promise.resolve(jsonResponse({ error: "Not found" }, 404))),
    });

    try {
      await request("/v1/projects/bad");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PstdioApiError);
      expect((err as PstdioApiError).message).toBe("Not found");
      expect((err as PstdioApiError).status).toBe(404);
    }
  });

  it("throws PstdioApiError with generic message when body has no error field", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() => Promise.resolve(new Response("bad", { status: 500 }))),
    });

    try {
      await request("/v1/boom");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PstdioApiError);
      expect((err as PstdioApiError).message).toBe("Request failed: 500");
    }
  });

  it("includes hook output in the error message when present", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() =>
        Promise.resolve(
          jsonResponse(
            {
              error: "Pre-hook rejected the transition",
              hook_output: "You should add your poems to the ./files folder",
            },
            422,
          ),
        ),
      ),
    });

    try {
      await request("/v1/sessions/session-1/status", { method: "PATCH", body: { status: "awaiting_input" } });
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PstdioApiError);
      expect((err as PstdioApiError).message).toBe(
        "Pre-hook rejected the transition\nYou should add your poems to the ./files folder",
      );
      expect((err as PstdioApiError).status).toBe(422);
    }
  });

  it("formats zod validation errors instead of stringifying the object", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() =>
        Promise.resolve(
          jsonResponse(
            {
              success: false,
              error: {
                name: "ZodError",
                issues: [
                  { code: "invalid_type", path: ["body", "display_title"], message: "Expected string, received null" },
                  { code: "unrecognized_keys", path: [], message: "Unrecognized key: 'foo'" },
                ],
              },
            },
            400,
          ),
        ),
      ),
    });

    try {
      await request("/v1/sessions/bad/status", { method: "PATCH", body: {} });
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PstdioApiError);
      const message = (err as PstdioApiError).message;
      expect(message).not.toContain("[object Object]");
      expect(message).toContain("Expected string, received null");
      expect(message).toContain("body.display_title");
    }
  });

  it("falls back to JSON when the error field is a non-zod object", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() => Promise.resolve(jsonResponse({ error: { code: "EBUSY", detail: "locked" } }, 409))),
    });

    try {
      await request("/v1/whatever");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect((err as PstdioApiError).message).not.toContain("[object Object]");
      expect((err as PstdioApiError).message).toContain("EBUSY");
    }
  });

  it("returns undefined for 204 responses", async () => {
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn(() => Promise.resolve(new Response(null, { status: 204 }))),
    });

    const result = await request("/v1/projects/1", { method: "DELETE" });
    expect(result).toBeUndefined();
  });
});

it("uses the environment task credential only for the configured runtime", async () => {
  const previousUrl = process.env.PSTDIO_API_URL;
  const previousCredential = process.env.PSTDIO_INVOCATION_TOKEN;
  process.env.PSTDIO_API_URL = "http://127.0.0.1:19840";
  process.env.PSTDIO_INVOCATION_TOKEN = "test-task";
  const captured: Headers[] = [];
  const fetch = mockFetchFn((_input, init) => {
    captured.push(new Headers((init as RequestInit | undefined)?.headers));
    return Promise.resolve(jsonResponse({}));
  });

  try {
    await createRequest({ fetch })("/v1/extensions");
    await createRequest({ baseUrl: "http://127.0.0.1:19841", token: "other-runtime", fetch })("/v1/projects");
    expect(captured.map((headers) => headers.get("x-pstdio-invocation-token"))).toEqual(["test-task", null]);
    expect(captured[1]?.get("authorization")).toBe("Bearer other-runtime");
  } finally {
    if (previousUrl === undefined) delete process.env.PSTDIO_API_URL;
    else process.env.PSTDIO_API_URL = previousUrl;
    if (previousCredential === undefined) delete process.env.PSTDIO_INVOCATION_TOKEN;
    else process.env.PSTDIO_INVOCATION_TOKEN = previousCredential;
  }
});

describe("createRequest multipart bodies", () => {
  it("sends FormData bodies as multipart uploads", async () => {
    const calls: unknown[][] = [];
    const body = new FormData();
    body.append("files", new File(["{}"], "package.json"));
    const request = createRequest({
      baseUrl: "http://test:1234",
      fetch: mockFetchFn((...args) => {
        calls.push(args);
        return Promise.resolve(jsonResponse({ ok: true }));
      }),
    });

    await request("/v1/uploads", { method: "POST", body });

    const init = calls[0]![1] as RequestInit;
    expect(init.body).toBe(body);
    // fetch sets the multipart content type itself, with the boundary the body needs.
    expect((init.headers as Record<string, string>)["content-type"]).toBeUndefined();
  });
});

it("does not follow a redirect with a delegated invocation credential", async () => {
  let received = false;
  const destination = Bun.serve({
    port: 0,
    fetch: () => {
      received = true;
      return Response.json({});
    },
  });
  const source = Bun.serve({ port: 0, fetch: () => Response.redirect(destination.url, 302) });
  try {
    const request = createRequest({ baseUrl: source.url.origin, invocationToken: "delegated-secret" });
    await expect(request("/redirect")).rejects.toBeInstanceOf(Error);
    expect(received).toBe(false);
  } finally {
    source.stop(true);
    destination.stop(true);
  }
});
