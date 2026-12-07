import { folderProjectInput } from "../helpers/folder-project";
import { expect, type Request, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";

const questionPrompt = "Question follow-up test __fake_question_prompt__";
const actionCommand = "pstdio.session-browser.view.conversation.chat.onAction";
const actionRoute = `**/extensions/commands/${actionCommand}/execute`;
const isQuestionReply = (request: Request, sessionId: string) => {
  if (request.method() !== "POST" || !request.url().endsWith(`/extensions/commands/${actionCommand}/execute`))
    return false;
  const { renderer, action } = request.postDataJSON().params;
  return renderer.resource.id === sessionId && action.type === "submit" && Boolean(action.questionResponse);
};

// Whole-case allowance includes cold project/tool preparation and owned cleanup (PS-1232).
test.setTimeout(120_000);

test("answers a hydrated question tool call from the session composer", async ({ page, request }) => {
  const project = process.env.E2E_COMMAND_PROJECT_ID
    ? { id: process.env.E2E_COMMAND_PROJECT_ID }
    : ((await (
        await request.post(`${apiBase}/v1/projects`, {
          data: folderProjectInput({ name: "Question Prompt" }),
        })
      ).json()) as { id: string });

  const sessionResponse = await request.post(`${apiBase}/v1/sessions`, {
    data: {
      project_id: project.id,
      title: questionPrompt,
      prompt: questionPrompt,
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(sessionResponse.ok()).toBe(true);
  const session = (await sessionResponse.json()) as { id: string };

  await expect
    .poll(async () => {
      const conversationResponse = await request.get(`${apiBase}/v1/sessions/${session.id}/conversation`);
      expect(conversationResponse.ok()).toBe(true);
      const conversation = (await conversationResponse.json()) as {
        messages: Array<{ parts: Array<{ type: string; tool?: string }> }>;
      };
      return conversation.messages.some((message) =>
        message.parts.some((part) => part.type === "tool" && part.tool === "question"),
      );
    })
    .toBe(true);

  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
  }, project.id);

  await page.goto(
    `/projects/${project.id}/session?resource=${encodeURIComponent(`pstdio://extension-resource/session/${session.id}`)}`,
  );
  await expect(page.getByRole("radio", { name: "TypeScript" })).toBeVisible();

  const authRoute = "**/v1/agents/pstdio.workbench-fixture.harness.fake/authentication?*";
  const authStarted = Promise.withResolvers<void>();
  const auth = Promise.withResolvers<void>();
  await page.route(authRoute, async (route) => {
    authStarted.resolve();
    await auth.promise;
    await route.continue();
  });
  const sendButton = page.getByRole("button", { name: "Send answer", exact: true });
  try {
    await page.reload();
    await authStarted.promise;
    const answer = page.getByRole("radio", { name: "TypeScript" });
    await expect(answer).toBeEnabled();
    await expect(sendButton).toBeDisabled();
    await page.getByRole("form", { name: "Question form" }).getByText("TypeScript", { exact: true }).click();
    await expect(answer).toBeChecked();
    await answer.press("ArrowDown");
    const nextAnswer = page.getByRole("radio", { name: "Python", exact: true });
    await expect(nextAnswer).toBeChecked();
    await nextAnswer.press("ArrowUp");
    await expect(answer).toBeChecked();
    await expect(sendButton).toBeDisabled();
    await expect(page.getByRole("button", { name: "Skip", exact: true })).toBeDisabled();
  } finally {
    auth.resolve();
  }
  await expect(sendButton).toBeEnabled();

  const followUpRequestPromise = page.waitForRequest((request) => isQuestionReply(request, session.id));
  await sendButton.click();

  const followUpRequest = await followUpRequestPromise;
  expect(followUpRequest.postDataJSON().params.action).toMatchObject({
    text: "Which language do you want to use?: TypeScript",
    questionResponse: { answers: [["TypeScript"]] },
  });
  await expect(
    page.getByRole("log").getByText('Fake Agent: follow-up "Which language do you want to use?: TypeScript"'),
  ).toBeVisible();
});

test("async question replies preserve the draft and files until every request is handled", async ({
  page,
  request,
}) => {
  const project = process.env.E2E_COMMAND_PROJECT_ID
    ? { id: process.env.E2E_COMMAND_PROJECT_ID }
    : await (
        await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name: "Async questions" }) })
      ).json();
  const created = await request.post(`${apiBase}/v1/sessions`, {
    data: {
      project_id: project.id,
      title: "Async questions",
      prompt: "Hello",
      model: "fake",
      agent: "pstdio.workbench-fixture.harness.native-modes",
    },
  });
  expect(created.ok()).toBe(true);
  const session = await created.json();
  const url = `${apiBase}/v1/sessions/${session.id}`;
  await expect.poll(async () => (await (await request.get(url)).json()).status).toBe("completed");
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
  }, project.id);
  await page.goto(
    `/projects/${project.id}/session?resource=${encodeURIComponent(`pstdio://extension-resource/session/${session.id}`)}`,
  );
  const editor = page.locator('[data-testid="content-editable"][contenteditable="true"]:visible').last();
  await editor.fill("Keep my draft /go");
  await page.getByRole("listbox", { name: "Harness commands" }).getByRole("option", { name: "/goal" }).click();
  await expect(page.getByRole("button", { name: "Remove Goal", exact: true })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Attach files", exact: true }).click();
  await (await chooser).setFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("Saved context") });
  await expect(page.getByText("draft.txt", { exact: true }).filter({ visible: true })).toBeVisible();
  await editor.focus();
  await editor.press("Home");
  await editor.press("ArrowRight");
  await editor.press("ArrowRight");
  for (let index = 0; index < 4; index++) await editor.press("Shift+ArrowRight");
  await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toBe("ep m");
  await page.getByTestId("send-message-button").filter({ visible: true }).focus();
  const asked = await request.post(`${url}/follow-up`, { data: { prompt: "__fake_async_questions__" } });
  expect(asked.ok()).toBe(true);
  const firstBubble = page.getByRole("button", { name: "Which language? → TypeScript. Open question", exact: true });
  await expect(firstBubble).toBeVisible();
  await expect(editor).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await firstBubble.click();
  const first = page.getByRole("radio", { name: "TypeScript", exact: true });
  await expect(first).toBeVisible();
  await expect(editor).toBeHidden();
  await expect(page.getByRole("button", { name: "Attach files", exact: true })).toBeHidden();
  await expect(first).toBeChecked();
  await expect(page.getByTestId("send-message-button").filter({ visible: true })).toBeEnabled();
  await expect
    .poll(async () => {
      const history = await (await request.get(`${url}/conversation`)).json();
      return history.messages.some((message: { parts: { callId?: string }[] }) =>
        message.parts.some((part) => part.callId === "second-question"),
      );
    })
    .toBe(true);
  await expect(first).toBeChecked();
  const failReply = async (route: import("@playwright/test").Route) => {
    if (!isQuestionReply(route.request(), session.id)) return route.continue();
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Provider unavailable" }),
    });
  };
  await page.route(actionRoute, failReply);
  await page.getByTestId("send-message-button").filter({ visible: true }).click();
  const errorAlert = page.getByRole("alert").filter({ visible: true });
  await expect(errorAlert.getByText("Provider unavailable", { exact: true })).toBeVisible();
  await errorAlert.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(errorAlert.getByText("Provider unavailable", { exact: true })).toHaveCount(0);
  await expect(first).toBeChecked();
  await expect(page.getByTestId("send-message-button").filter({ visible: true })).toBeEnabled();
  await page.unroute(actionRoute, failReply);
  const reply = page.waitForRequest((request) => isQuestionReply(request, session.id));
  await page.getByTestId("send-message-button").filter({ visible: true }).click();
  expect((await reply).postDataJSON().params.action).toMatchObject({
    questionResponse: { callId: "first-question", answers: [["TypeScript"]] },
  });
  expect((await reply).postDataJSON().params.action.attachments).toEqual([]);
  await expect(page.getByRole("button", { name: "Which language? → TypeScript", exact: true })).toBeDisabled();
  await expect(editor).toHaveText("Keep my draft");
  const secondBubble = page.getByRole("button", { name: "Which validation? → Browser. Open question", exact: true });
  await secondBubble.click();
  await expect(page.getByRole("radio", { name: "Browser", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Back to message", exact: true }).click();
  await expect(editor).toHaveText("Keep my draft");
  await expect(page.getByText("draft.txt", { exact: true }).filter({ visible: true })).toBeVisible();
  await secondBubble.click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole("button", { name: "Attach files", exact: true })).toBeHidden();
  await expect(page.getByTestId("send-message-button").filter({ visible: true })).toBeEnabled();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(editor).toHaveText("Keep my draft");
  await expect(page.getByRole("button", { name: "Attach files", exact: true })).toBeVisible();
  await expect(page.getByText("draft.txt", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Goal", exact: true })).toBeVisible();
  await editor.focus();
  await expect
    .poll(() =>
      editor.evaluate((element) => {
        const selection = window.getSelection();
        if (!selection || !element.contains(selection.anchorNode)) return null;
        return { start: selection.anchorOffset, end: selection.focusOffset, text: selection.toString() };
      }),
    )
    .toEqual({ start: 2, end: 6, text: "ep m" });
  const history = await (await request.get(`${url}/conversation`)).json();
  expect(history.messages.filter((message: { role: string }) => message.role === "user")).toHaveLength(2);
  await page.screenshot({ path: test.info().outputPath("async-draft-restored.png") });
});
