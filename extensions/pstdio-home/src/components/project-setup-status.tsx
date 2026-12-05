import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { HomeNotice } from "./home-notice";

interface ProjectSetupStatusProps {
  error: string;
  retrying?: boolean;
  onRetry: () => void;
}

// Setup can fail on the folder or on the default extension download, which needs Git and a network.
// A person who never reads the docs needs the fix where they see the problem.
export const ProjectSetupStatus = (props: ProjectSetupStatusProps) => {
  const { error, retrying, onRetry } = props;
  const [dismissed, setDismissed] = useState<string>();
  if (dismissed === error) return null;

  return (
    <HomeNotice title="Project setup did not finish" onClose={() => setDismissed(error)}>
      <p>
        Agents and extension commands cannot run in this folder until setup finishes. Fix the problem below, then retry.
        If it mentions Git or GitHub, check that Git is installed and that this computer is online.
      </p>
      <pre>{error}</pre>
      <Button disabled={retrying} aria-busy={retrying} onClick={onRetry}>
        Retry setup
      </Button>
    </HomeNotice>
  );
};
