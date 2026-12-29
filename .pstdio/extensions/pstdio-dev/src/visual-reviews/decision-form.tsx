import { Button, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import { useState } from "react";
import { commentLimit, type Decision } from "./types";

export const statusLabel = (decision: Decision | null) => {
  if (!decision) return "Pending";
  return decision.status === "approved" ? "Approved" : "Rejected";
};

interface Props {
  decision: Decision | null;
  revision: string;
  canApprove: boolean;
  saving: boolean;
  onSave: (decision: Decision) => Promise<void>;
}

export const DecisionForm = (props: Props) => {
  const { decision, saving, onSave, revision, canApprove } = props;
  const prior = decision?.status === "rejected" ? decision.comment : "";
  const [draft, setDraft] = useState<string | null>(null);
  const [editingRevision, setEditingRevision] = useState(revision);
  const changed = revision !== editingRevision;
  const [error, setError] = useState("");
  const save = async (choice: Decision) => {
    setError("");
    try {
      await onSave(choice);
      setDraft(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your decision. Refresh and retry.");
    }
  };

  return (
    <Stack gap="xs" borderTopWidth="1px" borderColor="border.subtle" pt="sm">
      {error && (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      )}
      {draft !== null ? (
        <>
          {changed && (
            <Stack gap="xs">
              <Text role="alert">
                This review changed to {statusLabel(decision)}. Check the latest decision before replacing it.
              </Text>
              {prior && <Text overflowWrap="anywhere">{prior}</Text>}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingRevision(revision);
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
            value={draft}
            maxLength={commentLimit}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
          />
          <HStack justify="end">
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              colorPalette="red"
              loading={saving}
              disabled={!draft.trim() || changed}
              onClick={() => save({ status: "rejected", comment: draft.trim() })}
            >
              Reject with comment
            </Button>
          </HStack>
        </>
      ) : (
        <>
          {prior && (
            <Text whiteSpace="pre-wrap" overflowWrap="anywhere">
              {prior}
            </Text>
          )}
          <HStack wrap="wrap" gap="sm">
            <Text flex="1" textStyle="label/S/regular" color="fg.muted">
              Saved in this project only. GitHub stays unchanged.
            </Text>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => {
                setEditingRevision(revision);
                setDraft(prior);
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
        </>
      )}
    </Stack>
  );
};
