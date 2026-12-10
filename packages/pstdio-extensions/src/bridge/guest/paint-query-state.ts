import type { WebviewHostProps } from "pstdio-api-contracts/extension-kernel";

const channels = new Set(["commands.query", "account.query", "preferences.query", "performance.query"]);
const authority = (props: WebviewHostProps) =>
  JSON.stringify([
    props.projectId,
    props.resource,
    props.queryScope,
    props.commandQueries?.owner,
    props.serviceQueries?.account?.owner,
    props.serviceQueries?.preferences?.owner,
    props.serviceQueries?.performance?.owner,
  ]);
const hasQueries = (props: WebviewHostProps) =>
  Boolean(props.commandQueries || Object.values(props.serviceQueries ?? {}).some(Boolean));

/** Query memberships survive visual changes, but never changes to data authority. */
export const createPaintQueryState = () => {
  const requests = new Map<string, string>();
  let generation = "";
  let owner = "";
  return {
    reset(next: string, props: WebviewHostProps, initial: boolean) {
      const nextOwner = authority(props);
      if (nextOwner === owner) for (const id of requests.keys()) requests.set(id, next);
      else requests.clear();
      generation = next;
      owner = nextOwner;
      const seeded =
        props.commandQueries?.values.some((seed) => seed.snapshot.data !== undefined) ||
        Object.values(props.serviceQueries ?? {}).some((service) =>
          service?.values.some((seed: { snapshot: { data?: unknown } }) => seed.snapshot.data !== undefined),
        );
      return { useful: Boolean(seeded) || (initial && !hasQueries(props)), fresh: initial && !hasQueries(props) };
    },
    begin(method: string, params: unknown) {
      if (!["commands.query", "account.read", "preferences.get", "performance.read"].includes(method)) return undefined;
      const input = params as
        | { requestId?: string; operation?: string; query?: { requestId?: string; operation?: string } }
        | undefined;
      const request = method === "commands.query" ? input : input?.query;
      if (!request?.requestId) return undefined;
      if (request.operation === "close") {
        requests.delete(request.requestId);
        return undefined;
      }
      requests.set(request.requestId, generation);
      return request.requestId;
    },
    current(id: string | undefined) {
      return id !== undefined && requests.get(id) === generation;
    },
    event(scope: string, payload: unknown) {
      if (!channels.has(scope)) return undefined;
      const message = payload as { requestId?: string; snapshot?: unknown } | undefined;
      return message?.requestId && requests.get(message.requestId) === generation ? message.snapshot : undefined;
    },
  };
};
