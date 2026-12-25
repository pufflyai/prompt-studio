import { describe, expect, test } from "bun:test";
import extension from "../../extension";
import { plannerStorage } from "../data/planner-storage.fixture";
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
        storage: plannerStorage(),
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
        storage: plannerStorage(),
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
