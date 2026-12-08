import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profileHome, removeSlackChannel, saveSlackChannel, updateEnvFile } from "./channels";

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
