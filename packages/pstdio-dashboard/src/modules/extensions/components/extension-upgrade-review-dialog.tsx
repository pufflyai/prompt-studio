import { Dialog, Field, Portal } from "@chakra-ui/react";
import { PstdioApiError } from "@pstdio/sdk/client";
import { AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Textarea as SdkTextarea } from "@ui-sdk/react/textarea";
import { X } from "lucide-react";
import {
  type ExtensionUpgradeReview,
  type ProjectExtensionInstance,
  staleExtensionUpgradeReviewDetailsSchema,
} from "pstdio-api-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { useApplyExtensionUpgradeReview } from "@/shared/extensions/use-project-extensions";
import { BusyButton } from "../../../shared/components/busy-button";
import { useUpgradeAgentReply } from "./use-upgrade-agent-reply";

export type ReviewTarget = {
  extension: ProjectExtensionInstance;
  load: Promise<ExtensionUpgradeReview>;
};

type Props = {
  projectId: string;
  target: ReviewTarget;
  onClose: () => void;
  onApplied: () => void;
  onCompose?: (review: ExtensionUpgradeReview, instructions: string) => Promise<void>;
};
const messageFrom = (error: unknown) => (error instanceof Error ? error.message : String(error));

const AgentReplyStatus = ({
  ready,
  stale,
  reply,
}: {
  ready: boolean;
  stale: boolean;
  reply: ReturnType<typeof useUpgradeAgentReply>;
}) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.upgradeReview" });
  if (reply.data?.state === "working")
    return <p role="status">{t("agentWorking", "The agent is working on this upgrade.")}</p>;
  if (stale) return null;
  if (ready && reply.data?.state === "ready")
    return <p role="status">{t("agentReady", "The agent prepared a resolution.")}</p>;
  if (reply.isError || (reply.data && reply.data.state !== "none"))
    return (
      <p role="status">
        {t(
          "agentIncomplete",
          "There is no complete resolution for this comparison. Start another session to continue.",
        )}
      </p>
    );
  return null;
};

const ReviewSummary = ({ review, stale }: { review: ExtensionUpgradeReview; stale: boolean }) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.upgradeReview" });
  return (
    <>
      <p>
        {t("summary", "Incoming version {{version}}. Your extension stays active until you apply.", {
          version: review.incomingVersion,
        })}
      </p>
      {review.separateLocalProvider && (
        <p>
          {t("localProviderPath", "This project uses the local copy at {{path}}.", {
            path: review.localPath,
          })}
        </p>
      )}
      {!review.hasOriginal && <p>{t("unknownOriginal", "Original release unavailable")}</p>}
      {stale && (
        <AlertMessage status="warning" title={t("sourceChanged", "The extension source changed during this review")}>
          {t("agentRefresh", "A new session will use the latest files.")}
        </AlertMessage>
      )}
    </>
  );
};

const hasLocalEdits = (review?: ExtensionUpgradeReview) =>
  Boolean(review?.hasOriginal && review.changes.some(({ status }) => status !== "incoming"));

