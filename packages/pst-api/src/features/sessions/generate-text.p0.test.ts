import { expect, test } from "bun:test";
import type { HarnessGenerateTextInput } from "pst-api-contracts";
import type { SessionsRouteDeps } from "./deps";
import { generateText } from "./generate-text";

const deps = (generate: (input: HarnessGenerateTextInput) => Promise<{ text: string }>) =>
  ({
    harnessRegistry: { get: async (id: string) => (id === "harness" ? { id, generateText: generate } : null) },
  }) as unknown as SessionsRouteDeps;

test("a prompt reaches the chosen model and stops when the caller cancels", async () => {
  let received: HarnessGenerateTextInput | undefined;
  const controller = new AbortController();
  const result = await generateText(
    deps(async (input) => {
      received = input;
      return { text: "Yes" };
    }),
    "project",
    {
      harness: { harnessId: "harness", instructions: "Be concise.", model: "small", params: { effort: "low" } },
      system: "Reply",
      prompt: "Ship it?",
    },
    controller.signal,
  );

  expect(result).toEqual({ text: "Yes" });
  expect(received).toMatchObject({
    model: "small",
    params: { effort: "low" },
    system: "Reply",
    prompt: "Be concise.\n\nShip it?",
  });
  controller.abort();
  expect(received?.signal?.aborted).toBe(true);
});

test("a harness disabled for the project is refused", async () => {
  const request = { harness: { harnessId: "missing" }, prompt: "Ship it?" };
  await expect(
    generateText(
      deps(async () => ({ text: "" })),
      "project",
      request,
    ),
  ).rejects.toThrow("not enabled for this project");
});
