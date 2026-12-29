import { Button, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import { Check, CircleX, MessageSquareDiff, PackageCheck, Pencil } from "lucide-react";
import { useState } from "react";
import { commentLimit, type Decision, type FeedbackStatus } from "./types";

export const statusLabel = (decision: Decision | null) => {
  if (!decision) return "Pending";
  if (decision.status === "implemented") return "Implemented";
  if (decision.status === "changes-requested") return "Changes requested";
  return decision.status === "approved" ? "Approved" : "Rejected";
};

export interface FeedbackDraft {
  status: FeedbackStatus;
  comment: string;
  revision: string;
  fingerprint: string;
}

interface Props {
  draft?: FeedbackDraft | null;
  onDraftChange: (draft: FeedbackDraft | null) => void;
  decision: Decision | null;
  revision: string;
  fingerprint: string;
  canApprove: boolean;
  saving: boolean;
  onSave: (decision: Decision) => Promise<void>;
}

const feedbackActions = [
  { status: "rejected", icon: CircleX, label: "Reject", edit: "Edit comment" },
  { status: "changes-requested", icon: MessageSquareDiff, label: "Request changes", edit: "Edit request" },
] as const;

export const DecisionForm = (props: Props) => {
  const { decision, saving, onSave, revision, fingerprint, canApprove, draft, onDraftChange } = props;
  const prior = decision && "comment" in decision ? decision.comment : "";
  const [error, setError] = useState("");
  const start = (status: FeedbackStatus) => {
    onDraftChange({ status, revision, fingerprint, comment: decision?.status === status ? prior : "" });
    setError("");
  };
  const evidenceChanged = fingerprint !== draft?.fingerprint;
  const changed = evidenceChanged || revision !== draft?.revision;
  const save = async (choice: Decision) => {
    setError("");
    try {
      await onSave(choice);
      onDraftChange(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your decision. Try again.");
    }
  };

  return (
    <Stack gap="xs" borderTopWidth="1px" borderColor="border.subtle" pt="sm">
      {error && (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      )}
      {draft ? (
        <>
          {changed && (
            <Stack gap="xs">
              <Text role="alert">
                {evidenceChanged
                  ? "This demo changed while you were writing."
                  : `Review status changed to ${statusLabel(decision)}.`}
              </Text>
              {prior && <Text overflowWrap="anywhere">{prior}</Text>}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onDraftChange({ ...draft, revision, fingerprint });
                  setError("");
                }}
              >
                Continue with my draft
              </Button>
            </Stack>
          )}
          <label htmlFor="reason">{draft.status === "rejected" ? "Reason for rejection" : "Requested changes"}</label>
          <Textarea
            id="reason"
            autoFocus
            required
            rows={3}
            value={draft.comment}
            maxLength={commentLimit}
            disabled={saving}
            onChange={(event) => onDraftChange({ ...draft, comment: event.target.value })}
          />
          <HStack justify="end">
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => onDraftChange(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              colorPalette={draft.status === "rejected" ? "red" : undefined}
              loading={saving}
              disabled={!draft.comment.trim() || changed}
              onClick={() => save({ status: draft.status, comment: draft.comment.trim() })}
            >
              {draft.status === "rejected" ? (
                <>
                  <CircleX /> Reject with comment
                </>
              ) : (
                <>
                  <MessageSquareDiff /> Request changes
                </>
              )}
            </Button>
          </HStack>
        </>
      ) : (
        <HStack justify="end" gap="xs" wrap="wrap">
          {feedbackActions.map(({ status, icon: Icon, label, edit }) => {
            const editing = decision?.status === status;
            return (
              <Button
                key={status}
                size={{ base: "xs", md: "sm" }}
                variant="outline"
                disabled={saving}
                onClick={() => start(status)}
              >
                {editing ? <Pencil /> : <Icon />}
                {editing ? edit : label}
              </Button>
            );
          })}
          <Button
            size={{ base: "xs", md: "sm" }}
            variant="outline"
            aria-label="Implemented"
            title="Implemented"
            disabled={saving || !canApprove || decision?.status === "implemented"}
            onClick={() => save({ status: "implemented" })}
          >
            <PackageCheck />
            <Text as="span" hideBelow="md">
              Implemented
            </Text>
          </Button>
          <Button
            size={{ base: "xs", md: "sm" }}
            loading={saving}
            disabled={!canApprove || decision?.status === "approved"}
            onClick={() => save({ status: "approved" })}
          >
            <Check /> Approve
          </Button>
        </HStack>
      )}
    </Stack>
  );
};
