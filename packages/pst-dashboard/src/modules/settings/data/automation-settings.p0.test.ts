import { expect, test } from "bun:test";
import { projectAutomationGroups } from "./automation-settings";

test("maps schedules to their enabled instance and keeps disabled schedules available", () => {
  const owner = { id: "active", extensionId: "tools.reports", displayName: "Reports", enabled: true };
  const schedule = {
    id: "daily",
    extensionId: owner.extensionId,
    extensionInstanceId: owner.id,
    title: "Daily",
    cron: "0 9 * * *",
    enabled: false,
  };
  const groups = projectAutomationGroups(
    [owner, { ...owner, id: "old", enabled: false }, { ...owner, id: "unused", extensionId: "other" }],
    [
      schedule,
      { ...schedule, extensionInstanceId: "old" },
      { ...schedule, extensionInstanceId: "unused" },
      { ...schedule, extensionInstanceId: undefined },
    ],
    (title) => String(title),
    (id) => id === "active",
  );
  expect(groups).toEqual([
    expect.objectContaining({
      id: "active",
      disabled: true,
      automations: [expect.objectContaining({ id: "daily", enabled: false })],
    }),
  ]);
});
