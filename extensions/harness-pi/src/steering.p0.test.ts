import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { piFixture } from "./cli.test-helpers";

const intelMac = process.platform === "darwin" && process.arch === "x64";
setDefaultTimeout(intelMac ? 30_000 : 15_000);

let fixture: Awaited<ReturnType<typeof piFixture>>;
afterEach(async () => {
  await fixture?.close();
});

const until = async (condition: () => boolean) => {
  while (!condition()) await Bun.sleep(10);
};

test("steered input joins the running turn with its delivery identity and survives recovery", async () => {
  fixture = await piFixture();
  const events = fixture.sink();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "slow tool",
    sessionId: "steer",
    cwd: fixture.root,
    model: "fixture/test",
    events,
  });
  await until(() => fixture.requests.length === 1);
  const attachment = {
    fileId: "file-1",
    fileName: "hello.txt",
    mimeType: "text/plain",
    sizeBytes: 10,
    localPath: `${fixture.root}/hello.txt`,
    url: "/files/file-1",
  };
  expect(
    await session.steer!({ deliveryId: "delivery-1", prompt: "Also greet me", attachments: [attachment] }),
  ).toEqual({ status: "accepted" });
  const steered = events.getMessages().filter((message) => message.id === "delivery-1");
  expect(steered).toHaveLength(1);
  expect(steered[0]).toMatchObject({
    role: "user",
    parts: [
      { type: "text", text: "Also greet me" },
      { type: "file", fileId: "file-1" },
    ],
  });
  expect(await session.done).toEqual({ status: "completed" });
  // One run: the steered input reached the model before the turn ended, with the attachment text.
  expect(fixture.requests).toHaveLength(2);
  expect(JSON.stringify(fixture.requests[1].messages.at(-1))).toContain("Also greet me");
  expect(JSON.stringify(fixture.requests[1].messages.at(-1))).toContain("Hello file");
  expect(events.getMessages().at(-1)).toMatchObject({ role: "assistant" });

  const nativeMessages = await fixture.harness.getMessages(fixture.context, {
    agentSessionId: session.agentSessionId!,
    cwd: fixture.root,
  });
  const recovered = await fixture.harness.recoverMessages!(fixture.context, {
    knownMessages: events.getMessages(),
    nativeMessages,
  });
  expect(recovered.kind).toBe("recovered");
  if (recovered.kind === "recovered")
    expect(recovered.messages.filter((message) => message.id === "delivery-1")).toHaveLength(1);
});

test("steering after the turn ends is rejected", async () => {
  fixture = await piFixture();
  const session = await fixture.harness.start(fixture.context, {
    prompt: "Hello",
    sessionId: "ended",
    cwd: fixture.root,
    model: "fixture/test",
    events: fixture.sink(),
  });
  expect(await session.done).toEqual({ status: "completed" });
  expect(await session.steer!({ deliveryId: "late", prompt: "Too late", attachments: [] })).toMatchObject({
    status: "rejected",
  });
});
