import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import extension from "../../extension";
import { makeCommandArgs } from "./command-context.fixture";
import { implementationPolicyCommand } from "./implementation-policy";

describe("implementation workflow policy", () => {
  test("enables adversarial reviews and draft PRs by default", async () => {
    const settings = Object.fromEntries(
      Object.entries(extension.settings?.properties ?? {}).map(([key, definition]) => [
        key,
        "default" in definition ? definition.default : undefined,
      ]),
    );
    const result = await implementationPolicyCommand.run(
      ...makeCommandArgs({
        storage: createMemoryStorage(),
        params: {},
        overrides: { settings: { all: async () => settings } },
      }),
    );

    expect(result).toMatchObject({ adversarialReview: true, openPr: true, defaultTargetBranch: null });
  });

  test.each([
    [false, true],
    [true, false],
    [false, false],
  ])("reads independent choices: review=%s, PR=%s", async (adversarialReview, openPr) => {
    const result = await implementationPolicyCommand.run(
      ...makeCommandArgs({
        storage: createMemoryStorage(),
        params: {},
        overrides: {
          settings: {
            all: async () => ({
              "implementation.adversarialReview": adversarialReview,
              "implementation.openPr": openPr,
            }),
          },
        },
      }),
    );

    expect(result).toMatchObject({ adversarialReview, openPr, defaultTargetBranch: null });
  });
});

test("a missing profile preserves the policy and reports the blocked review", async () => {
  const result = await implementationPolicyCommand.run(
    ...makeCommandArgs({
      storage: createMemoryStorage(),
      params: {},
      overrides: {
        settings: {
          all: async () => ({
            "implementation.reviewHarness": { profileId: "lost" },
            "implementation.openPr": true,
            "implementation.defaultTargetBranch": "origin/main",
          }),
        },
      },
    }),
  );
  expect(result).toMatchObject({
    openPr: true,
    defaultTargetBranch: "origin/main",
    reviewHarness: { profileId: "lost" },
    reviewHarnessError: expect.stringContaining("unavailable"),
  });
});
