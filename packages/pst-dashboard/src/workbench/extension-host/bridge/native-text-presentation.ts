import { createTextEditingClient, type TextEditingRequest, type TextEditingSession } from "@pstdio/sdk/extensions";
import { createHostCapabilityGate } from "pst-extensions/bridge/contract";
import { createGuestHost } from "pst-extensions/bridge/guest";
import { capabilityReply, createHostEventPublisher } from "pst-extensions/bridge/host";
import { workbenchText } from "../../model/shared/localization";
import { closedTextView } from "../../model/text-editing/closed-text-view";
import { releasePlacementTextGuest } from "../../model/text-editing/placement-text-guests";
import { createWorkbenchWebviewHostCapabilities } from "./webview-host-capabilities";
import type { WorkbenchTextEditingInput } from "./webview-text-editing";

type NativeTextPresentationInput = Required<
  Pick<WorkbenchTextEditingInput, "workbench" | "placement" | "projectId" | "textTarget" | "textEditing">
>;

/** Native Markdown is a public guest with the same selected-source dispatcher as an installed editor. */
export const createNativeTextPresentation = (input: NativeTextPresentationInput) => {
  const lifetime = new AbortController();
  const removalVersion = input.workbench.resources.getRemovalVersion();
  let memberId: string | undefined;
  let needsConnection = false;
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  let opening: Promise<TextEditingSession> | undefined;
  let retrying: Promise<TextEditingSession> | undefined;
  let closing: Promise<void> | undefined;
  const prepareSessionClose = () => {
    closing ??= Promise.resolve()
      .then(async () => {
        // Failed admission has no local session. The enclosing guest still owns its admitted member cleanup.
        const session = await opening?.catch(() => undefined);
        if (session) await session.close();
        else await retrying?.catch(() => undefined);
      })
      .catch((error) => {
        closing = undefined;
        throw error;
      });
    return closing;
  };
  const channel = () => {
    const events = createHostEventPublisher();
    const gate = createHostCapabilityGate({
      capabilities: createWorkbenchWebviewHostCapabilities({ ...input, hostEvents: events, prepareSessionClose }),
      declaredCapabilities: ["editing.text"],
    });
    const bind = () =>
      events.bind((message) => {
        for (const listener of listeners.get(message.scope) ?? []) listener(message.payload);
      });
    const release = () => releasePlacementTextGuest(input.workbench, events);
    const retire = () => {
      events.unbind();
      void release().catch(input.workbench.notifications.captureActionError(workbenchText("closeTextEditor")));
    };
    return { events, gate, bind, release, retire };
  };
  let active = channel();
  active.bind();
  const rejoin = async (request: Extract<TextEditingRequest, { operation: "open" }>) => {
    if (
      !request.sourceIdentity ||
      (request.pendingUpdate && !request.sourceState) ||
      closing ||
      (input.placement.resource && input.workbench.resources.wasRemovedSince(input.placement.resource, removalVersion))
    )
      throw closedTextView();
    // Keep the original close guard until the host accepts the exact source lifetime
    // and the SDK's original update on a newly authorized placement.
    const next = channel();
    try {
      const call = (params: TextEditingRequest) => next.gate.call({ method: "editing.text", params });
      const grant = await call({ operation: "current" });
      if (!grant) throw closedTextView();
      await call({ operation: "register", memberId: request.memberId });
      const result = await call({ ...request, input: { grant: grant as { token: string } } });
      active.retire();
      active = next;
      active.bind();
      needsConnection = false;
      return result;
    } catch (error) {
      next.retire();
      throw error;
    }
  };
  const host = createGuestHost(
    (request) =>
      capabilityReply(async () => {
        if (lifetime.signal.aborted) throw closedTextView();
        try {
          const operation = request.params as TextEditingRequest;
          if (operation.operation === "openSelected") memberId = operation.memberId;
          if (needsConnection && operation.operation === "open" && operation.memberId === memberId)
            return await rejoin(operation);
          return await active.gate.call(request);
        } catch (error) {
          // The session has already drained local work before releasing its handle.
          // The native presentation owns releasing the entire guest afterward.
          if (
            request.method !== "editing.text" ||
            (request.params as TextEditingRequest)?.operation !== "close" ||
            (error as { code?: unknown })?.code !== "session_closed"
          )
            throw error;
        }
      }),
    (scope, listener) => {
      let scoped = listeners.get(scope);
      if (!scoped) {
        scoped = new Set();
        listeners.set(scope, scoped);
      }
      scoped.add(listener);
      return () => {
        scoped.delete(listener);
      };
    },
  );
  const client = createTextEditingClient(host);
  const admit = () => client.open({ selected: true });
  const open = () => {
    if (lifetime.signal.aborted || closing) return Promise.reject(closedTextView());
    opening ??= Promise.resolve().then(admit);
    return opening;
  };
  return {
    open,
    retry() {
      if (lifetime.signal.aborted || closing) return Promise.reject(closedTextView());
      if (!opening) return open();
      retrying ??= opening
        .then(
          async (session) => {
            const state = session.getSnapshot();
            if (state.pending && state.error?.code === "session_closed") needsConnection = true;
            await session.retry();
            return session;
          },
          async () => {
            await active.release();
            if (lifetime.signal.aborted || closing) throw closedTextView();
            opening = Promise.resolve().then(admit);
            return opening;
          },
        )
        .finally(() => {
          retrying = undefined;
        });
      return retrying;
    },
    async close() {
      if (
        input.placement.resource &&
        input.workbench.resources.wasRemovedSince(input.placement.resource, removalVersion)
      )
        await active.release();
      else {
        await prepareSessionClose();
        await active.release();
      }
      lifetime.abort();
      active.events.unbind();
      listeners.clear();
    },
  };
};
