import { useRef, useState } from "react";
import { ActivityView } from "./activity-view";
import { createReflectionSender, createTaskSender } from "./model";
import { entry, type ScreenProps, useDraftGuard, usePages } from "./shared";
import { activityStatus } from "./status";

export function AgentActivity({ client, agentId, t }: ScreenProps) {
  const query = usePages(client, (cursor) => client.commands["ui.activity.list"]({ agentId, cursor }), true);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [sendTask] = useState(() =>
    createTaskSender((input) => client.commands["ui.activity.submit"]({ agentId, ...input })),
  );
  const [sendReflection] = useState(() =>
    createReflectionSender(async (input) => {
      await client.commands.reflect({ agentId, ...input });
      await client.commands["learning.open"]({ agentId });
    }),
  );
  useDraftGuard(!!draft);
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      const prompt = draftRef.current;
      const result = await sendTask(prompt, query.data?.agent.enabled ?? false);
      if (!result) return;
      if (result.requestId) {
        if (draftRef.current === prompt) setDraft("");
        await query.refresh();
      } else setError(result.reason ?? t("agents.taskUnaccepted", "The task was not accepted. Your draft is kept."));
    });
  return (
    <ActivityView
      t={t}
      enabled={query.data?.agent.enabled ?? false}
      busy={busy || !query.data}
      error={error ?? query.error}
      draft={draft}
      loading={query.loading && !query.data}
      items={query.items.map((item) => ({
        ...item,
        attention: {
          statusLabel: activityStatus(item.status, t),
          actions: [
            ...(item.canOpen
              ? [
                  {
                    id: "open",
                    label: item.needsResolution
                      ? t("agents.reviewActivity", "Review task")
                      : t("agents.openActivity", "Open"),
                  },
                ]
              : []),
            ...(item.canReflect ? [{ id: "reflect", label: t("agents.reflectActivity", "Reflect") }] : []),
          ],
        },
      }))}
      end={query.end}
      onRetry={
        error
          ? undefined
          : () => {
              void query.retry();
            }
      }
      onDraft={(value) => {
        draftRef.current = value;
        setDraft(value);
      }}
      onSubmit={() => {
        void send();
      }}
      onSettings={() => {
        void run(() => client.commands["open-settings"]({ agentId }));
      }}
      onToggle={(enabled) => {
        void run(async () => {
          if (!query.data) return;
          await client.commands["state.set-enabled"]({ agentId, expectedRevision: query.data.stateRevision, enabled });
          await query.refresh();
        });
      }}
      onAction={(actionId, itemId) => {
        void run(() =>
          actionId === "reflect" ? sendReflection(itemId) : client.commands["ui.activity.open"]({ agentId, itemId }),
        );
      }}
    />
  );
}
export default entry(AgentActivity);
