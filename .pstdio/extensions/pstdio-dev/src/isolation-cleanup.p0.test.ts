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

test("preview cleanup removes only its private builder in the original Docker context", async () => {
  const commands: string[][] = [];
  const runner = {
    async runOrThrow({ command }: { command: string[] }) {
      commands.push(command);
      const stdout = command.includes("buildx") && command.includes("ls") ? "preview-fixture\nother-builder\n" : "";
      return { exitCode: 0, stdout, stderr: "" };
    },
  };
  await releasePreviewStack(runner, "preview-fixture", "original-context");
  expect(commands.every((command) => command[1] === "--context" && command[2] === "original-context")).toBe(true);
  expect(commands.filter((command) => command.includes("rm"))).toEqual([
    ["docker", "--context", "original-context", "buildx", "rm", "--force", "preview-fixture"],
  ]);
});

test("preview cleanup leaves the attachment retryable if its Docker context was retargeted", async () => {
  const commands: string[][] = [];
  const runner = {
    async runOrThrow({ command }: { command: string[] }) {
      commands.push(command);
      return { exitCode: 0, stdout: "other-daemon\n", stderr: "" };
    },
  };
  await expect(releasePreviewStack(runner, "preview-fixture", "original-context", "original-daemon")).rejects.toThrow(
    "no longer points",
  );
  expect(commands).toEqual([["docker", "--context", "original-context", "info", "--format", "{{.ID}}"]]);
});
