import { expect, test } from "bun:test";
import { releasePreviewStack } from "./isolation-cleanup";

test("preview cleanup removes stopped containers before their volumes", async () => {
  const commands: string[][] = [];
  let stoppedContainer = true;
  const owner = "label=com.docker.compose.project=preview-fixture";
  await releasePreviewStack(
    {
      async runOrThrow({ command }) {
        commands.push(command);
        const [, kind, operation] = command;
        if (operation === "ls" && kind !== "image") expect(command.slice(-2)).toEqual(["--filter", owner]);
        if (kind === "volume" && operation === "rm") expect(stoppedContainer).toBe(false);
        if (kind === "container" && operation === "rm") stoppedContainer = false;
        const stdout =
          operation === "ls" && (kind === "volume" || (kind === "container" && command.includes("--all")))
            ? `${kind}-id\n`
            : "";
        return { exitCode: 0, stdout, stderr: "" };
      },
    },
    "preview-fixture",
  );
  expect(commands).toContainEqual(["docker", "container", "rm", "--force", "container-id"]);
  expect(commands).toContainEqual(["docker", "volume", "rm", "volume-id"]);
});
