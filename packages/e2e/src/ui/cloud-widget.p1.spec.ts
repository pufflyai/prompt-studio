import { expect } from "@playwright/test";
import { homePage } from "../helpers/home-loading";
import { cloudItem, openCloudWidget, pretendCloud } from "./helpers/cloud-account";
import { test } from "./helpers/team-feature";

const placeMenu = "Where this project syncs";

test("the Cloud item follows the Teams flag without a restart", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: false });
  await cloud.openProject("Flag notes");
  const footer = page.locator("footer");
  const setTeams = (enabled: boolean) => request.patch("/v1/settings", { data: { teams_enabled: enabled } });

  await expect(cloudItem(page)).toHaveText("Sign in");
  await setTeams(false);
  await expect(cloudItem(page)).toHaveCount(0);
  await expect(footer.getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
  await setTeams(true);
  await expect(cloudItem(page)).toHaveText("Sign in");
});

test("a synced project keeps the earlier Cloud item while Teams is off", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  await request.patch("/v1/settings", { data: { teams_enabled: false } });
  const id = await cloud.openProject("Synced notes");
  cloud.state.places[id] = "you";
  await cloud.changed(id);

  const earlier = page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true });
  await expect(earlier).toHaveText("Synced");
  await expect(cloudItem(page)).toHaveCount(0);
  await earlier.click();
  const details = page.getByRole("dialog", { name: "Cloud sync", exact: true });
  await expect(details.getByText("Synced", { exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: placeMenu })).toHaveCount(0);

  await request.patch("/v1/settings", { data: { teams_enabled: true } });
  await expect(cloudItem(page)).toHaveText("Synced");
  await expect(earlier).toHaveCount(0);
});

test("a person signs in from the Cloud item and can cancel", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: false });
  const id = await cloud.openProject("Sign-in notes");
  await page.context().route(`${cloud.managerOrigin}/**`, (route) => route.fulfill({ body: "Sign in" }));

  const widget = await openCloudWidget(page);
  const popup = page.waitForEvent("popup");
  await widget.getByRole("button", { name: "Sign in with Google" }).click();
  await (await popup).close();
  expect(cloud.state.calls).toContainEqual({ method: "POST", path: "/login", body: { provider: "google" } });
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Signing in…");
  await widget.getByRole("button", { name: "Cancel", exact: true }).click();
  await cloud.changed(id);
  await expect(widget.getByRole("button", { name: "Sign in with Microsoft" })).toBeVisible();

  cloud.state.signedIn = true;
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Local");
  await expect(widget.getByText("alex@example.test", { exact: true })).toBeVisible();
  await expect(widget.getByRole("button", { name: placeMenu })).toHaveText("Only this device");
});

