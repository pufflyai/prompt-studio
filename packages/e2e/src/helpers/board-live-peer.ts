import { expect, type Page } from "@playwright/test";

// Browser-only peer fixture. Keep normal commands, storage, the installed frame and the SDK transport.
// Replace the two live HTTP operations and inject peer frames into the existing event stream.
const peer = (alias: string) => {
  if (window !== window.top) return;
  const fetch = window.fetch.bind(window);
  let send: (event: string, data: unknown) => void;
  let subscription: string | undefined;
  let channel: BroadcastChannel | undefined;
  const viewId = crypto.randomUUID();
  let state: unknown = null;
  const share = () =>
    channel?.postMessage({
      kind: "snapshot",
      people: [{ personId: alias, displayName: alias, views: [{ viewId, deviceId: alias, state }] }],
    });
  const close = () => {
    channel?.postMessage({ kind: "snapshot", people: [] });
    channel?.close();
    channel = undefined;
    subscription = undefined;
    state = null;
  };
  window.addEventListener("pagehide", close);
  window.addEventListener("fixture-disconnect", () => {
    send("end", {});
    close();
  });
  const publish = (body: string) => {
    const { message } = JSON.parse(body);
    if (message.kind === "state") {
      state = message.value;
      share();
    } else
      channel?.postMessage({ ...message, sender: { displayName: alias, personId: alias, deviceId: alias, viewId } });
    return Response.json("sent");
  };
  const intercept = async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (path === "/v1/session-stream") {
      init?.signal?.addEventListener("abort", close, { once: true });
      const response = await fetch(input, init);
      if (!response.body) return response;
      const pipe = new TransformStream<Uint8Array, Uint8Array>({
        start(controller) {
          send = (event, data) =>
            controller.enqueue(
              new TextEncoder().encode(
                `event: ${event}\ndata: ${JSON.stringify({ subscription_id: subscription, data })}\n\n`,
              ),
            );
        },
      });
      return new Response(response.body.pipeThrough(pipe), { headers: response.headers });
    }
    if (path.endsWith("/subscriptions") && typeof init?.body === "string") {
      const { resource_live, subscription_id } = JSON.parse(init.body);
      if (resource_live) {
        subscription = subscription_id;
        const { projectId, extensionId, type, id } = resource_live.resource;
        channel = new BroadcastChannel(JSON.stringify([projectId, extensionId, type, id]));
        channel.onmessage = ({ data }) => {
          if (data === "hello") share();
          else send("live_update", data);
        };
        send("live_ready", { token: viewId, viewId });
        channel.postMessage("hello");
        return Response.json({});
      }
    }
    if (subscription && path.endsWith(`/subscriptions/${subscription}`)) {
      close();
      return Response.json({});
    }
    if (path.endsWith("/resource-live") && typeof init?.body === "string") {
      return publish(init.body);
    }
    return fetch(input, init);
  };
  Object.assign(window, { fetch: intercept });
};

