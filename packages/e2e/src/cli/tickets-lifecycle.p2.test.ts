import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { PSTDIO_E2E_PLANNER_EXTENSION } from "../default-extensions";
import { cleanupDirs, createGitRepo, runPstdio } from "./helpers";
import { type ApiInstance, startApi } from "./start-api";
import { SETUP_TIMEOUT, TEST_TIMEOUT } from "./timeouts";

let api: ApiInstance;

beforeAll(async () => {
  api = await startApi({ env: { PSTDIO_DEFAULT_EXTENSIONS: PSTDIO_E2E_PLANNER_EXTENSION } });
}, SETUP_TIMEOUT);

afterAll(async () => {
  await api?.stop();
});

const dirs: string[] = [];

afterEach(() => {
  cleanupDirs(dirs);
});

const run = (args: string, cwd: string) => runPstdio(args, cwd, { PSTDIO_API_URL: api.url });

const createInitializedRepo = (name: string) => {
  const repo = createGitRepo();
  dirs.push(repo);
  run(`projects create ${name}`, repo);
  return repo;
};

describe("Planner ticket lifecycle", () => {
  test(
    "archive is idempotent and only archived tickets appear with --archived",
    () => {
      const repo = createInitializedRepo("tk-archive");
      run('pstdio.planner create-ticket --content "Active ticket"', repo);
      const { shorthand } = JSON.parse(run('pstdio.planner create-ticket --content "Archived ticket"', repo));
      run(`pstdio.planner archive-ticket --id ${shorthand}`, repo);
      const titles = (flags = "") =>
        JSON.parse(run(`pstdio.planner list-tickets ${flags}`, repo)).tickets.map(
          (ticket: { title: string }) => ticket.title,
        );
      expect(titles()).toEqual(["Active ticket"]);
      expect(titles("--archived")).toEqual(["Archived ticket"]);
      const repeated = JSON.parse(run(`pstdio.planner archive-ticket --id ${shorthand}`, repo));
      expect(repeated.archived).toBe(true);
    },
    TEST_TIMEOUT,
  );

  test(
    "archive and delete accept missing tickets with their respective results",
    () => {
      const repo = createInitializedRepo("tk-missing");
      expect(JSON.parse(run("pstdio.planner archive-ticket --id MISSING-99", repo))).toBeNull();
      expect(JSON.parse(run("pstdio.planner delete-ticket --id MISSING-99", repo)).id).toBe("MISSING-99");
    },
    TEST_TIMEOUT,
  );

  test(
    "a restored ticket returns to the list until deleted",
    () => {
      const repo = createInitializedRepo("tk-unarchive");
      const { id, shorthand } = JSON.parse(run('pstdio.planner create-ticket --content "Restore me"', repo));
      run(`pstdio.planner archive-ticket --id ${shorthand}`, repo);
      const restored = JSON.parse(run(`pstdio.planner unarchive-ticket --id ${shorthand}`, repo));
      expect(restored).toMatchObject({ shorthand, archived: false });
      const list = () => JSON.parse(run("pstdio.planner list-tickets", repo)).tickets;
      expect(list()).toEqual([expect.objectContaining({ shorthand })]);
      const deleted = JSON.parse(run(`pstdio.planner delete-ticket --id ${shorthand}`, repo));
      expect(deleted.id).toBe(id);
      expect(list()).toEqual([]);
    },
    TEST_TIMEOUT,
  );
});
