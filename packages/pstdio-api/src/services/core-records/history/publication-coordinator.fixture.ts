import type { AssetReference, Records } from "pstdio-api-contracts/extension-kernel";
import { EventBus } from "../../../features/sync/event-bus";
import { createPersonalIdentity } from "../../personal-history/identity";
import { createProjectWork } from "../../project-work";
import type { RecordsOwner } from "../../records/types";
import { historyAccount, historyFixture } from "./history.fixture";

export const publicationFixture = async () => {
  const state = await historyFixture();
  const mutations = new Set<() => void>();
  const watches = new Set<() => void>();
  let accountId: string | null = historyAccount.accountId;
  const identity = createPersonalIdentity({
    account: {
      async status() {
        return {
          login: accountId
            ? { ...historyAccount, accountId, deviceId: "device-a", relayOrigin: "https://relay.example" }
            : null,
          cloudProjects: [],
          cloudProjectsLoaded: true,
          features: null,
        };
      },
      watch(listener) {
        watches.add(listener);
        return () => watches.delete(listener);
      },
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  await identity.refresh();
  const projectWork = createProjectWork();
  type Coordinator = ReturnType<typeof import("./publication-coordinator").createHistoryPublicationCoordinator>;
  const coordinators = new Set<Coordinator>();
  const errors: unknown[] = [];
  const cancellations: string[] = [];
  let beforeCommit:
    | ((owner: RecordsOwner, request: Parameters<Records["commit"]>[0]) => void | Promise<void>)
    | undefined;
  let afterStage:
    | ((owner: RecordsOwner, operationId: string, asset: AssetReference) => void | Promise<void>)
    | undefined;
  let afterCancel: (() => void) | undefined;
  const privateOwner = async () => {
    const login = await identity.read();
    return (
      login && { owner: { managerOrigin: login.managerOrigin, accountId: login.accountId }, signal: identity.signal }
    );
  };
  return {
    ...state,
    get local() {
      return state.local;
    },
    get records() {
      return state.records;
    },
    identity,
    projectWork,
    errors,
    cancellations,
    privateOwner: async () => (await privateOwner()) ?? undefined,
    beforeCommit(callback: typeof beforeCommit) {
      beforeCommit = callback;
    },
    afterStage(callback: typeof afterStage) {
      afterStage = callback;
    },
    afterCancel(callback: typeof afterCancel) {
      afterCancel = callback;
    },
    notify() {
      for (const listener of [...mutations]) listener();
    },
    get subscriptions() {
      return mutations.size;
    },
    async signIn(next: string | null) {
      accountId = next;
      for (const listener of [...watches]) listener();
      await identity.read();
    },
    async coordinator(
      options: Partial<
        Parameters<typeof import("./publication-coordinator").createHistoryPublicationCoordinator>[0]
      > = {},
    ) {
      const { createHistoryPublicationCoordinator } = await import("./publication-coordinator");
      const coordinator = createHistoryPublicationCoordinator({
        records: {
          ...state.records,
          forAssets(owner) {
            const assets = state.records.forAssets(owner);
            return {
              ...assets,
              async stage(request) {
                const asset = await assets.stage(request);
                await afterStage?.(owner, request.operationId, asset);
                return asset;
              },
              async cancel(operationId) {
                const result = await assets.cancel(operationId);
                cancellations.push(operationId);
                afterCancel?.();
                return result;
              },
            };
          },
          forOwner(owner) {
            const records = state.records.forOwner(owner);
            return {
              ...records,
              async commit(request) {
                await beforeCommit?.(owner, request);
                return records.commit(request);
              },
            };
          },
        },
        local: state.local,
        projectWork,
        privateOwner: async () => (await privateOwner()) ?? undefined,
        deviceId: "device-a",
        subscribeLocalMutations(listener) {
          mutations.add(listener);
          return () => mutations.delete(listener);
        },
        onError: (error) => errors.push(error),
        ...options,
      });
      coordinators.add(coordinator);
      return coordinator;
    },
    async retire(coordinator: Coordinator) {
      try {
        await coordinator.close();
      } finally {
        coordinators.delete(coordinator);
      }
    },
    async close() {
      const failures: unknown[] = [];
      for (const coordinator of coordinators) {
        try {
          await coordinator.close();
        } catch (error) {
          failures.push(error);
        }
      }
      await identity.close();
      await state.close();
      if (failures.length) throw new AggregateError(failures, "Publication fixture cleanup failed");
    },
  };
};
