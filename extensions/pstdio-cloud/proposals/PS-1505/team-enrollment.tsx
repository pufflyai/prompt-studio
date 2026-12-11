import { Input, Text } from "@chakra-ui/react";
import { useState } from "react";
import { ProposalDialog } from "./proposal-dialog";

interface TeamEnrollmentProps {
  mode: string;
  teamName: string;
  close: () => void;
  submit: (name: string) => void;
  leave: () => void;
}
export const TeamEnrollment = ({ mode, teamName, close, submit, leave }: TeamEnrollmentProps) => {
  const [name, setName] = useState("");
  const title =
    {
      create: "Create team",
      join: "Join team",
      leave: "Leave team?",
      cloud: "Cloud settings",
    }[mode] ?? "Team";
  if (mode === "cloud")
    return (
      <ProposalDialog title={title} close={close}>
        <Text color="fg.muted">
          Account, sign-in and project sync stay in Cloud settings. This proposal focuses on Teams.
        </Text>
      </ProposalDialog>
    );
  if (mode === "leave")
    return (
      <ProposalDialog title={title} close={close} action="Leave team" submit={leave}>
        <Text color="fg.muted">You will lose access to {teamName} and its projects. Downloaded copies remain.</Text>
      </ProposalDialog>
    );
  return (
    <ProposalDialog
      title={title}
      close={close}
      action={mode === "join" ? "Join team" : "Create"}
      disabled={!name.trim()}
      submit={() => submit(mode === "join" ? "Studio Team" : name.trim())}
    >
      <Input
        autoFocus
        aria-label={mode === "join" ? "Invite code" : "Name"}
        placeholder={mode === "join" ? "Invite code" : "Name"}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
    </ProposalDialog>
  );
};
