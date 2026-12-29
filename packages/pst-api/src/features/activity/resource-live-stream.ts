import { type ResourceLiveUpdate, resourceLiveDefinitionSchema } from "pst-api-contracts";
import { type ResourceRef, resourceKey } from "pst-api-contracts/extension-kernel";
import type { RouteDeps } from "../deps";
import { createAccessCheck } from "../extensions/command-environment/resource-access";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { sameRuntimeContributions } from "../extensions/project-runtime-execution";
import type { SessionEventSink } from "../sessions/session-stream-connections";

type Deps = ExtensionsRouteDeps & Pick<RouteDeps, "nativeDocuments">;
type Input = { project_id: string; resource: ResourceRef };

// Bound each slow view to one in-flight write and one replaceable snapshot. Events never wait.
const writer = (sink: SessionEventSink, stop: () => void, signal: AbortSignal) => {
  let pending: ResourceLiveUpdate | undefined;
  let busy = false;
  const receive = (update: ResourceLiveUpdate) => {
    if (update.kind === "unavailable") return stop();
    if (sink.aborted || signal.aborted) return;
    if (busy) {
      if (update.kind === "snapshot") pending = update;
      return;
    }
    busy = true;
    void sink.write("live_update", update).then(() => {
      busy = false;
      const next = pending;
      pending = undefined;
      if (next) receive(next);
    }, stop);
  };
  return receive;
};
const authorize = async (deps: Deps, { project_id: projectId, resource }: Input, signal: AbortSignal) => {
  const extensionId = resource.extensionId;
  if (!extensionId || resource.device || resource.projectId !== projectId) throw new Error("Shared resource required");
  const initial = await deps.extensionRuntimeCatalog.get(projectId);
  const owner = initial.runtime.resourceKinds.find((k) => k.extensionId === extensionId && k.localId === resource.type);
  const definition = resourceLiveDefinitionSchema.parse(owner?.contribution.live);
  const check = createAccessCheck(deps, {
    projectId,
    extensionId,
    additional: ["join-presence", "broadcast"],
    authority: deps.invocationAuthority.human(projectId),
    signal,
  });
  const verify = async () => {
    const access = await check(resource, "view");
    if (!access.allowed || !sameRuntimeContributions(initial, await deps.extensionRuntimeCatalog.get(projectId)))
      throw new Error("Live access unavailable");
    return access.participant;
  };
  return { definition, verify, participant: await verify() };
};

export const streamResourceLive = async (deps: Deps, input: Input, sink: SessionEventSink) => {
  if (sink.aborted) return;
  const controller = new AbortController();
  const stopped = Promise.withResolvers<void>();
  let close: (() => void) | undefined;
  const stop = () => {
    close?.();
    controller.abort();
    stopped.resolve();
  };
  sink.onAbort(stop);
  let unwatch: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  try {
    expiry = setTimeout(stop, 10000);
    const access = await Promise.race([authorize(deps, input, controller.signal), stopped.promise]);
    if (!access) return;
    const { definition, participant, verify } = access;
    controller.signal.throwIfAborted();
    const view = await deps.nativeDocuments.resources.open({
      projectId: input.project_id,
      resource: resourceKey(input.resource),
      participant,
      definition,
      receive: writer(sink, stop, controller.signal),
    });
    close = view.close;
    controller.signal.throwIfAborted();
    let checking = false;
    const renew = () => {
      if (checking || controller.signal.aborted) return;
      checking = true;
      return verify().then((next) => {
        if (next.personId !== participant.personId || next.deviceId !== participant.deviceId) return stop();
        if (controller.signal.aborted) return;
        clearTimeout(expiry);
        expiry = setTimeout(stop, 10000);
        checking = false;
      }, stop);
    };
    clearTimeout(expiry);
    expiry = setTimeout(stop, 10000);
    timer = setInterval(renew, 5000);
    unwatch = deps.accountService.watch(renew);
    await Promise.race([view.ready, stopped.promise]);
    if (controller.signal.aborted) return;
    void sink.write("live_ready", { token: view.token, viewId: view.viewId, stateSocket: true }).catch(stop);
    await stopped.promise;
  } catch {
    // Offline, local and revoked projects retain their local editing surface.
  } finally {
    stop();
    close?.();
    unwatch?.();
    clearTimeout(expiry);
    clearInterval(timer);
    if (!sink.aborted) await sink.write("end", {}).catch(() => {});
  }
};
