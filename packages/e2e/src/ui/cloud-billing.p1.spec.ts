import { expect, type Page } from "@playwright/test";
import { cloudItem, openCloudWidget, pretendCloud, pretendPlan } from "./helpers/cloud-account";
import { test } from "./helpers/team-feature";

const date = "2030-05-17T12:00:00.000Z";

const showPaymentPages = (page: Page, origin: string) =>
  page.context().route(`${origin}/**`, (route) => route.fulfill({ body: "Payment page" }));

/** Clicks a button that opens a payment page in the browser, and closes that page. */
const opensPage = async (page: Page, button: ReturnType<Page["getByRole"]>) => {
  const popup = page.waitForEvent("popup");
  await button.click();
  const opened = await popup;
  const url = opened.url();
  await opened.close();
  return url;
};

test("sharing with a team starts the subscription and finishes after the payment", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  cloud.state.billing = pretendPlan();
  const id = await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await expect(widget.getByText("Cloud access is not enabled for this account yet.")).toHaveCount(0);

  await widget.getByRole("button", { name: "Share with a team", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share with a team", exact: true });
  await expect(dialog).toContainText("€7.25");
  await expect(dialog).toContainText("per seat / month");
  await expect(dialog).toContainText("VAT included");
  const pay = dialog.getByRole("button", { name: "Continue to payment", exact: true });
  await expect(pay).toBeDisabled();
  const seats = dialog.getByRole("spinbutton", { name: "Seats", exact: true });
  await expect(seats).toHaveValue("2");
  await expect(dialog.getByRole("textbox", { name: "Team name" })).toBeFocused();
  await page.keyboard.type("Studio");
  await seats.fill("");
  await expect(pay).toBeDisabled();
  await seats.fill("3");
  await expect(dialog).toContainText("€21.75");
  expect(await opensPage(page, pay)).toBe(`${cloud.managerOrigin}/pay`);
  await expect(dialog.getByRole("status")).toHaveText("Finish paying in your browser");
  await opensPage(page, dialog.getByRole("button", { name: "Open the payment page again", exact: true }));
  await expect(dialog.getByRole("status")).toHaveText("Finish paying in your browser");
  expect(cloud.state.teams).toEqual([]);
  expect(cloud.state.calls.filter(({ path }) => path === "/billing/checkout").map(({ body }) => body)).toMatchObject([
    { seats: 3 },
    { seats: 3 },
  ]);

  cloud.state.access = true;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date }, 3, 1);
  const invite = page.getByRole("dialog", { name: "Invite people to Studio", exact: true });
  await expect(invite.getByRole("textbox", { name: "Invite link" })).toHaveValue(/#link-1$/);
  await expect(invite).toContainText("Up to 2 people can join");
  await expect(invite).toContainText("2 of 3 seats are free.");
  await expect(dialog).toHaveCount(0);
  expect(cloud.state.places[id]).toBe("new-team");
  await invite.getByRole("button", { name: "Close", exact: true }).click();
  await expect(cloudItem(page)).toHaveText("Synced · Studio");
});

test("a person who closes the payment step keeps a local project and can start again", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  cloud.state.refuseBilling = "The payment service is not available. Try again later.";
  const id = await cloud.openProject("Paid notes");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await expect(widget).toContainText(cloud.state.refuseBilling);
  cloud.state.refuseBilling = undefined;
  cloud.state.billing = pretendPlan();
  await widget.getByRole("button", { name: "Retry", exact: true }).click();

  const start = widget.getByRole("button", { name: "Sync on all your devices", exact: true });
  await start.click();
  const dialog = page.getByRole("dialog", { name: "Sync on all your devices", exact: true });
  await opensPage(page, dialog.getByRole("button", { name: "Continue to payment", exact: true }));
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cloudItem(page)).toHaveText("Local");
  expect(cloud.state.places[id]).toBeUndefined();

  await start.click();
  await opensPage(page, dialog.getByRole("button", { name: "Continue to payment", exact: true }));
  cloud.state.access = true;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date });
  await expect(cloudItem(page)).toHaveText("Synced");
  await expect(widget.getByRole("button", { name: "Where this project syncs" })).toHaveText("All your devices");
  expect(cloud.state.places[id]).toBe("you");
});

test("a failed payment and an ended subscription each offer the way back", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.billing = pretendPlan({ state: "late", pausesOn: date });
  const id = await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  await expect(cloudItem(page)).toHaveText("Payment failed");
  const widget = await openCloudWidget(page);
  await expect(widget).toContainText(/Payment failed. Syncing pauses on .*17/);
  await opensPage(page, widget.getByRole("button", { name: "Update payment", exact: true }));
  cloud.state.billing = pretendPlan({ state: "late", pausesOn: "2020-05-17T12:00:00.000Z" });
  await cloudItem(page).click();
  await openCloudWidget(page);
  await expect(widget).toContainText("Payment failed. Syncing is paused.");

  cloud.state.places[id] = "you";
  cloud.state.access = false;
  cloud.state.billing = pretendPlan({ state: "ended" });
  await cloud.changed(id);
  await cloudItem(page).click();
  await openCloudWidget(page);
  await expect(cloudItem(page)).toHaveText("Paused");
  await expect(widget).toContainText("Syncing is paused");
  await expect(widget).toContainText("All your devices");
  await widget.getByRole("button", { name: "Subscribe again", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Subscribe to Prompt Studio Cloud", exact: true })).toContainText(
    "€7.25",
  );
});

