import { Button, Card, Stack, Text } from "@chakra-ui/react";
import { LazyRichMessage } from "@pstdio/ui";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { useState } from "react";
import { ManageChannels } from "./channel-dialog";
import { MemorySettings } from "./memory-settings";
import { RoutineSettings } from "./routine-settings";
import { InstructionsHeader, SettingsView } from "./settings-view";
import { type Client, ErrorMessage, entry, type ScreenProps, useDraftGuard, useRead } from "./shared";

type Settings = Awaited<ReturnType<Client["commands"]["ui.settings.read"]>>;
interface SectionProps extends ScreenProps {
  data: Settings;
  refresh: () => Promise<void>;
}
function Instructions({ client, agentId, t, data, refresh }: SectionProps) {
  const [base, setBase] = useState(data.identity);
  const [draft, setDraft] = useState(base.markdown);
  const [editorKey, setEditorKey] = useState(0);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const dirty = draft !== base.markdown;
  useDraftGuard(dirty);
  const stale = data.identity.revision !== base.revision;
  return (
    <Stack gap="md">
      <InstructionsHeader
        t={t}
        busy={busy}
        dirty={dirty}
        channels={<ManageChannels client={client} agentId={agentId} t={t} disabled={busy} dirty={dirty || stale} />}
        onConfiguration={() => {
          setError(undefined);
          void client.commands["open-configuration"]({ agentId }).catch((cause) => setError(String(cause)));
        }}
        onReset={() => {
          setError(undefined);
          setBase(data.identity);
          setDraft(data.identity.markdown);
          setEditorKey((key) => key + 1);
        }}
        onSave={async () => {
          setBusy(true);
          setError(undefined);
          try {
            const saved = await client.commands["identity.update"]({
              agentId,
              expectedRevision: base.revision,
              markdown: draft,
            });
            setBase({ ...base, revision: saved.revision, markdown: draft });
            await refresh();
          } catch (cause) {
            setError(String(cause));
            await refresh();
          } finally {
            setBusy(false);
          }
        }}
      />
      <LazyMarkdownEditor
        key={editorKey}
        isEditable
        ariaLabel={t("agents.identity", "Instructions")}
        defaultState={base.markdown}
        onChange={setDraft}
        fullWidth
      />
      <ErrorMessage error={error} t={t} />
      {stale && (
        <Card.Root variant="outline">
          <Card.Body>
            <Text>
              {t(
                "agents.instructionsChanged",
                "Instructions changed. Review the saved version before applying your draft.",
              )}
            </Text>
            <LazyRichMessage key={data.identity.revision} defaultState={data.identity.markdown} fullWidth />
          </Card.Body>
        </Card.Root>
      )}
      {stale && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setBase(data.identity);
            if (!dirty) {
              setDraft(data.identity.markdown);
              setEditorKey((key) => key + 1);
            }
          }}
        >
          {t("agents.useReviewedRevision", "Use reviewed revision")}
        </Button>
      )}
    </Stack>
  );
}
export function AgentSettings(props: ScreenProps) {
  const { client, agentId, section, t } = props;
  const query = useRead(client, () => client.commands["ui.settings.read"]({ agentId }));
  return (
    <SettingsView
      t={t}
      section={section}
      error={query.error}
      onRetry={() => {
        void query.refresh();
      }}
      instructions={query.data && <Instructions {...props} data={query.data} refresh={query.refresh} />}
      memory={query.data && <MemorySettings {...props} data={query.data} refresh={query.refresh} />}
      routines={query.data && <RoutineSettings {...props} enabled={query.data.agent.enabled} />}
    />
  );
}
export default entry(AgentSettings);