export const ExtensionUpgradeReviewDialog = ({ projectId, target, onClose, onApplied, onCompose }: Props) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.upgradeReview" });
  const [review, setReview] = useState<ExtensionUpgradeReview>();
  const [error, setError] = useState<string>();
  const [stale, setStale] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [starting, setStarting] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const apply = useApplyExtensionUpgradeReview(projectId);
  const localEdits = hasLocalEdits(review);
  const reply = useUpgradeAgentReply(projectId, localEdits ? review : undefined);
  const instanceId = target.extension.id;
  const resolutions = reply.data?.state === "ready" ? reply.data.resolutions : (review?.resolutions ?? []);
  const resolvedPaths = new Set(resolutions.map(({ path }) => path));
  const ready = Boolean(
    review && !stale && review.changes.every(({ status, path }) => status !== "conflict" || resolvedPaths.has(path)),
  );
  const busy = submitting || starting || keeping;
  const working = reply.data?.state === "working";
  const canApplyMerge = localEdits && ready;
  const noComposer = localEdits && !onCompose && !ready;
  const showAgentAction = localEdits && Boolean(onCompose);

  useEffect(() => {
    let current = true;
    target.load.then(
      (result) => {
        if (!current) return;
        setReview(result);
        setStale(Boolean(result.changedPaths));
      },
      (failure: unknown) => {
        if (current) setError(messageFrom(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [target]);

  const startAgent = async () => {
    if (!onCompose || busy || working) return;
    setError(undefined);
    setStarting(true);
    try {
      let current = review ?? (await target.load);
      if (stale || current.changedPaths) {
        const result = await getApiClient().extensions.reviewUpgrade(projectId, instanceId, {
          action: "refresh",
          id: current.id,
          revision: current.revision,
          resolutions: current.resolutions,
        });
        current = result.review;
        setReview(current);
        setStale(Boolean(current.changedPaths));
      }
      await onCompose(current, instructions.trim());
      onClose();
    } catch (failure) {
      setError(messageFrom(failure));
    } finally {
      setStarting(false);
    }
  };

  const keepCurrent = async () => {
    if (busy) return;
    setKeeping(true);
    setError(undefined);
    try {
      if (review)
        await getApiClient().extensions.reviewUpgrade(projectId, instanceId, {
          action: "cancel",
          id: review.id,
          revision: review.revision,
        });
      onApplied();
      onClose();
    } catch (failure) {
      setError(messageFrom(failure));
    } finally {
      setKeeping(false);
    }
  };

  const submit = async (usePublished = false) => {
    if (!review || (!ready && !usePublished) || busy) return;
    setError(undefined);
    setSubmitting(true);
    try {
      const current =
        usePublished && stale
          ? (
              await getApiClient().extensions.reviewUpgrade(projectId, instanceId, {
                action: "refresh",
                id: review.id,
                revision: review.revision,
              })
            ).review
          : review;
      setReview(current);
      setStale(Boolean(current.changedPaths));
      await apply.mutateAsync({
        instanceId,
        id: current.id,
        resolutions: usePublished ? [] : resolutions,
        usePublished,
        revision: current.revision,
        title: t("applying", "Applying extension upgrade"),
      });
      onApplied();
      onClose();
    } catch (failure) {
      const details = staleExtensionUpgradeReviewDetailsSchema.safeParse(
        failure instanceof PstdioApiError ? failure.details : undefined,
      );
      if (details.success) setStale(true);
      else setError(messageFrom(failure));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root
      open
      placement="center"
      size="sm"
      scrollBehavior="inside"
      closeOnInteractOutside={false}
      onOpenChange={({ open }) => !open && !busy && onClose()}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>
                {t("title", "Review {{name}} upgrade", { name: target.extension.displayName })}
              </Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <SdkButton aria-label={t("close", "Close review")} disabled={busy} data-variant="ghost" data-size="xs">
                  <X aria-hidden="true" size={14} />
                </SdkButton>
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body>
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                {error && (
                  <AlertMessage status="error" title={t("error", "Upgrade review")}>
                    {error}
                  </AlertMessage>
                )}
                {!review && (
                  <p>{t("currentStaysActive", "Your extension stays active until you apply the upgrade.")}</p>
                )}
                {review && <ReviewSummary review={review} stale={stale} />}
                {localEdits && <AgentReplyStatus ready={ready} stale={stale} reply={reply} />}
                {noComposer && <p>{t("agentUnavailable", "The session composer is unavailable in this project.")}</p>}
                {showAgentAction && !working && (
                  <Field.Root>
                    <Field.Label>{t("agentInstructions", "Additional instructions (optional)")}</Field.Label>
                    <SdkTextarea
                      rows={3}
                      value={instructions}
                      maxLength={4000}
                      disabled={busy}
                      onChange={(event) => setInstructions(event.target.value)}
                    />
                  </Field.Root>
                )}
              </div>
            </Dialog.Body>
            <Dialog.Footer flexWrap="wrap">
              <BusyButton disabled={busy} onClick={() => void keepCurrent()} data-variant="outline" busy={keeping}>
                {t("keepMyVersion", "Keep my version")}
              </BusyButton>
              <BusyButton
                disabled={!review || busy}
                onClick={() => void submit(true)}
                data-variant="outline"
                busy={submitting}
              >
                {t("useTheirVersion", "Use their version")}
              </BusyButton>
              {canApplyMerge && (
                <BusyButton disabled={busy || working} onClick={() => void submit()} busy={submitting}>
                  {t("apply", "Apply upgrade")}
                </BusyButton>
              )}
              {showAgentAction && (
                <BusyButton
                  disabled={busy || working || (!review && Boolean(error))}
                  onClick={() => void startAgent()}
                  busy={starting}
                >
                  {t("askAgentAction", "Ask agent")}
                </BusyButton>
              )}
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