test("the Cloud settings show what the person pays and let them cancel", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date }, 3, 2);
  await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Cloud settings", exact: true }).click();
  const settings = page.getByRole("dialog").filter({ hasText: "Next payment on" });
  await expect(settings).toContainText("3 × €7.25");
  await expect(settings).toContainText("2 of 3 used by you");
  await expect(settings.getByText("€21.75", { exact: true })).toHaveCount(2);
  const invoices = settings.getByRole("group", { name: "Payment method and invoices" });
  expect(await opensPage(page, invoices.getByRole("button", { name: "Open" }))).toBe(`${cloud.managerOrigin}/invoices`);

  const row = settings.getByRole("group", { name: "Cancel subscription" });
  await row.getByRole("button", { name: "Cancel", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Cancel Prompt Studio Cloud?", exact: true });
  await expect(confirm).toContainText("for you and your teams. Your projects stay on every device.");
  await confirm.getByRole("button", { name: "Cancel subscription", exact: true }).click();
  await expect(page.getByText(/^Ends on .*17/)).toBeVisible();
  await page.getByRole("button", { name: "Keep subscription", exact: true }).click();
  await expect(page.getByText(/^Next payment on .*17/)).toBeVisible();
});

test("a member of a team whose subscription ended is told who can turn it on, and gets no offer", async ({
  page,
  request,
}) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  cloud.state.billing = pretendPlan();
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "member", relay: false }];
  const id = await cloud.openProject("Launch plan");
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Paused");
  const widget = await openCloudWidget(page);
  await expect(widget).toContainText("Its owner can turn it on again.");
  await expect(widget).toContainText("Studio");
  const noOffer = async () => {
    for (const name of ["Share with a team", "Sync on all your devices", "Subscribe", "Subscribe again", "Invite"])
      await expect(widget.getByRole("button", { name, exact: true })).toHaveCount(0);
  };
  await noOffer();

  // The person leaves the team. Their copy still belongs to it, so a subscription would not help here either.
  cloud.state.copyOwners[id] = "studio";
  cloud.state.teams = [];
  delete cloud.state.places[id];
  await cloud.changed(id);
  await expect(cloudItem(page)).toHaveText("Local");
  await expect(widget).toContainText("Only the owner of this project's team can change where it syncs.");
  await noOffer();
});

test("the payment step cannot be closed while Cloud already creates the team", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  cloud.state.billing = pretendPlan();
  const id = await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Share with a team", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share with a team", exact: true });
  await dialog.getByRole("textbox", { name: "Team name" }).fill("Studio");
  const created = Promise.withResolvers<void>();
  await page.route("**/v1/account/teams", async (route) => {
    await created.promise;
    await route.fallback();
  });
  await opensPage(page, dialog.getByRole("button", { name: "Continue to payment", exact: true }));
  cloud.state.access = true;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date });
  await expect(dialog.getByRole("status")).toHaveText("Turning on Cloud…");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  created.resolve();
  await expect(page.getByRole("dialog", { name: "Invite people to Studio", exact: true })).toBeVisible();
  expect(cloud.state.places[id]).toBe("new-team");
});

test("a payment does not finish for another person who signed in meanwhile", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.access = false;
  cloud.state.billing = pretendPlan();
  const id = await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Sync on all your devices", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Sync on all your devices", exact: true });
  await opensPage(page, dialog.getByRole("button", { name: "Continue to payment", exact: true }));

  cloud.state.accountId = "another-account";
  cloud.state.access = true;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date });
  await cloud.changed(id);
  await expect(dialog).toHaveCount(0);
  await expect(cloudItem(page)).toHaveText("Local");
  expect(cloud.state.calls.filter(({ method }) => method === "PUT")).toEqual([]);
});

test("the Cloud settings say when the payment service cannot be reached", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.refuseBilling = "The payment service is not available. Try again later.";
  await cloud.openProject("Launch plan");
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Cloud settings", exact: true }).click();
  await expect(page.getByText(cloud.state.refuseBilling)).toBeVisible();
  cloud.state.refuseBilling = undefined;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date });
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByText(/^Next payment on .*17/)).toBeVisible();
});

