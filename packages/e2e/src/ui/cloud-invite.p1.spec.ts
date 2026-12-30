import { expect, type Page } from "@playwright/test";
import { openCloudWidget, pretendCloud } from "./helpers/cloud-account";
import { desktopProject } from "./helpers/desktop-project";
import { test } from "./helpers/team-feature";

const studio = { accountId: "studio", name: "Studio", role: "owner" } as const;

test("an owner copies an invite link for the project and can stop the earlier ones", async ({ page, request }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [studio];
  const id = await cloud.openProject("Launch plan");
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  const invites = () => cloud.state.calls.filter(({ path }) => path === "/team-membership/write");

  cloud.state.refuseInvites = "Cloud is not available now";
  await widget.getByRole("button", { name: "Invite", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Invite people to Studio", exact: true });
  await expect(dialog.getByRole("alert")).toContainText("Cloud is not available now");
  await expect(dialog.getByRole("button", { name: "Copy link", exact: true })).toBeDisabled();

  cloud.state.refuseInvites = undefined;
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  const link = dialog.getByRole("textbox", { name: "Invite link" });
  await expect(link).toHaveValue(/#link-1$/);
  await expect(dialog).toContainText("Up to 10 people can join with this link until");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(invites().at(-1)?.body).toMatchObject({
    request: { op: "inviteLink", accountId: "studio", workbenchId: id },
  });

  await dialog.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Copied", exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#link-1$/);

  await dialog.getByRole("button", { name: "Reset link", exact: true }).click();
  await expect(link).toHaveValue(/#link-2$/);
  await expect(dialog.getByRole("button", { name: "Copy link", exact: true })).toBeVisible();
  expect(invites().at(-1)?.body).toMatchObject({ request: { accountId: "studio", workbenchId: id, reset: true } });
});

/** Answers like the desktop app that a person opened from the invitation page. */
const openFromInvitation = (page: Page, projectId: string, sharedId: string) =>
  page.addInitScript(
    ([open, shared]) => {
      if (window.top !== window) return;
      let link: unknown = { type: "project", extensionId: "pstdio", id: shared, projectId: shared };
      Object.assign(window, {
        promptStudioDesktop: {
          getAppInfo: async () => ({ platform: "darwin" }),
          getProjectTabs: async () => ({ projectIds: [open] }),
          setProjectTabs: async () => undefined,
          getWorkbenchState: async () => ({ values: { "onboarding-complete": "true" } }),
          setWorkbenchItem: async () => undefined,
          onResourceLink: () => () => undefined,
          takeResourceLink: async () => {
            const taken = link;
            link = undefined;
            return taken;
          },
        },
      });
    },
    [projectId, sharedId] as const,
  );

test("a person who joined in the browser signs in and gets the shared project", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: false });
  // Another account had the project here before. That does not let this person open it.
  cloud.state.copyOwners = { "shared-plan": "studio" };
  // The person who joins may not have the Teams flag.
  await request.patch("/v1/settings", { data: { teams_enabled: false } });
  const id = await cloud.openProject("My own notes");
  await openFromInvitation(page, id, "shared-plan");
  await page.goto(`/projects/${id}/`);

  const dialog = page.getByRole("dialog").filter({ hasText: "Open the shared project" });
  await expect(dialog).toContainText("Sign in with the account that joined the team.");
  await expect(dialog.getByRole("button", { name: "Sign in with Google" })).toBeVisible();

  cloud.state.signedIn = true;
  cloud.state.reachable = false;
  await cloud.changed(id);
  await expect(dialog.getByRole("status")).toContainText("Getting the project from Cloud");
  await expect(dialog.getByRole("status")).toContainText("Prompt Studio cannot reach Cloud.", { timeout: 30_000 });
  cloud.state.reachable = true;
  await expect(dialog.getByRole("status")).toContainText("alex@example.test cannot open this project yet.", {
    timeout: 30_000,
  });
  await expect(dialog.getByRole("button", { name: "Cloud settings", exact: true })).toBeVisible();

  cloud.state.teams = [{ ...studio, role: "member" }];
  cloud.state.places["shared-plan"] = "studio";
  cloud.state.cloudOnly = [{ id: "shared-plan", name: "Launch plan", teamId: "studio" }];
  // The waiting dialog asks for new projects. That alone has to bring this one.
  cloud.state.refreshed = () => {
    cloud.state.refreshed = () => {};
    void cloud.changed(id);
  };
  await expect(dialog).toHaveCount(0);
  const download = page.getByRole("dialog").filter({ hasText: "Launch plan" });
  await expect(download.getByRole("button", { name: "Download", exact: true })).toBeVisible();
});

test("a link to a project on this device only switches to it", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  const shared = await cloud.openProject("Launch plan");
  const id = await cloud.openProject("My own notes");
  await openFromInvitation(page, id, shared);
  await page.goto(`/projects/${id}/`);
  await expect(desktopProject(page, "Launch plan")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
