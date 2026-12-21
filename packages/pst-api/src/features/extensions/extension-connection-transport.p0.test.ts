import { describe, expect, mock, test } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import { contribution, createConnectionTestService } from "./extension-connection-service.test-fixture";
import {
  authenticatedHeaders,
  MAX_RESPONSE_BYTES,
  ResponseBodyLimitError,
  readBoundedBody,
} from "./extension-connection-transport";

describe("extension connection transport", () => {
  test("reserves authority headers for fixed endpoint requests", () => {
    const fixed = { ...contribution, baseUrl: "https://control.example.test" };
    const request = {
      method: "GET" as const,
      path: "/v1/workspaces",
      headers: {
        Host: "placeholder",
        Forwarded: "placeholder",
        "X-Forwarded-Host": "placeholder",
        Accept: "text/plain",
      },
    };
    const { headers } = authenticatedHeaders(fixed, request, "test-token");
    expect(Object.fromEntries(headers)).toEqual({ accept: "text/plain", authorization: "Bearer test-token" });
    expect(() =>
      authenticatedHeaders({ ...fixed, auth: { type: "header", headerName: "Host" } }, request, "test-token"),
    ).toThrow("reserves");
  });

  test("covers both the effective header and its normalized bare credential", () => {
    const token = {
      ...contribution,
      auth: { type: "header" as const, headerName: "X-Credential", valuePrefix: "Token " },
    };
    const { headers, credentialValues } = authenticatedHeaders(
      token,
      { method: "GET", path: "/v1/workspaces" },
      "Token sample-credential  ",
    );
    expect(headers.get("x-credential")).toBe("Token sample-credential");
    expect(credentialValues).toContain("Token sample-credential");
    expect(credentialValues).toContain("sample-credential");
  });

  test("does not treat an empty allowed path prefix as access to every path", async () => {
    const fetchFn = mock(async () => new Response("ok"));
    const service = createConnectionTestService(fetchFn as unknown as typeof fetch, {
      ...contribution,
      allowedPathPrefixes: [""],
    });

    await expectRejection(
      service.request({
        projectId: "project-1",
        extensionId: "pstdio.remote",
        connectionId: "control-plane",
        input: { method: "GET", path: "/v1/private" },
      }),
    ).toThrow("not allowed");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test("an oversized body stays a limit failure when cancelling the stream fails", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_RESPONSE_BYTES + 1));
      },
      cancel() {
        throw new Error("Connection reset");
      },
    });
    await expect(readBoundedBody(body)).rejects.toBeInstanceOf(ResponseBodyLimitError);
  });

  test("cancels a chunked response as soon as it exceeds the byte limit", async () => {
    const chunks = [new Uint8Array(4 * 1024 * 1024), new Uint8Array(2 * 1024 * 1024)];
    const cancel = mock(async () => {});
    const responseBody = {
      getReader: () => ({
        read: async () => {
          const value = chunks.shift();
          return value ? { done: false as const, value } : { done: true as const, value: undefined };
        },
        cancel,
      }),
    } as unknown as ReadableStream<Uint8Array>;
    const service = createConnectionTestService((async () => ({
      status: 200,
      headers: new Headers(),
      body: responseBody,
    })) as unknown as typeof fetch);

    await expectRejection(
      service.request({
        projectId: "project-1",
        extensionId: "pstdio.remote",
        connectionId: "control-plane",
        input: { method: "GET", path: "/v1/workspaces/remote-1" },
      }),
    ).toThrow("too large");
    expect(cancel).toHaveBeenCalled();
  });

  test("rejects a credential reflected in a different header or buffered body", async () => {
    const inputs = [
      new Response("ok", { headers: { "x-reflected-credential": "credential-canary" } }),
      Response.json({ reflected: "credential-canary" }),
      new Response('{"reflected":"credential\\u002dcanary"}', {
        headers: { "content-type": "application/json" },
      }),
      new Response("prefix credential-canary suffix"),
    ];

    for (const upstream of inputs) {
      const service = createConnectionTestService((async () => upstream) as unknown as typeof fetch);
      await expectRejection(
        service.request({
          projectId: "project-1",
          extensionId: "pstdio.remote",
          connectionId: "control-plane",
          input: { method: "GET", path: "/v1/workspaces/remote-1" },
        }),
      ).toThrow("reflected");
    }
  });

  test("rejects a credential reflected across streaming chunk boundaries", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode("prefix credential-"));
        controller.enqueue(encoder.encode("canary suffix"));
        controller.close();
      },
    });
    const service = createConnectionTestService((async () => new Response(body)) as unknown as typeof fetch, {
      ...contribution,
      supportsStreaming: true,
    });

    const consume = async () => {
      for await (const _event of service.stream({
        projectId: "project-1",
        extensionId: "pstdio.remote",
        connectionId: "control-plane",
        input: { method: "GET", path: "/v1/workspaces/remote-1" },
      })) {
        // Consume every event so a reflected secret cannot hide in a later chunk.
      }
    };

    await expectRejection(consume()).toThrow("reflected");
  });

  test("rejects a JSON-escaped credential in a streaming response", async () => {
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"reflected":"credential\\u'));
        controller.enqueue(encoder.encode('002dcanary"}'));
        controller.close();
      },
    });
    const service = createConnectionTestService(
      (async () => new Response(body, { headers: { "content-type": "application/json" } })) as unknown as typeof fetch,
      {
        ...contribution,
        supportsStreaming: true,
      },
    );
    const decoder = new TextDecoder();
    let exposed = "";

    const consume = async () => {
      for await (const event of service.stream({
        projectId: "project-1",
        extensionId: "pstdio.remote",
        connectionId: "control-plane",
        input: { method: "GET", path: "/v1/workspaces/remote-1" },
      })) {
        if (event.type === "data") exposed += decoder.decode(event.data, { stream: true });
      }
    };

    await expectRejection(consume()).toThrow("reflected");
    exposed += decoder.decode();
    expect(exposed).not.toContain("credential\\u002dcanary");
  });

  test("cancels the upstream body when a stream consumer stops early", async () => {
    const cancel = mock(async () => {});
    const responseBody = { cancel } as unknown as ReadableStream<Uint8Array>;
    const service = createConnectionTestService(
      (async () => ({ status: 200, headers: new Headers(), body: responseBody })) as unknown as typeof fetch,
      { ...contribution, supportsStreaming: true },
    );
    const iterator = service
      .stream({
        projectId: "project-1",
        extensionId: "pstdio.remote",
        connectionId: "control-plane",
        input: { method: "GET", path: "/v1/workspaces/remote-1" },
      })
      [Symbol.asyncIterator]();

    expect(await iterator.next()).toMatchObject({ value: { type: "response" }, done: false });
    await iterator.return?.();

    expect(cancel).toHaveBeenCalled();
  });
});
