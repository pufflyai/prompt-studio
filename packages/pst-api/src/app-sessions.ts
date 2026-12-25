import type { RouteDeps } from "./features/deps";
import { validateLegacyAnchors } from "./features/extensions/command-environment/resource-link-policy";
import type { RuntimeAdmission } from "./features/runtime/runtime-admission";
import { createSessionQueueLifecycle } from "./features/sessions/session-queue-lifecycle";
import { createSessionScheduler } from "./features/sessions/session-scheduler";
import type { EventBus } from "./features/sync/event-bus";
import { createSessionLifecycleCallbacks } from "./services/session-lifecycle-callbacks";
import { createSessionQueueService } from "./services/session-queue-service";
import { createSessionService, type SessionServiceDeps } from "./services/session-service";

export const createAppSessionQueue = <T extends Parameters<typeof createSessionQueueService>[0]>(
  dbs: { sessionQueueEntriesDBService: T; sessionsDBService: SessionServiceDeps["sessionsDb"] },
  eventBus: EventBus,
  deliver: (id: string) => Promise<void>,
) =>
  createSessionQueueService(dbs.sessionQueueEntriesDBService, async (id) => {
    const session = await dbs.sessionsDBService.update(id, {});
    if (session) eventBus.emit("sessions", "set", session);
    // Not awaited: queue changes can hold the scheduling lock that delivery also takes.
    void deliver(id);
  });

export const createAppSessions = <T extends SessionServiceDeps["sessionsDb"]>(input: {
  admission: RuntimeAdmission;
  sessionsDBService: T;
  eventBus: EventBus;
  deps: () => RouteDeps;
}) => {
  const { track } = input.admission;
  const { sessionsDBService, eventBus, deps } = input;
  const sessionQueueLifecycle = createSessionQueueLifecycle();
  const sessionHooks = createSessionLifecycleCallbacks(deps);
  let drainSessionQueue: (input?: { releasedSessionId?: string }) => Promise<void> = async () => {};
  const sessionService = createSessionService({
    sessionsDb: {
      ...sessionsDBService,
      create: track(sessionsDBService.create),
      createQueuedWithEntry: track(sessionsDBService.createQueuedWithEntry),
      queueExistingWithEntry: track(sessionsDBService.queueExistingWithEntry),
      insertEntryForActive: track(sessionsDBService.insertEntryForActive),
      claimQueuedForDispatch: track(sessionsDBService.claimQueuedForDispatch),
      requeueAfterTerminal: track(sessionsDBService.requeueAfterTerminal),
      updateStatus: (id, status, options) =>
        status === "in_progress" || status === "awaiting_input"
          ? track(sessionsDBService.updateStatus)(id, status, options)
          : sessionsDBService.updateStatus(id, status, options),
    },
    validateCreatedAnchors: async (source, anchors) => {
      if (anchors.length) await validateLegacyAnchors(deps(), source, anchors);
    },
    eventBus,
    ...sessionHooks,
    hasQueuedFollowUp: async (id) => (await deps().sessionQueueEntriesService.listUndispatchedBySession(id)).length > 0,
    onCapacityAvailable: (input) => drainSessionQueue(input),
    onIdleTurn: (sessionId) => deliverIdleTurn(sessionId),
  });
  let deliverIdleTurn: (sessionId: string) => Promise<void> = async () => {};
  return {
    sessionQueueLifecycle,
    sessionService,
    closeHooks: sessionHooks.close,
    drainSessionQueue: () => drainSessionQueue(),
    connectQueueDrain() {
      drainSessionQueue = (input) => createSessionScheduler(deps()).drainQueue(input);
    },
    connectIdleTurn(handler: typeof deliverIdleTurn) {
      deliverIdleTurn = handler;
    },
    deliverIdleTurn: (sessionId: string) => deliverIdleTurn(sessionId),
  };
};
