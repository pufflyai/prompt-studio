import { expect, type Page } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";
import { pretendCloud } from "./helpers/cloud-account";
import { test } from "./helpers/team-feature";

const openPicker = async (page: Page) => {
  // The first page closes open dialogs when it opens.
  await expect(homePage(page)).toBeVisible();
  await page.getByRole("button", { name: "Switch project", exact: true }).click();
  return page.getByRole("dialog", { name: "Projects", exact: true });
};

const openFolder = async (page: Page) => {
  const path = page.getByRole("textbox", { name: "Folder path", exact: true });
  await path.fill(folderProjectInput({}).initial_workspace.params.path);
  await path.press("Enter");
  await page.getByRole("button", { name: "Open folder", exact: true }).click();
};

test("the project switcher groups projects by place, and only while Teams is on", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  cloud.state.cloudOnly = [
    { id: "website", name: "Website", teamId: "studio" },
    { id: "journal", name: "Journal" },
  ];
  await cloud.openProject("Scratchpad");
  const picker = await openPicker(page);
  const list = picker.getByRole("listbox");
  const position = async (text: string) => (await list.innerText()).indexOf(text);
  await expect(list.getByText("Studio", { exact: true })).toBeVisible();
  await expect(list.getByRole("option", { name: /Journal/ })).toBeVisible();
  const order = ["Studio", "Website", "All your devices", "Journal", "Only this device", "Scratchpad"];
  const positions = await Promise.all(order.map(position));
  expect(positions).toEqual([...positions].sort((left, right) => left - right));
  expect(positions[0]).toBeGreaterThanOrEqual(0);

  await picker.getByRole("combobox").fill("web");
  await expect(list.getByRole("option")).toHaveCount(1);
  await picker.getByRole("combobox").fill("");

  await request.patch("/v1/settings", { data: { teams_enabled: false } });
  await expect(list.getByText("Only this device", { exact: true })).toHaveCount(0);
  await expect(list.getByRole("option", { name: /Scratchpad/ })).toBeVisible();
  await expect(list.getByRole("option", { name: /Website/ })).toHaveCount(0);
});

test("the projects of a team stay in the switcher while the personal list cannot be read", async ({
  page,
  request,
}) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  cloud.state.cloudOnly = [{ id: "website", name: "Website", teamId: "studio" }];
  await page.route(/\/v1\/account\/projects(?:\?(?!.*accountId).*)?$/, (route) =>
    route.fulfill({ status: 502, json: { error: "Cloud is away" } }),
  );
  await cloud.openProject("Scratchpad");
  const picker = await openPicker(page);
  await expect(picker.getByRole("option", { name: /Website/ })).toBeVisible();
});

test("a new project starts in the place that the person chose", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.teams = [
    { accountId: "studio", name: "Studio", role: "owner" },
    { accountId: "waiting", name: "Waiting", role: "owner", relay: false },
    { accountId: "guests", name: "Guests", role: "member" },
  ];
  await cloud.openProject("Before the new one");
  const picker = await openPicker(page);
  const create = async (place: string) => {
    await picker.getByRole("button", { name: "Create project", exact: true }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Studio", "All your devices", "Only this device"]);
    await page.getByRole("menuitem", { name: place, exact: true }).click();
  };

  await page.route("**/v1/projects", (route) =>
    route.request().method() === "POST" && route.request().postDataJSON().teamAccountId
      ? route.fulfill({ status: 400, json: { error: "Test project was not saved" } })
      : route.continue(),
  );
  await create("Studio");
  const saving = page.waitForRequest(
    (sent) => new URL(sent.url()).pathname === "/v1/projects" && sent.method() === "POST",
  );
  await openFolder(page);
  expect((await saving).postDataJSON()).toMatchObject({ teamAccountId: "studio" });
  const dialog = page.getByRole("dialog", { name: "Create project", exact: true });
  await expect(dialog.getByText("Test project was not saved", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: /^Close/ }).click();
  await expect(dialog).toHaveCount(0);

  await create("All your devices");
  await openFolder(page);
  await expect.poll(() => Object.values(cloud.state.places)).toEqual(["you"]);
});
