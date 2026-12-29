import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { fakeHarnessId } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { desktopProject, switchDesktopProject } from "./helpers/desktop-project";

// A session with a live host question, independent of the shared benchmark harness.
const questionHarness = () => {
  const upload = new FormData();
  upload.append("kind", "upload");
  upload.append("folderName", "waiting-agent");
  const manifest = {
    name: "waiting-agent",
    publisher: "e2e",
    version: "1.0.0",
    type: "module",
    main: "./extension.ts",
    engines: { pstdio: `^${EXTENSION_API_VERSION}` },
  };
  upload.append("files", new File([JSON.stringify(manifest)], "package.json"));
  const source = `
    export default { harnesses: [{
      id: "worker", ref: { kind: "harness", id: "worker" }, label: "Worker", capabilities: () => [],
      start(_ctx, input) {
        const questions = [{ id: "language", type: "single_choice", question: "Which language?",
          options: ["TypeScript", "Python"], required: true }];
        const part = { type: "tool", tool: "question", callId: "language", status: "pending", state: { input: { questions } } };
        input.events.push({ op: "add", path: "/messages/0", value: { id: "ask", role: "assistant", parts: [part] } });
        const done = input.questions.ask({ id: "language", toolUseId: "language", questions })
          .then(() => ({ status: "completed" }), () => ({ status: "cancelled" }));
        return { agentSessionId: "question", done, stop() {} };
      },
      resume() { throw new Error("Unexpected resume"); }, getMessages() { return []; },
      recoverMessages(_ctx, input) { return { kind: "recovered", messages: input.knownMessages }; }
    }] };`;
  upload.append("files", new File([source], "extension.ts"));
  return upload;
};

// A real waiting request must survive live sync and switch to the right project
// without losing the draft in the foreground project. Only Electron is simulated.
test("opens a waiting question from another project and preserves the draft", async ({ page, request }) => {
  const createProject = async (name: string) => {
    const response = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name, agents: [fakeHarnessId] }),
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).id as string;
  };
  const first = await createProject("Draft project");
  const second = await createProject("Waiting project");
  const installed = await request.post(`${uiOrigin}/v1/projects/${second}/extensions/install`, {
    multipart: questionHarness(),
  });
  expect(installed.ok(), await installed.text()).toBe(true);
  const start = async (projectId: string, prompt: string, agent: string = fakeHarnessId) => {
    const response = await request.post(`${uiOrigin}/v1/sessions`, {
      data: { project_id: projectId, title: "Conversation", prompt, agent },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).id as string;
  };
  const session = await start(first, "Draft here");
  await page.addInitScript(
    (projectIds) => {
      if (window.top !== window) return;
      let open: ((signal: unknown, token: string) => void) | undefined;
      const values: Record<string, string> = {
        "onboarding-complete": "true",
        "dashboard-wb2:selected-project:global": projectIds[0]!,
      };
      Object.assign(window, {
        promptStudioDesktop: {
          getAppInfo: async () => ({ platform: "linux" }),
          getProjectTabs: async () => ({ projectIds }),
          setProjectTabs: async () => {},
          getWorkbenchState: async () => ({ values }),
          setWorkbenchItem: async (key: string, value: string) => {
            values[key] = value;
          },
          notifications: {
            onOpen: (listener: typeof open) => {
              open = listener;
              return () => {
                open = undefined;
              };
            },
            submit: async (
              signal: { kind: string; sessionId: string; phase: string },
              visible: () => boolean | undefined,
            ) => {
              if (visible() !== false || signal.kind !== "question" || signal.phase !== "confirm") return;
              document.body.dataset.alert = signal.sessionId;
              window.addEventListener("fixture-click", () => open?.(signal, "token"), { once: true });
            },
            activate: async (token: string) => token === "token",
          },
        },
      });
    },
    [first, second],
  );
  await page.goto(
    `/projects/${first}/session?resource=${encodeURIComponent(`pstdio://extension-resource/session/${session}`)}`,
  );
  const editor = page
    .locator('[data-workbench-panel="main"] [data-testid="content-editable"][contenteditable="true"]:visible')
    .last();
  await editor.fill("Keep my draft");
  const waiting = await start(second, "Ask me", "e2e.waiting-agent.harness.worker");
  await expect(page.locator("body")).toHaveAttribute("data-alert", waiting, { timeout: 20000 });
  await page.evaluate(() => window.dispatchEvent(new Event("fixture-click")));
  await expect(desktopProject(page, "Waiting project")).toBeVisible();
  await expect(page.getByRole("radio", { name: "TypeScript" })).toBeVisible();
  await switchDesktopProject(page, "Draft project");
  await expect(desktopProject(page, "Draft project")).toBeVisible();
  await expect(editor).toHaveText("Keep my draft");
});