test("an owner without a free seat buys one and then invites", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date }, 2);
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  const id = await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  // Another problem is not blamed on the seats.
  cloud.state.refuseInvites = "Cloud is away";
  await widget.getByRole("button", { name: "Invite", exact: true }).click();
  const invite = page.getByRole("dialog", { name: "Invite people to Studio", exact: true });
  await expect(invite.getByRole("alert")).toHaveText("Cloud is away");
  cloud.state.refuseInvites = undefined;
  await invite.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(invite).toContainText("All 2 seats are used. Add a seat to invite more people.");
  await expect(invite.getByRole("alert")).toHaveCount(0);

  await invite.getByRole("button", { name: "Add seats", exact: true }).click();
  const change = page.getByRole("dialog", { name: "Change seats", exact: true });
  const seats = change.getByRole("spinbutton", { name: "Seats", exact: true });
  await expect(seats).toHaveValue("3");
  await expect(change).toContainText("€21.75");
  await seats.fill("4");
  await expect(change).toContainText("€29");
  // A new month starts while the amount is on the screen. The app never charges more than it showed.
  const changes = () => cloud.state.calls.filter(({ method, path }) => method === "POST" && path === "/billing/seats");
  cloud.state.periodLeft = 1;
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: "2030-06-17T12:00:00.000Z" }, 2);
  await change.getByRole("button", { name: "Pay €7.25", exact: true }).click();
  await expect(change.getByRole("alert")).toHaveText("The amount changed. Check it before you pay.");
  await expect(change).toContainText("Next payment on June 17");
  expect(changes()).toEqual([]);
  await change.getByRole("button", { name: "Pay €14.50", exact: true }).click();
  await expect(change).toHaveCount(0);
  await expect(invite.getByRole("textbox", { name: "Invite link" })).toHaveValue(/#link-1$/);
  await expect(invite).toContainText("2 of 4 seats are free.");
  await expect(invite).toContainText("Up to 2 people can join");
});

test("the Cloud settings change the seats, never below the people who use one", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date }, 5, 3);
  await cloud.openProject("Launch plan");
  await showPaymentPages(page, cloud.managerOrigin);
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Cloud settings", exact: true }).click();
  const row = page.getByRole("group", { name: "Seats", exact: true });
  await row.getByRole("button", { name: "Change", exact: true }).click();
  const change = page.getByRole("dialog", { name: "Change seats", exact: true });
  const seats = change.getByRole("spinbutton", { name: "Seats", exact: true });
  const save = change.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await seats.fill("2");
  await expect(save).toBeDisabled();
  await seats.fill("3");
  await expect(change).toContainText("The time that you paid for already is not refunded.");
  await expect(change.getByText("Today", { exact: true })).toHaveCount(0);
  await save.click();
  await expect(change).toHaveCount(0);
  await expect(row).toContainText("3 of 3 used by you");

  // Seats that were paid for already are named, because they cost nothing.
  cloud.state.paidSeats = 5;
  await row.getByRole("button", { name: "Change", exact: true }).click();
  await seats.fill("5");
  await expect(change).toContainText("You already paid for 5 seats this period.");
  await expect(save).toBeEnabled();
  await change.getByRole("button", { name: "Cancel", exact: true }).click();
  cloud.state.paidSeats = 0;

  // The bank wants the person to confirm. The seats start after that.
  cloud.state.confirmSeats = true;
  await row.getByRole("button", { name: "Change", exact: true }).click();
  await seats.fill("5");
  expect(await opensPage(page, change.getByRole("button", { name: "Pay €7.25", exact: true }))).toBe(
    `${cloud.managerOrigin}/confirm`,
  );
  await expect(change.getByRole("status")).toHaveText("Confirm the payment in your browser");
  expect(await opensPage(page, change.getByRole("button", { name: "Open the payment page again", exact: true }))).toBe(
    `${cloud.managerOrigin}/confirm`,
  );
  cloud.state.billing = pretendPlan({ state: "active", nextPayment: date }, 5, 3);
  await expect(change).toHaveCount(0);
  await expect(row).toContainText("3 of 5 used by you");

  // Without a next payment, the seats are paid until the end.
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Cancel subscription", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep subscription", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Change", exact: true }).click();
  await seats.fill("6");
  await expect(change).toContainText(/You pay only for the days until your subscription ends on \w+ \d+\./);
});

test("an owner whose payment failed pays first, and then adds seats", async ({ page, request }) => {
  const cloud = await pretendCloud(page, request, { signedIn: true });
  cloud.state.billing = pretendPlan({ state: "late" }, 2);
  cloud.state.teams = [{ accountId: "studio", name: "Studio", role: "owner" }];
  const id = await cloud.openProject("Launch plan");
  cloud.state.places[id] = "studio";
  await cloud.changed(id);
  const widget = await openCloudWidget(page);
  await widget.getByRole("button", { name: "Invite", exact: true }).click();
  const invite = page.getByRole("dialog", { name: "Invite people to Studio", exact: true });
  await expect(invite).toContainText("Payment failed");
  await expect(invite.getByRole("button", { name: "Update payment", exact: true })).toBeVisible();
  await expect(invite.getByRole("button", { name: "Add seats", exact: true })).toHaveCount(0);
});
