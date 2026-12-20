import { describe, expect, test } from "bun:test";
import { cleanupDirs, createTempDir, runPstdioSafe } from "./helpers";
import { TEST_TIMEOUT } from "./timeouts";

const commandGroups = [
  "agents",
  "connections",
  "extensions",
  "projects",
  "resources",
  "sessions",
  "views",
  "workspaces",
];

// No API runs in these tests and auto-start stays disabled, so any command that needs one fails.
const runOffline = (args: string) => {
  const cwd = createTempDir();
  try {
    return runPstdioSafe(args, cwd, { PSTDIO_DISABLE_API_AUTO_START: "1" });
  } finally {
    cleanupDirs([cwd]);
  }
};

describe("cli help and feedback", () => {
  for (const group of commandGroups) {
    test(
      `shows ${group} help without an API when the subcommand is missing`,
      () => {
        const result = runOffline(group);

        expect(result.exitCode, result.stderr).toBe(0);
        expect(result.stdout).toContain(`pst ${group} [command]`);
        expect(result.stdout).toContain("Commands:");
      },
      TEST_TIMEOUT,
    );
  }

  test(
    "prints an error and group help for an unknown subcommand",
    () => {
      const result = runOffline("agents bogus");

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Unknown argument: bogus");
      expect(result.stderr).toContain("pst agents list");
    },
    TEST_TIMEOUT,
  );

  test(
    "prints an error and group help for an unknown project subcommand",
    () => {
      const result = runOffline("projects bogus");

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("Unknown argument: bogus");
      expect(result.stderr).toContain("pst projects create");
    },
    TEST_TIMEOUT,
  );

  test(
    "prints error and root help for unknown command",
    () => {
      const result = runOffline("foo");

      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain("Unknown argument: foo");
    },
    TEST_TIMEOUT,
  );
});
