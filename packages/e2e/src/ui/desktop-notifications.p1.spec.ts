import { folderProjectInput } from "../helpers/folder-project";
import { fakeHarnessId } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

// A real waiting request must survive live sync and switch the right desktop tab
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
  const start = async (projectId: string, prompt: string) => {
    const response = await request.post(`${uiOrigin}/v1/sessions`, {
      data: { project_id: projectId, title: "Conversation", prompt, agent: fakeHarnessId },
    });
    expect(response.ok()).toBe(true);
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
            submit: async (signal: { kind: string; sessionId: string; phase: string }, visible: boolean) => {
              if (visible || signal.kind !== "question" || signal.phase !== "confirm") return;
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
  const waiting = await start(second, "__fake_question_prompt__ __fake_blocking_question__");
  await expect(page.locator("body")).toHaveAttribute("data-alert", waiting, { timeout: 20000 });
  await page.evaluate(() => window.dispatchEvent(new Event("fixture-click")));
  await expect(page.getByRole("tab", { name: "Waiting project", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("radio", { name: "TypeScript" })).toBeVisible();
  await page.getByRole("tab", { name: "Draft project", exact: true }).click();
  await expect(editor).toHaveText("Keep my draft");
});
