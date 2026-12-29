import {
  type ProjectDeletionAcknowledgement,
  type ProjectDeletionJob,
  type ProjectMoveJob,
  projectDeletionJobsSchema,
  projectDeletionServicePath,
  projectMoveJobsSchema,
  projectMoveServicePath,
  projectMoveStepResultSchema,
} from "pst-sync-contracts";

interface ManagerConfig {
  managerUrl: string;
  token: string;
  request?: (request: Request) => Promise<Response>;
}

const createManagerRequest = ({ managerUrl, token, request = fetch }: ManagerConfig, path: string) => {
  const url = new URL(managerUrl);
  url.pathname = url.pathname.replace(/\/+$/, "") + path;
  return (init: RequestInit) =>
    request(
      new Request(url.href, {
        ...init,
        redirect: "error",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      }),
    );
};

const requireSuccess = async (response: Response) => {
  if (response.ok) return response;
  await response.body?.cancel();
  throw new Error("Project deletion handoff unavailable");
};

const reportMoveAfterMs = 5 * 60 * 1000;

/** Moves projects between accounts. A move that fails stays with the manager for the next run. */
export const createProjectMoveWorker = (
  config: ManagerConfig & { moveProject: (job: ProjectMoveJob, signal: AbortSignal) => Promise<boolean> },
) => {
  const send = createManagerRequest(config, projectMoveServicePath);
  const waitingSince = new Map<string, number>();
  return async (signal: AbortSignal) => {
    const response = await send({ signal });
    // An older account manager cannot move projects.
    if (response.status === 404) return void (await response.body?.cancel());
    const jobs = projectMoveJobsSchema.parse(await (await requireSuccess(response)).json());
    const report = async (operationId: string, step: "start" | "finish") => {
      const answer = await send({ method: "POST", body: JSON.stringify({ operationId, step }), signal });
      return projectMoveStepResultSchema.parse(await (await requireSuccess(answer)).json()).accepted;
    };
    const failures: unknown[] = [];
    for (const job of jobs) {
      try {
        if (!(await report(job.operationId, "start"))) continue;
        if (await config.moveProject(job, signal)) {
          await report(job.operationId, "finish");
          waitingSince.delete(job.operationId);
          continue;
        }
        const since = waitingSince.get(job.operationId) ?? performance.now();
        waitingSince.set(job.operationId, since);
        if (performance.now() - since > reportMoveAfterMs) failures.push(new Error("A project stays in use"));
      } catch (error) {
        signal.throwIfAborted();
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Some projects have not moved yet");
  };
};

export const createProjectDeletionWorker = ({
  deleteProject,
  ...config
}: ManagerConfig & { deleteProject: (job: ProjectDeletionJob, signal: AbortSignal) => Promise<void> }) => {
  const send = createManagerRequest(config, projectDeletionServicePath);
  return async (signal: AbortSignal) => {
    const jobs = projectDeletionJobsSchema.parse(await (await requireSuccess(await send({ signal }))).json());
    for (const job of jobs) {
      const { delivery, ...scope } = job;
      let acknowledgement: ProjectDeletionAcknowledgement;
      try {
        await deleteProject(job, signal);
        acknowledgement = { ...scope, result: "purged", writeBarrier: true };
      } catch {
        signal.throwIfAborted();
        acknowledgement = { ...scope, delivery, result: "needs-attention" };
      }
      // A lost response must not be interpreted as a failed purge.
      await (
        await requireSuccess(await send({ method: "POST", body: JSON.stringify(acknowledgement), signal }))
      ).body?.cancel();
    }
  };
};
