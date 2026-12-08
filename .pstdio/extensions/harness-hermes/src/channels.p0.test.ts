import { afterEach, expect, spyOn, test } from "bun:test";
import { appendFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishChannelInbox } from "./channel-inbox";
import { profileHome, removeSlackChannel, saveSlackChannel, updateEnvFile } from "./channels";

import { ensureProfile } from "./profile";

const home = await mkdtemp(join(tmpdir(), "pstdio-supervisor-slack-"));
const profile = "project-profile";
const envPath = join(profileHome(profile, home), ".env");
const fetchMock = spyOn(globalThis, "fetch");
afterEach(async () => {
  fetchMock.mockRestore();
  await rm(home, { force: true, recursive: true });
});

test("connects a Slack profile only after verifying credentials and preparing its project context", async () => {
  const calls: string[] = [];
  fetchMock.mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        calls.push(new URL(String(input)).pathname);
        return Response.json({ ok: true, team: "Test workspace", user: "supervisor" });
      },
      { preconnect: fetch.preconnect },
    ),
  );
  const input = { botToken: "xoxb-fixture", appToken: "xapp-fixture", allowedUsers: "U04ABC123", homeChannel: "" };
  await expect(
    saveSlackChannel(profile, input, {
      home,
      beforeSave: () => Promise.reject(new Error("No project workspace")),
    }),
  ).rejects.toThrow("No project workspace");
  expect(await Bun.file(envPath).exists()).toBe(false);

  await updateEnvFile(envPath, { API_SERVER_KEY: "fixture" });
  await Bun.write(
    envPath,
    `${await readFile(envPath, "utf8")}SLACK_ALLOWED_USERS=UOLDABC1\nSLACK_ALLOWED_USERS=UOLDABC2\n`,
  );
  await saveSlackChannel(profile, input, { home });
  expect(calls).toEqual([
    "/api/auth.test",
    "/api/apps.connections.open",
    "/api/auth.test",
    "/api/apps.connections.open",
  ]);
  expect((await readFile(envPath, "utf8")).trim().replace(/\n+/g, "\n")).toBe(
    "API_SERVER_KEY=fixture\nSLACK_ALLOWED_USERS=U04ABC123\nSLACK_BOT_TOKEN=xoxb-fixture\nSLACK_APP_TOKEN=xapp-fixture",
  );
  await removeSlackChannel(profile, home);
  expect((await readFile(envPath, "utf8")).trim().replace(/\n+/g, "\n")).toBe("API_SERVER_KEY=fixture");
});

test("retries an unacknowledged inbox exchange and distinguishes turns recorded in the same second", async () => {
  const inbox = join(profileHome(profile, home), "pstdio", "channel-inbox.jsonl.pending");
  await mkdir(inbox, { recursive: true });
  const record = JSON.stringify({
    platform: "slack",
    session_id: "session",
    at: "2026-12-08T10:00:00Z",
    user_id: "U04ABC123",
    message: "[Sam | Slack user <@U04ABC123>] What is next?",
  });
  await Bun.write(join(inbox, "turn-1.json"), record);
  await Bun.write(join(inbox, "turn-2.json"), record);
  const attempts: Array<{ id: string; userName: string }> = [];
  await expect(
    publishChannelInbox(
      profile,
      async ({ id, userName }) => {
        attempts.push({ id, userName });
        if (id === "turn-2") throw new Error("Activity temporarily unavailable");
      },
      home,
    ),
  ).rejects.toThrow("Activity temporarily unavailable");
  expect(
    await publishChannelInbox(
      profile,
      async ({ id, userName }) => {
        attempts.push({ id, userName });
      },
      home,
    ),
  ).toBe(1);
  expect(attempts).toEqual([
    { id: "turn-1", userName: "Sam" },
    { id: "turn-2", userName: "Sam" },
    { id: "turn-2", userName: "Sam" },
  ]);
  expect(await publishChannelInbox(profile, async () => {}, home)).toBe(0);
});

test("preparing a Slack project creates a profile without copying the operator's data", async () => {
  const commands: string[][] = [];
  await ensureProfile(
    profile,
    (args) => {
      commands.push(args);
      return { exited: Promise.resolve({ code: 0 }), diagnostics: () => "" };
    },
    home,
  );
  expect(commands).toEqual([["profile", "create", profile, "--no-alias"]]);
});

test("keeps exchanges written by the old mirror hook when switching to the repo-local extension", async () => {
  const legacyInbox = join(profileHome(profile, home), "pstdio", "channel-inbox.jsonl");
  const writeExchange = (message: string) => Bun.write(legacyInbox, `${JSON.stringify({ message })}\n`);
  await writeExchange("before upgrade");
  const attempts: Array<{ id: string; message: string }> = [];
  await expect(
    publishChannelInbox(
      profile,
      async ({ id, message }) => {
        attempts.push({ id, message });
        throw new Error("Activity temporarily unavailable");
      },
      home,
    ),
  ).rejects.toThrow("Activity temporarily unavailable");
  await appendFile(legacyInbox, `invalid record\n${JSON.stringify({ message: "old hook still running" })}\n`);
  expect(
    await publishChannelInbox(
      profile,
      async ({ id, message }) => {
        attempts.push({ id, message });
      },
      home,
    ),
  ).toBe(2);
  expect(attempts.filter(({ message }) => message === "before upgrade").map(({ id }) => id)).toEqual([
    attempts[0]!.id,
    attempts[0]!.id,
  ]);
  expect(attempts.filter(({ message }) => message === "old hook still running")).toHaveLength(1);
});

test("waits for the old gateway to finish writing a legacy line", async () => {
  const legacyInbox = join(profileHome(profile, home), "pstdio", "channel-inbox.jsonl");
  const record = JSON.stringify({ message: "A partial write" });
  await Bun.write(legacyInbox, record.slice(0, 9));
  const messages: string[] = [];
  const publish = async ({ message }: { message: string }) => {
    messages.push(message);
  };
  expect(await publishChannelInbox(profile, publish, home)).toBe(0);
  await appendFile(legacyInbox, `${record.slice(9)}\n`);
  expect(await publishChannelInbox(profile, publish, home)).toBe(1);
  expect(await publishChannelInbox(profile, publish, home)).toBe(0);
  expect(messages).toEqual(["A partial write"]);
});
