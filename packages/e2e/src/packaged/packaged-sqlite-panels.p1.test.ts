import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { packagedFixtureExtensions } from "./packaged-fixture-extensions";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();

test(
  "packaged SQLite reopens a panel letter and an unsent chat draft through the public SDK",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "pst-sqlite-panels-"));
    const home = join(root, "home");
    const folder = join(root, "folder");
    let host: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
    const post = async (path: string, data: unknown) => {
      if (!host) throw new Error("Missing packaged host");
      const response = await fetch(`${host.baseUrl}/v1/projects${path}`, {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const text = await response.text();
      expect(response.ok, text).toBe(true);
      return JSON.parse(text);
    };
    try {
      mkdirSync(home);
      mkdirSync(folder);
      const env = {
        PSTDIO_HOME: home,
        PSTDIO_LOG_PATH: join(root, "host.jsonl"),
        PSTDIO_EXPERIMENTAL_SQLITE: "1",
        PSTDIO_DB_PATH: join(home, "pstdio.db"),
        PSTDIO_DEFAULT_EXTENSIONS: await packagedFixtureExtensions(root, [], ["panels", "mode"]),
      };
      host = await startPackagedServe(root, env);
      const project = await post("", folderProjectInput({ name: "Letters" }, folder));
      const command = async (name: string, resource?: { id: string }) => {
        const { outcome } = await post(`/${project.id}/extensions/commands/test.panel-views.command.${name}/execute`, {
          params: {},
          resource,
        });
        expect(outcome).toMatchObject({ ok: true });
        return outcome.value;
      };
      const chat = async (operation: "saveDraft" | "loadDraft", draft?: unknown) => {
        const rendererId = "test.mode.view.chat";
        const renderer = {
          rendererId,
          projectId: project.id,
          modeId: "test.mode.mode.isolated",
          invocation: { placement: "visible" },
        };
        const { outcome } = await post(`/${project.id}/extensions/commands/${rendererId}.chat.${operation}/execute`, {
          params: { renderer, draftKey: "mode-draft", draftClientId: "client", draft },
        });
        expect(outcome).toMatchObject({ ok: true });
        return outcome.value;
      };
      const draft = { text: "Unsent message", attachments: [], values: { topic: "news" } };
      await chat("saveDraft", draft);
      const letter = await command("complete-letter");
      expect(letter).toMatchObject({ type: "letter", projectId: project.id });
      await stopProcess(host.child);
      host = undefined;
      host = await startPackagedServe(root, env);
      expect(await chat("loadDraft")).toEqual(draft);
      expect(await command("read-letter", letter)).toEqual(letter);
      await command("delete-letter", letter);
      expect(await command("read-letter", letter)).toBeNull();
      await stopProcess(host.child);
      host = undefined;
      const events = await Bun.file(env.PSTDIO_LOG_PATH).text();
      expect(events).toContain("runtime.shutdown.phase");
      expect(events).not.toContain("extensions.webview_build.error");
    } finally {
      if (host) await stopProcess(host.child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