test("a project moves to all devices, to a new team and back", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  const id = await cloud.openProject("Launch plan");
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  const choose = async (name: string) => {
    await place.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };

  await choose("All your devices");
  await expect(place).toHaveText("All your devices");
  await expect(cloudItem(page)).toHaveText("Synced");

  await choose("New team…");
  const dialog = page.getByRole("dialog", { name: "New team", exact: true });
  await expect(dialog.getByRole("button", { name: "Create team", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("textbox", { name: "Team name" })).toBeFocused();
  await dialog.getByRole("textbox", { name: "Team name" }).fill("Studio");
  await dialog.getByRole("textbox", { name: "Team name" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  const invite = page.getByRole("dialog", { name: "Invite people to Studio", exact: true });
  await expect(invite.getByRole("textbox", { name: "Invite link" })).toHaveValue(/#link-1$/);
  await invite.getByRole("button", { name: "Close", exact: true }).click();
  await expect(invite).toHaveCount(0);
  await expect(place).toHaveText("Studio");
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
  await expect(widget.getByRole("button", { name: "Invite", exact: true })).toHaveCount(1);
  expect(cloud.state.calls).toContainEqual(
    expect.objectContaining({ path: "/teams", body: expect.objectContaining({ name: "Studio" }) }),
  );
  expect(JSON.stringify(cloud.state.calls)).toContain('"membersOpenAllProjects":true');

  // A project that has a team moves to the new one only after the person says so.
  await choose("New team…");
  await dialog.getByRole("textbox", { name: "Team name" }).fill("Partners");
  await dialog.getByRole("button", { name: "Create team", exact: true }).click();
  const move = page.getByRole("dialog", { name: "Move Launch plan to Partners?", exact: true });
  await expect(move).toContainText("Studio stops getting changes. Everyone keeps the copy they have.");
  // Until Cloud has moved the project, a link could not open it.
  cloud.state.slowMoves = true;
  await move.getByRole("button", { name: "Move", exact: true }).click();
  const partners = page.getByRole("dialog", { name: "Invite people to Partners", exact: true });
  await expect(partners.getByRole("status")).toHaveText("The project is still moving to the team.");
  await expect(partners.getByRole("button", { name: "Copy link", exact: true })).toBeDisabled();
  expect(cloud.state.invites).toBe(1);
  cloud.state.places[id] = "team-2";
  await cloud.changed(id);
  await expect(partners.getByRole("textbox", { name: "Invite link" })).toHaveValue(/#link-2$/);
  expect(cloud.state.calls.at(-1)?.body).toMatchObject({ request: { accountId: "team-2", workbenchId: id } });
  await partners.getByRole("button", { name: "Close", exact: true }).click();
  await expect(place).toHaveText("Partners");

  await choose("Only this device");
  const confirm = page.getByRole("dialog", { name: "Stop sharing Launch plan?", exact: true });
  await expect(confirm).toContainText("Partners stops getting changes. Everyone keeps the copy they have.");
  await confirm.getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(place).toHaveText("Partners");
  expect(cloud.state.places[id]).toBe("team-2");

  await choose("Only this device");
  await confirm.getByRole("button", { name: "Stop sharing", exact: true }).click();
  await expect(place).toHaveText("Only this device");
  await expect(cloudItem(page)).toHaveText("Local");
  expect(cloud.state.places[id]).toBeUndefined();
});

test("a move that fails leaves the project where it was and says why", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [
    { accountId: "studio", name: "Studio", role: "owner" },
    { accountId: "waiting", name: "Waiting", role: "owner", relay: false },
    { accountId: "guests", name: "Guests", role: "member" },
  ];
  cloud.state.refuseMoves = "This Cloud service cannot move projects that it already stores";
  await cloud.openProject("Refused notes");
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  await place.click();
  await expect(page.getByRole("menuitem", { name: "Guests" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Waiting" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await expect(widget.getByRole("alert")).toContainText(cloud.state.refuseMoves);
  await expect(cloudItem(page)).toHaveText("Sync needs attention");
  await expect(place).toHaveText("Only this device");

  cloud.state.refuseMoves = undefined;
  await place.click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  await expect(place).toHaveText("Studio");
  await expect(widget.getByRole("alert")).toHaveCount(0);
});

test("a failed move is forgotten when the person dismisses it or the project arrived after all", async ({
  page,
  request,
}) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  const id = await cloud.openProject("Lost answer");
  cloud.state.places[id] = "you";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  const share = async () => {
    await place.click();
    await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
    await expect(cloudItem(page)).toHaveText("Sync needs attention");
  };
  cloud.state.refuseMoves = "The request timed out";
  await share();
  await widget.getByRole("alert").getByRole("button").click();
  await expect(widget.getByRole("alert")).toHaveCount(0);
  await expect(cloudItem(page)).toHaveText("Synced");

  await share();
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
  await expect(widget.getByRole("alert")).toHaveCount(0);
});

test("a move that Cloud finishes later can be cancelled and does not come back", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  cloud.state.slowMoves = true;
  const id = await cloud.openProject("Slow notes");
  cloud.state.places[id] = "you";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  const moving = widget.getByText("Moving to Studio");
  const choose = async (name: string) => {
    await place.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  await choose("Studio");
  await expect(moving).toBeVisible();
  await expect(cloudItem(page)).toHaveText("Syncing");
  await page.reload();
  await expect(cloudItem(page)).toHaveText("Syncing");
  // The open page can close the popover while it loads.
  await expect(page.frameLocator('iframe[title="Home"]').getByText("Welcome to Prompt Studio")).toBeVisible();
  await openCloudWidget(page);
  await expect(moving).toBeVisible();
  await choose("All your devices");
  await expect(moving).toHaveCount(0);
  await expect(place).toBeVisible();
  await expect(cloudItem(page)).toHaveText("Synced");

  await choose("Studio");
  await expect(moving).toBeVisible();
  await cloud.finishMove(id);
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
  // Another device takes the project out of the team.
  delete cloud.state.places[id];
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Local");
  await expect(moving).toHaveCount(0);
});

test("a move that Cloud no longer cancels stays visible until the project has arrived", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  cloud.state.slowMoves = true;
  const id = await cloud.openProject("Late change of mind");
  cloud.state.places[id] = "you";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  const choose = async (name: string) => {
    await place.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const staysMoving = async () => {
    await expect(widget.getByRole("alert")).toContainText("still moving");
    await expect(widget.getByText("Moving to Studio")).toBeVisible();
    await expect(cloudItem(page)).toHaveText("Sync needs attention");
    await widget.getByRole("alert").getByRole("button").click();
    await expect(widget.getByRole("alert")).toHaveCount(0);
    await expect(widget.getByText("Moving to Studio")).toBeVisible();
    await expect(cloudItem(page)).toHaveText("Syncing");
  };
  await choose("Studio");
  await expect(widget.getByText("Moving to Studio")).toBeVisible();
  cloud.state.refuseMoves = "This project is still moving to another place";
  await choose("All your devices");
  await staysMoving();
  await choose("Only this device");
  await page.getByRole("dialog").getByRole("button", { name: "Make local", exact: true }).click();
  await staysMoving();

  await cloud.finishMove(id);
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
  await expect(widget.getByText("Moving to Studio")).toHaveCount(0);
});

test("a choice is asked about again when another device changes the place meanwhile", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [
    { accountId: "studio", name: "Studio", role: "owner" },
    { accountId: "design", name: "Design", role: "owner" },
  ];
  const id = await cloud.openProject("Launch plan");
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  await expect(place).toHaveText("Studio");
  await place.click();
  await page.getByRole("menuitem", { name: "Design" }).click();
  const confirm = page.getByRole("dialog", { name: "Move Launch plan to Design?", exact: true });
  await expect(confirm).toBeVisible();
  cloud.state.places[id] = "you";
  await cloud.changed(id);
  // The question was about leaving Studio.
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Make Launch plan local?", exact: true })).toHaveCount(0);
  await expect(place).toHaveText("All your devices");

  // Another device shares the project while the new team is created.
  await page.route(/\/v1\/account\/teams$/, async (route) => {
    cloud.state.places[id] = "design";
    await route.fallback();
  });
  await place.click();
  await page.getByRole("menuitem", { name: "New team…" }).click();
  await page.getByRole("textbox", { name: "Team name" }).fill("Launch");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Move Launch plan to Launch?", exact: true })).toBeVisible();
  expect(cloud.state.places[id]).toBe("design");
});

test("a member sees the team of a project but cannot take it out", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "guests", name: "Guests", role: "member" }];
  const id = await cloud.openProject("Shared with me");
  cloud.state.places[id] = "guests";
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Synced · Guests");
  const widget = await openCloudWidget(page);
  await expect(widget.getByText("Guests", { exact: true })).toBeVisible();
  await expect(widget.getByRole("button", { name: placeMenu })).toHaveCount(0);
  await expect(widget.getByRole("button", { name: "Invite", exact: true })).toHaveCount(0);
});

test("an account without Cloud access is told so", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  await cloud.openProject("Waiting for access");
  const widget = await openCloudWidget(page);
  await expect(widget.getByText("Cloud access is not enabled for this account yet.")).toBeVisible();
  await expect(widget.getByRole("button", { name: placeMenu })).toHaveCount(0);
});

test("the Cloud item follows the open project and asks before all devices stop syncing", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  const local = await cloud.openProject("Beta");
  const synced = await cloud.openProject("Alpha");
  cloud.state.places[synced] = "you";
  await cloud.changed(synced);
  await expect(cloudItem(page)).toHaveText("Synced");
  const open = async (name: string) => {
    // The first page closes open dialogs when it opens.
    await expect(homePage(page)).toBeVisible();
    await page.getByRole("button", { name: "Switch project", exact: true }).click();
    await page.getByRole("option", { name }).click();
  };
  await open("Beta");
  await expect(page).toHaveURL(new RegExp(local));
  await expect(cloudItem(page)).toHaveText("Local");
  await open("Alpha");
  await expect(cloudItem(page)).toHaveText("Synced");

  const widget = await openCloudWidget(page);
  const place = widget.getByRole("button", { name: placeMenu });
  await place.click();
  await page.getByRole("menuitem", { name: "Only this device", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Make Alpha local?", exact: true });
  await expect(confirm).toContainText("Sync stops on all devices. Each device keeps its copy.");
  expect(cloud.state.places[synced]).toBe("you");
  await confirm.getByRole("button", { name: "Make local", exact: true }).click();
  await expect(place).toHaveText("Only this device");
  expect(cloud.state.places[synced]).toBeUndefined();
});

test("a shared project does not look local while Cloud cannot be reached", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  const id = await cloud.openProject("Offline notes");
  cloud.state.places[id] = "studio";
  cloud.state.reachable = false;
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Offline");
  const widget = await openCloudWidget(page);
  await expect(widget.getByText("Only this device")).toHaveCount(0);
  await expect(widget.getByRole("button", { name: placeMenu })).toHaveCount(0);
  cloud.state.reachable = true;
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
});
