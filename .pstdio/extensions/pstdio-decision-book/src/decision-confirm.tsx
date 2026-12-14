import { Button, Field, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import type { Panel } from "./decision-details";
import type { Decision } from "./decisions";

const confirmation = { Approve: "Confirm review", Correct: "Send correction", Retire: "Confirm retirement" };
export function isConfirmation(panel: Panel): panel is keyof typeof confirmation {
  return Object.hasOwn(confirmation, panel);
}
interface ConfirmProps {
  item: Decision;
  panel: keyof typeof confirmation;
  feedback: string;
  busy: boolean;
  set: (value: Panel) => void;
  note: (value: string) => void;
  decide: () => void;
}
export function Confirm({ item, panel, busy, feedback, set, note, decide }: ConfirmProps) {
  const { stage, proposal: p } = item;
  const conflict = stage === "proposed" && !!p?.conflict;
  let label = panel === "Approve" && p?.canvas ? "I reviewed the preview" : confirmation[panel];
  if (conflict) label = panel === "Approve" ? "Approve and draft change" : "Confirm and close";
  return (
    <Stack gap="md">
      {panel === "Approve" && p?.conflict && stage === "proposed" && (
        <Text>Approval drafts a change to {p.ref}. The current rule stays in force until merge.</Text>
      )}
      <Field.Root>
        <Field.Label>{panel === "Approve" ? "Optional feedback" : "Reason"}</Field.Label>
        <Textarea
          autoFocus
          rows={2}
          maxLength={4000}
          value={feedback}
          onChange={(event) => note(event.target.value)}
          placeholder="Feedback for future agents"
        />
      </Field.Root>
      <HStack justify="end" flexWrap="wrap">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => set("")}>
          Cancel
        </Button>
        <Button size="sm" variant="solid" disabled={busy || (panel !== "Approve" && !feedback.trim())} onClick={decide}>
          {label}
        </Button>
      </HStack>
    </Stack>
  );
}
