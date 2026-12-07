import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { BusyButton } from "../components/busy-button";

interface ProjectSetupStatusProps {
  error: string;
  retrying?: boolean;
  onRetry: () => void;
}

// Setup can fail on the folder or on the default extension download, which needs Git and a network.
// A person who never reads the docs needs the fix where they see the problem.
export const ProjectSetupStatus = (props: ProjectSetupStatusProps) => {
  const { error, retrying, onRetry } = props;

  return (
    <ActionErrorSlot>
      <AlertMessage
        key={JSON.stringify([error, Boolean(retrying)])}
        compact
        status="error"
        variant="subtle"
        role="alert"
        title="Project setup did not finish"
        endElement={
          <BusyButton onClick={onRetry} busy={retrying}>
            Retry setup
          </BusyButton>
        }
      >
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
          <p>
            Agents and extension commands cannot run in this folder until setup finishes. Fix the problem below, then
            retry. If it mentions Git or GitHub, check that Git is installed and that this computer is online.
          </p>
          <p className="dashboard-mono-caption" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {error}
          </p>
        </div>
      </AlertMessage>
    </ActionErrorSlot>
  );
};
