import { Button, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import { useState } from "react";
import { commentLimit, type Decision } from "./types";

export const statusLabel = (decision: Decision | null) => {
  if (!decision) return "Pending";
  return decision.status === "approved" ? "Approved" : "Rejected";
};

export interface FeedbackDraft {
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

export const DecisionForm = (props: Props) => {
  const { decision, saving, onSave, revision, fingerprint, canApprove, draft, onDraftChange } = props;
  const prior = decision?.status === "rejected" ? decision.comment : "";
  const evidenceChanged = fingerprint !== draft?.fingerprint;
  const changed = evidenceChanged || revision !== draft?.revision;
  const [error, setError] = useState("");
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
                  ? "This demo changed. Check the new screenshots before using your draft."
                  : `This review changed to ${statusLabel(decision)}. Check the latest decision before replacing it.`}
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
          <label htmlFor="reason">What needs to change?</label>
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
              colorPalette="red"
              loading={saving}
              disabled={!draft.comment.trim() || changed}
              onClick={() => save({ status: "rejected", comment: draft.comment.trim() })}
            >
              Reject with comment
            </Button>
          </HStack>
        </>
      ) : (
        <HStack justify="end" gap="sm">
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => {
              onDraftChange({ revision, fingerprint, comment: prior });
              setError("");
            }}
          >
            {prior ? "Edit comment" : "Reject"}
          </Button>
          <Button
            size="sm"
            loading={saving}
            disabled={!canApprove || decision?.status === "approved"}
            onClick={() => save({ status: "approved" })}
          >
            Approve
          </Button>
        </HStack>
      )}
    </Stack>
  );
};
