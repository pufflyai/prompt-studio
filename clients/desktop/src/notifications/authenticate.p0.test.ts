import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { type DesktopSignal, desktopProofInput } from "pstdio-api-contracts";
import { authenticatedSignal } from "./authenticate";

const runtime = { origin: "http://localhost", token: "fixture" };
const attest = <T extends DesktopSignal>(event: T, issuedAt = Date.now()) => {
  const mac = createHmac("sha256", runtime.token).update(desktopProofInput(event, issuedAt)).digest("hex");
  return { ...event, proof: { issuedAt, mac } };
};

test("only recent host events for the original source, content and project can reach the desktop", async () => {
  const event = {
    id: "event",
    kind: "extension" as const,
    extensionId: "test.example",
    projectId: "p",
    sourceId: "install",
    dedupeKey: "result",
    title: "Done",
    target: { type: "file", id: "f" },
  };
  const signed = attest(event);
  expect(await authenticatedSignal(signed, runtime)).toEqual(event);
  expect(await authenticatedSignal(event, runtime)).toBeUndefined();
  expect(await authenticatedSignal(attest(event, Date.now() - 30000), runtime)).toBeUndefined();
  expect(await authenticatedSignal(signed, { ...runtime, token: "other" })).toBeUndefined();
  for (const change of [{ title: "different" }, { projectId: "p2" }, { sourceId: "new" }])
    expect(await authenticatedSignal({ ...signed, ...change }, runtime)).toBeUndefined();
});

test("the native boundary checks optional names against current host rows", async () => {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (request.headers.get("authorization") !== "Bearer fixture") return new Response(null, { status: 401 });
      return Response.json(
        new URL(request.url).pathname === "/v1/projects/p"
          ? { id: "p", name: "Project" }
          : { id: "s", project_id: "p", title: "Conversation" },
      );
    },
  });
  try {
    const host = { ...runtime, origin: server.url.origin };
    const event = { id: "event", kind: "success" as const, projectId: "p", sessionId: "s" };
    const signed = attest(event);
    const names = { project: "Project", session: "Conversation" };
    expect(await authenticatedSignal({ ...signed, names }, host)).toEqual({ ...event, names });
    expect(await authenticatedSignal({ ...signed, names: { ...names, session: "untrusted" } }, host)).toEqual(event);
  } finally {
    await server.stop(true);
  }
});
