import { Button, Field, HStack, Input, NativeSelect, Stack, Switch, Text } from "@chakra-ui/react";
import { useRef, useState } from "react";
import { type Client, ErrorMessage, entry, LoadingIndicator, type ScreenProps, useDraftGuard, useRead } from "./shared";

type Policy = Awaited<ReturnType<Client["commands"]["learning.policy"]>>;
type Target = NonNullable<Policy["reviewHarness"]>;
const targetKey = (target?: Target) => (target ? JSON.stringify([target.harness.harnessId, target.id]) : "");

async function choices(client: Client, agentId: string, cursor?: string) {
  const page = await client.commands["learning.targets"]({ agentId, limit: 50, cursor });
  if (!page || !("items" in page)) throw new Error("Review executors unavailable.");
  return page;
}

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
  const [target, setTarget] = useState(base.reviewHarness);
  const cursorRef = useRef<string | undefined>(undefined);
  const cursor = cursorRef.current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dirty =
    enabled !== base.enabled ||
    Number(limit) !== base.maxReviewsPerDay ||
    targetKey(target) !== targetKey(base.reviewHarness);
  useDraftGuard(dirty);
  const query = useRead(client, () => choices(client, agentId, cursorRef.current));
  const setCursor = (next?: string) => {
    cursorRef.current = next;
    void query.refresh();
  };
  const options = new Map(query.data?.items.map((item) => [targetKey(item), item]));
  if (target) options.set(targetKey(target), target);
  const submit = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const updated = await client.commands["learning.configure"]({
        agentId,
        expectedRevision: base.revision,
        enabled,
        maxReviewsPerDay: Number(limit),
        reviewTargetId: target?.id ?? "",
        reviewHarnessId: target?.harness.harnessId ?? "",
      });
      setBase(updated);
      await refresh();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };
  const page = query.data;
  const valid = Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 10;
  return (
    <Stack gap="md" p="md">
      <Text color="fg.muted">
        {t(
          "learning.consent",
          "Reviews share completed task excerpts and project memory with the selected model. Each review may incur costs. You approve each memory change.",
        )}
      </Text>
      <Field.Root>
        <Field.Label>{t("learning.executor", "Review executor")}</Field.Label>
        <NativeSelect.Root disabled={busy || query.loading}>
          <NativeSelect.Field
            value={targetKey(target)}
            onChange={(event) => setTarget(options.get(event.target.value))}
          >
            <option value="">{t("learning.none", "None")}</option>
            {[...options].map(([key, item]) => (
              <option value={key} key={key}>
                {item.label} · {item.harness.model}
              </option>
            ))}
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        {!query.loading && !page?.items.length && !page?.nextCursor && !cursor && (
          <Field.HelperText>
            {t("learning.unavailable", "No qualified review executor is available on this device.")}
          </Field.HelperText>
        )}
      </Field.Root>
      <HStack>
        {cursor && (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy || query.loading}
            onClick={() => {
              setCursor(undefined);
            }}
          >
            {t("learning.first", "First page")}
          </Button>
        )}
        {page?.nextCursor && (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy || query.loading}
            onClick={() => {
              setCursor(page.nextCursor ?? undefined);
            }}
          >
            {t("learning.more", "More executors")}
          </Button>
        )}
      </HStack>
      <Switch.Root
        checked={enabled}
        disabled={busy || (!target && !enabled)}
        onCheckedChange={({ checked }) => setEnabled(checked)}
      >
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
      <ErrorMessage error={error ?? query.error} t={t} />
      <Button
        size="sm"
        alignSelf="end"
        loading={busy}
        disabled={!dirty || !valid || (enabled && !target)}
        onClick={submit}
      >
        {t("learning.save", "Save settings")}
      </Button>
    </Stack>
  );
}
function ReviewSettings(props: ScreenProps) {
  const query = useRead(props.client, () => props.client.commands["learning.policy"]({ agentId: props.agentId }));
  if (query.error) return <ErrorMessage error={query.error} t={props.t} onRetry={query.refresh} />;
  if (!query.data) return <LoadingIndicator t={props.t} />;
  return <ReviewForm {...props} policy={query.data} refresh={query.refresh} />;
}
export default entry(ReviewSettings);
