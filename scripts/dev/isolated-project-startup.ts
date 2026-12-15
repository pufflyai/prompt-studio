const SEEDED_PROJECT_NAME = "project";
const STILL_WAITING_EVERY_MS = 30_000;
// Once the API answers, the container's own setup creates the demo project within seconds.
const PROJECT_AFTER_API_MS = 5 * 60_000;
const REJECTED_TOKEN_LIMIT = 30;
const DOCKER_FAILURE_LIMIT = 5;

type Project = { id: string; name: string };
type ProjectAnswer = { projects?: Project[]; status?: number };

/** One request for the demo project; a container that is still booting answers nothing. */
const askForProject = async (apiPort: number, token: string | undefined): Promise<ProjectAnswer> => {
  try {
    const response = await fetch(`http://127.0.0.1:${apiPort}/v1/projects/query`, {
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { status: response.status };
    return { status: response.status, projects: (await response.json()).items as Project[] };
  } catch {
    return {};
  }
};

const selectSeededProject = (projects: Project[], seededProjectId?: () => string | undefined) => {
  if (!projects.length) return undefined;
  if (!seededProjectId) return projects.find((entry) => entry.name === SEEDED_PROJECT_NAME) ?? projects[0];
  // A project is listed before its workspace and default extensions are initialized.
  const id = seededProjectId();
  return projects.find((entry) => entry.id === id);
};

// A cold start installs and validates every extension before the API answers, which can take
// several minutes, so the wait has no fixed limit while the container runs and the API has not
// answered. `token` is read on every attempt: the desktop runtime may replace a descriptor left
// by an earlier container.
export const waitForSeededProject = async (
  apiPort: number,
  token: () => string | undefined,
  monitor: { isContainerRunning: () => boolean; readContainerLogs: () => string },
  seededProjectId?: () => string | undefined,
) => {
  const started = Date.now();
  let lastNotice = started;
  let answeredAt: number | undefined;
  let rejected = 0;
  let dockerFailures = 0;
  const running = () => {
    try {
      const result = monitor.isContainerRunning();
      dockerFailures = 0;
      return result;
    } catch (error) {
      // A briefly busy Docker daemon must not end a start that is otherwise healthy.
      if (++dockerFailures >= DOCKER_FAILURE_LIMIT) throw error;
      return true;
    }
  };
  while (running()) {
    const { projects, status } = await askForProject(apiPort, token());
    const project = selectSeededProject(projects ?? [], seededProjectId);
    if (project) return project;
    rejected = status === 401 || status === 403 ? rejected + 1 : 0;
    if (rejected >= REJECTED_TOKEN_LIMIT)
      throw new Error(`The isolated API keeps rejecting its token (HTTP ${status}).`);
    if (status === 200) answeredAt ??= Date.now();
    if (answeredAt !== undefined && Date.now() - answeredAt > PROJECT_AFTER_API_MS)
      throw new Error(
        `The isolated API answered, but the seeded project was not ready within ${PROJECT_AFTER_API_MS / 60_000} minutes.\n${monitor.readContainerLogs()}`,
      );
    if (Date.now() - lastNotice >= STILL_WAITING_EVERY_MS) {
      lastNotice = Date.now();
      process.stdout.write(
        `Still starting after ${Math.round((lastNotice - started) / 1_000)} s; follow it with --logs.\n`,
      );
    }
    await Bun.sleep(1_000);
  }

  throw new Error(`The isolated container stopped before the demo project was ready.\n${monitor.readContainerLogs()}`);
};
