import { expect, test } from "bun:test";
import { environmentAccessOptions } from "./environment-access-options";

test("environment access labels each grant with the same installed copy the host selects", () => {
  const checkout = {
    extensionId: "example.chat",
    id: "checkout",
    displayName: "A checkout",
    enabled: false,
    processEnvironment: ["TOKEN"],
  };
  const enabled = { ...checkout, id: "active", displayName: "Chat", enabled: true };
  const stale = { extensionId: "example.other", id: "old", displayName: "Another", enabled: false };
  expect(environmentAccessOptions([checkout, stale, enabled])).toEqual([enabled, stale]);
  expect(environmentAccessOptions([enabled, checkout])).toEqual([enabled]);
  const disabled = { ...enabled, enabled: false };
  expect(environmentAccessOptions([disabled, checkout])).toEqual([disabled]);
});
