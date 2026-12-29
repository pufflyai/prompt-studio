import {
  type ProjectClearJob,
  type ProjectDeletionAcknowledgement,
  type ProjectDeletionJob,
  projectClearJobsSchema,
  projectClearServicePath,
  projectDeletionJobsSchema,
  projectDeletionServicePath,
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

/** Empties the places that projects moved away from. A failed clear stays with the manager for the next run. */
export const createProjectClearWorker = (
  config: ManagerConfig & { clearProject: (job: ProjectClearJob, signal: AbortSignal) => Promise<void> },
) => {
  const send = createManagerRequest(config, projectClearServicePath);
  return async (signal: AbortSignal) => {
    const response = await send({ signal });
    // An older account manager cannot move projects.
    if (response.status === 404) return void (await response.body?.cancel());
    const failures: unknown[] = [];
    for (const job of projectClearJobsSchema.parse(await (await requireSuccess(response)).json())) {
      try {
        await config.clearProject(job, signal);
        await (await requireSuccess(await send({ method: "POST", body: JSON.stringify(job), signal }))).body?.cancel();
      } catch (error) {
        signal.throwIfAborted();
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Some moved projects are not cleared yet");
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
