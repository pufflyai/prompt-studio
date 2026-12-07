import { Button } from "@ui-sdk/react/button";
import { MessageCircleWarning } from "lucide-react";

interface AutoBuildRequestsProps {
  onOpen: () => void;
  t: (key: string, fallback?: string) => string;
}

export function AutoBuildRequests(props: AutoBuildRequestsProps) {
  const { onOpen, t } = props;
  return (
    <Button data-size="sm" data-variant="outline" onClick={onOpen}>
      <MessageCircleWarning />
      {t("timeline.autoBuild.requests", "Needs attention")}
    </Button>
  );
}
