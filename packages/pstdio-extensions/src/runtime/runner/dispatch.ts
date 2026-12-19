import type {
  CommandLifecyclePhase,
  CommandRef,
  EventDeliveryResult,
  EventRef,
  ExtensionLoggerApi,
  QueryChangeEnvelope,
  Struct,
} from "@pstdio/sdk/extensions";
import { commandRefId } from "@pstdio/sdk/extensions";
import { queryChangeEnvelopeSchema, resolveEventReferenceId } from "pstdio-api-contracts";
import type { HostEventContext } from "pstdio-api-contracts/extension-host";
import type { ExtensionRuntime, NormalizedExtension } from "../../types/runtime";
import { canonicalRuntimeId } from "../contribution-aliases";
import { serializeError } from "./internals";
import { asExtension, runAuthorizedInvocation } from "./invocation-admission";
import { createInvocationScope, type InvocationScope } from "./scope";
import type { BuildEnvironmentInput, CommandRunnerHostDeps } from "./types";

export const refId = (ref: CommandRef | EventRef | string, ownerExtensionId?: string): string => {
  if (typeof ref === "string") return ref;
  if (ref.kind === "command") return commandRefId(ref, ownerExtensionId);
  return resolveEventReferenceId(ref, ownerExtensionId);
};

export const lifecycleEventId = (phase: CommandLifecyclePhase, commandId: string) => `command.${phase}:${commandId}`;

export interface EventDispatcher {
  dispatch(
    eventId: string,
    payload: Struct,
    origin: EventOrigin,
    refresh?: QueryChangeEnvelope,
  ): Promise<EventDeliveryResult>;
}

type EventOrigin = Pick<BuildEnvironmentInput, "projectId" | "workspaceDir" | "workspaceId"> & {
  signal?: AbortSignal;
};

export interface DispatcherDeps {
  runtime: ExtensionRuntime;
  deps: CommandRunnerHostDeps;
  generateId: () => string;
  logger: ExtensionLoggerApi;
  buildEventContext: (
    input: BuildEnvironmentInput,
    eventId: string,
    deliveryId: string,
    scope: InvocationScope,
  ) => Promise<HostEventContext>;
}

const findExtension = (runtime: ExtensionRuntime, id: string): NormalizedExtension | undefined =>
  runtime.extensions.find((ext) => ext.id === id);

export const createEventDispatcher = (input: DispatcherDeps): EventDispatcher => {
  const dispatch = async (
    eventId: string,
    payload: Struct,
    origin: EventOrigin,
    refresh?: QueryChangeEnvelope,
  ): Promise<EventDeliveryResult> => {
    eventId = canonicalRuntimeId(input.runtime, eventId);
    refresh = refresh ? queryChangeEnvelopeSchema.parse(refresh) : undefined;
    input.deps.onWillDispatchEvent?.(eventId, refresh);
    const subs = input.runtime.hooks.filter((h) => h.eventId === eventId);
    let delivered = 0;
    const diagnostics: NonNullable<EventDeliveryResult["diagnostics"]> = [];

    for (const sub of subs) {
      const ext = findExtension(input.runtime, sub.extensionId);
      if (!ext) continue;

      // One delivery owns the host resources its handler creates.
      const logger = input.deps.createLogger?.(sub.extensionId) ?? input.logger;
      const scope = createInvocationScope({ logger, parent: origin.signal });
      try {
        scope.signal.throwIfAborted();
        const ctx = await input.buildEventContext(
          {
            ...origin,
            extensionId: sub.extensionId,
            name: sub.name,
          },
          eventId,
          input.generateId(),
          scope,
        );

        scope.signal.throwIfAborted();
        await runAuthorizedInvocation(input.deps.authorizeInvocation, sub.extensionId, () => {
          scope.signal.throwIfAborted();
          return asExtension(sub.extensionId, eventId, origin.projectId, () => sub.handler(ctx, payload), "event");
        });
        delivered += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        diagnostics.push({
          code: "hook_failed",
          message: `Hook "${sub.id}" threw: ${message}`,
          severity: "warning",
          extensionId: sub.extensionId,
          metadata: { eventId },
        });
        logger.error(`Hook "${sub.id}" failed`, { eventId, hookId: sub.id, err: { ...serializeError(err) } });
      } finally {
        await scope.close();
      }
    }

    input.deps.onDidDispatchEvent?.(eventId, refresh);

    return diagnostics.length > 0 ? { delivered, diagnostics } : { delivered };
  };

  return {
    dispatch: (eventId, payload, origin, refresh) => {
      const invoke = (signal?: AbortSignal) => dispatch(eventId, payload, { ...origin, signal }, refresh);
      return input.deps.guardInvocation ? input.deps.guardInvocation(origin.signal, invoke) : invoke(origin.signal);
    },
  };
};
