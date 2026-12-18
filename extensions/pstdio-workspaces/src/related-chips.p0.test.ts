import { expect, test } from "bun:test";
import { relatedChips } from "./related-chips";

test("related chips retain provider ownership when local resource IDs collide", () => {
  const alice = { type: "ticket", id: "one", extensionId: "alice.planner", projectId: "project" };
  const bob = { ...alice, extensionId: "bob.planner" };
  const resolutions = [
    {
      resource: { ...alice, label: "Alice ticket" },
      target: { kind: "page" as const, page: { kind: "page" as const, id: "alice" }, resource: alice },
    },
    {
      resource: { ...bob, label: "Bob ticket" },
      target: { kind: "page" as const, page: { kind: "page" as const, id: "bob" } },
    },
  ];
  const chips = relatedChips([alice, bob], resolutions);
  expect(chips.map((chip) => chip.label)).toEqual(["Alice ticket", "Bob ticket"]);
  expect(chips.map((chip) => chip.action)).toEqual(resolutions.map((item) => item.target));
  expect(chips[0]).not.toHaveProperty("resource");
  expect(chips[0].id).not.toBe(chips[1].id);
});

test("workspace chips pass through resolved resource icons without saving them", () => {
  const ref = { type: "ci-run", extensionId: "example.ci", id: "42" };
  const resource = { ...ref, icon: "circle-x", iconColor: "fg.error", iconLabel: "Failed" };
  const target = { kind: "href" as const, href: "https://example.org/run/42" };
  expect(relatedChips([ref], [{ resource, target }])[0]).toMatchObject({ resource, icon: "circle-x", action: target });
});

test("mixed compound workspace chips preserve every authored step", () => {
  const ref = { type: "ticket", id: "42", extensionId: "example.planner" };
  const page = { kind: "page" as const, page: { kind: "page" as const, id: "board" } };
  const action = { kind: "compound" as const, targets: [page, { ...page, resource: ref }] };
  const [chip] = relatedChips([ref], [{ resource: ref, target: action }]);
  expect(chip.action).toEqual(action);
  expect(chip).not.toHaveProperty("resource");
});

test("linked sessions use the resolved icon and keep the configured local action", () => {
  const ref = { type: "session", extensionId: "pstdio", id: "session-1" };
  const resource = { ...ref, icon: "message-circle" };
  const target = { kind: "page" as const, page: { kind: "page" as const, id: "conversation" }, resource: ref };
  const [chip] = relatedChips([ref], [{ resource, target }]);
  expect(chip).toMatchObject({ icon: "message-circle", action: target });
  expect(chip).not.toHaveProperty("resource");
});
