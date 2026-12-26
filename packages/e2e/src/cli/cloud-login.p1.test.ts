import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { createTempDir, runPstdioAsync } from "./helpers";

test("login forwards GitHub to the host and prints the matching browser URL", async () => {
  const root = createTempDir();
  let selection: unknown;
  const login = "https://accounts.example.test/v1/native-login?provider=github";
  const host = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/healthz") return Response.json({ ok: true });
      if (path === "/v1/account/login" && request.method === "POST") {
        selection = await request.json();
        return Response.json({ id: "owned", url: login });
      }
      if (path === "/v1/account/login/owned" && request.method === "GET") return Response.json({ status: "complete" });
      return new Response(null, { status: 404 });
    },
  });
  try {
    const output = await runPstdioAsync(["login", "--provider", "github", "--open-browser=false"], root, {
      PSTDIO_HOME: root,
      PSTDIO_API_URL: host.url.origin,
      PSTDIO_API_TOKEN: "",
    });
    expect(selection).toEqual({ provider: "github" });
    expect(output).toContain(login);
    expect(output).toContain("Logged in.");
  } finally {
    await host.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