export const exerciseBoardPeers = async (page: Page, title: string) => {
  const other = await page.context().newPage();
  try {
    await other.setViewportSize({ width: 980, height: 680 });
    await other.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.addInitScript(peer, "Alex");
    await other.addInitScript(peer, "Sam");
    if (title === "UI Canvas") {
      for (const client of [page, other])
        await client.route(/\/v1\/account\/projects\/[^/]+\/sync(?:\?|$)/, (route) =>
          route.fulfill({ json: { state: "synced", offlineReady: true } }),
        );
    }
    await Promise.all([other.goto(page.url()), page.reload()]);
    const join = async (client: Page) => {
      const frame = client.frameLocator(`iframe[title="${title}"]:visible`);
      if (title === "UI Canvas") {
        await frame.getByRole("button", { name: /2 people here/ }).click();
        await expect(frame.getByRole("button", { name: "Join live", exact: true })).toHaveCount(0);
      } else {
        await frame.getByRole("button", { name: "Join live", exact: true }).press("Enter");
        await frame.getByRole("button", { name: "Join live view" }).click();
      }
      await expect(frame.getByRole("button", { name: "Share my view" })).toBeVisible();
      return frame;
    };
    const presenter = await join(page);
    const follower = await join(other);
    await presenter.getByRole("button", { name: "Share my view" }).click();
    await follower.getByRole("button", { name: "Follow Alex" }).click();
    await expect(follower.getByText("Following Alex")).toBeVisible();
    await other.keyboard.press("Escape");
    await expect(follower.getByRole("button", { name: "Return to my view" })).toBeVisible();
    await follower.getByRole("button", { name: "Return to my view" }).click();
    if (title === "Shared board") {
      await Promise.all([
        expect(follower.getByText("Alex highlighted")).toBeVisible(),
        presenter.getByRole("button", { name: "Highlight selection" }).click(),
      ]);
      await expect(presenter.getByText("Highlight sent")).toBeVisible();
      await expect(follower.getByText("Alex highlighted")).toHaveCount(0);
    }
    await page.keyboard.press("Escape");
    const region = presenter.locator("[data-canvas-viewport]");
    await region.hover({ position: { x: 270, y: 170 } });
    await expect(follower.locator("[data-live-pointer]").filter({ hasText: "Alex" })).toBeVisible();
    const people = presenter.getByRole("button", { name: /2 people here/ });
    await people.click();
    await expect(follower.locator("[data-live-pointer]")).toBeVisible();
    await presenter.getByRole("button", { name: "Hide my pointer" }).click();
    await expect(follower.locator("[data-live-pointer]").filter({ hasText: "Alex" })).toHaveCount(0);
    await follower.getByRole("button", { name: /2 people here/ }).click();
    await follower.getByRole("button", { name: "Follow Alex" }).click();
    await expect(follower.getByText("Following Alex")).toBeVisible();
    if (title === "Shared board") {
      await page.keyboard.press("Escape");
      const card = presenter.getByRole("button", { name: "Review card" });
      const start = await card.boundingBox();
      if (!start) throw new Error("Missing saved card");
      await card.hover({ position: { x: 30, y: 40 } });
      await page.mouse.down();
      await page.mouse.move(start.x + 90, start.y + 70, { steps: 5 });
      await expect.poll(async () => (await card.boundingBox())!.x - start.x).toBeGreaterThan(55);
      // Sam has not moved. Their outline must still move with Alex's local card.
      const selection = presenter.locator('[data-live-selection="card"]');
      await expect.poll(async () => (await selection.boundingBox())?.x).toBeCloseTo((await card.boundingBox())!.x, 0);
      await expect(follower.locator('[data-drag-preview="card"]')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event("fixture-disconnect")));
      await expect(card).toHaveCSS("left", "150px");
      await page.mouse.up();
      await expect(follower.getByText("Following Alex")).toHaveCount(0);
      await expect(people).toBeVisible({ timeout: 15000 });
      await expect(card).toHaveCSS("left", "150px");
      await people.click();
    }
    await presenter.getByRole("button", { name: "Leave live view" }).click();
    await expect(follower.getByText("Following Alex")).toHaveCount(0);
    await expect(follower.getByRole("button", { name: /1 person here/ })).toBeVisible();
    await presenter.getByRole("button", { name: "Join live view" }).click();
    await expect(people).toBeVisible();
    await expect(follower.getByRole("button", { name: /2 people here/ })).toBeVisible();
    await expect(follower.getByText("Alex highlighted")).toHaveCount(0);
    await presenter.getByRole("button", { name: "Share my pointer" }).click();
    await page.keyboard.press("Escape");
    await region.hover({ position: { x: 255, y: 170 } });
    await expect(follower.locator("[data-live-pointer]")).toBeVisible();
    if (title === "Shared board") {
      // Fitting a larger presenter's minimum zoom must not count as local navigation.
      await page.setViewportSize({ width: 1210, height: 855 });
      await other.setViewportSize({ width: 650, height: 590 });
      const out = presenter.getByRole("button", { name: "Zoom out" });
      for (let step = 0; step < 8; step++) await out.click();
      await expect(out).toBeDisabled();
      await expect(presenter.locator('[data-live-selection="card"]')).toHaveCSS("width", "40px");
      await people.click();
      await presenter.getByRole("button", { name: "Share my view" }).click();
      await other.keyboard.press("Escape");
      await follower.getByRole("button", { name: /2 people here/ }).click();
      await follower.getByRole("button", { name: "Follow Alex" }).click();
      const card = follower.getByRole("button", { name: "Review card" });
      await expect.poll(async () => (await card.boundingBox())?.width).toBeLessThan(40);
      await expect(follower.getByText("Following Alex")).toBeVisible();
    }
  } finally {
    await other.close();
  }
};
