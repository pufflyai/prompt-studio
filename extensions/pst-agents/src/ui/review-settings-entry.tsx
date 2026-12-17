import { Button, Field, Input, Stack, Switch, Text } from "@chakra-ui/react";
import { useState } from "react";
import { type Client, ErrorMessage, entry, LoadingIndicator, type ScreenProps, useDraftGuard, useRead } from "./shared";

type Policy = Awaited<ReturnType<Client["commands"]["learning.policy"]>>;

function ReviewForm({
  client,
  agentId,
  t,
  policy,
  refresh,
}: ScreenProps & { policy: Policy; refresh: () => Promise<void> }) {
  const [base, setBase] = useState(policy);
  const [enabled, setEnabled] = useState(base.enabled);
  const [limit, setLimit] = useState(String(base.maxReviewsPerDay));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dirty = enabled !== base.enabled || Number(limit) !== base.maxReviewsPerDay;
  useDraftGuard(dirty);
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const updated = await client.commands["learning.configure"]({
        agentId,
        expectedRevision: base.revision,
        expectedConfigRevision: base.configRevision,
        enabled,
        maxReviewsPerDay: Number(limit),
      });
      setBase(updated);
      await refresh();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };
  const valid = Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 10;
  return (
    <Stack gap="md" p="md">
      <Text color="fg.muted">
        {t(
          "learning.consent",
          "Reviews open a new session with Supervisor’s configured model and usual permissions. The session receives task excerpts and project memory and may incur costs. You approve each memory change.",
        )}
      </Text>
      <Switch.Root checked={enabled} disabled={busy} onCheckedChange={({ checked }) => setEnabled(checked)}>
        <Switch.HiddenInput />
        <Switch.Control />
        <Switch.Label>{t("learning.enabled", "Review completed tasks")}</Switch.Label>
      </Switch.Root>
      <Field.Root invalid={!valid}>
        <Field.Label>{t("learning.limit", "Daily review limit (1–10, UTC)")}</Field.Label>
        <Input
          type="number"
          min={1}
          max={10}
          value={limit}
          disabled={busy}
          onChange={(event) => setLimit(event.target.value)}
        />
      </Field.Root>
      <ErrorMessage error={error} t={t} />
      <Button size="sm" alignSelf="end" loading={busy} disabled={!dirty || !valid} onClick={submit}>
        {t("learning.save", "Save settings")}
      </Button>
    </Stack>
  );
}
function ReviewSettings(props: ScreenProps) {
  const query = useRead(props.client, () => props.client.commands["learning.policy"]({ agentId: props.agentId }));
  if (query.error) return <ErrorMessage error={query.error} t={props.t} onRetry={query.refresh} />;
  if (!query.data) return <LoadingIndicator t={props.t} />;
  if (!query.data.available)
    return (
      <Text color="fg.muted" p="md">
        {props.t(
          "learning.localOnly",
          "Task reviews require a local project because they use private session excerpts.",
        )}
      </Text>
    );
  return <ReviewForm {...props} policy={query.data} refresh={query.refresh} />;
}
export default entry(ReviewSettings);
