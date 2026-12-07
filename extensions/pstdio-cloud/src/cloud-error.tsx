import { Button } from "@ui-sdk/react/button";
import { X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useCloudContext } from "./cloud-context";

export const CloudError = (props: { message: string; action?: ReactNode; onClose?: () => void; inline?: boolean }) => {
  const { message, action, onClose, inline } = props;
  const { t } = useCloudContext();
  const [dismissed, setDismissed] = useState<string>();
  if (message === dismissed) return null;
  return (
    <div role="alert" className="cloud-error" data-floating={!inline || undefined}>
      <p>{message}</p>
      {action}
      <Button
        data-size="xs"
        data-variant="ghost"
        data-icon="true"
        aria-label={t("actions.dismiss", "Dismiss")}
        onClick={onClose ?? (() => setDismissed(message))}
      >
        <X size={14} aria-hidden />
      </Button>
    </div>
  );
};
