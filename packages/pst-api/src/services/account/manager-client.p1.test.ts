import { expect, test } from "bun:test";
import { readSignInProviders } from "./manager-client";

test("discovery preserves legacy defaults only for recognized responses and existing addresses", async () => {
  let body: unknown;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => (body ? Response.json(body) : new Response(null, { status: 404 })),
  });
  const read = (legacy = true) => readSignInProviders(server.url.origin, undefined, legacy);
  try {
    expect(await read()).toEqual(["google"]);
    await expect(read(false)).rejects.toThrow();
    body = { microsoft: true };
    expect(await read()).toEqual(["google", "microsoft"]);
    body = { google: false, microsoft: false, github: true };
    expect(await read()).toEqual(["github"]);
    body = { microsoft: false, github: true };
    await expect(read()).rejects.toThrow();
  } finally {
    await server.stop(true);
  }
});
