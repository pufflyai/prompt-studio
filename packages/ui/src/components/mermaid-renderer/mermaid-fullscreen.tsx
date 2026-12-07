import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogClose, DialogTitle } from "@ui-sdk/react/dialog";
import { Download, X } from "lucide-react";
import type { ReactNode } from "react";
import { ScopedDialogContent } from "@/components/overlays/scoped-dialog-content";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import "./mermaid-fullscreen.css";

interface MermaidFullscreenProps {
  children: ReactNode;
  canDownload: boolean;
  open: boolean;
  onClose: () => void;
  onDownload: () => void;
}

export const MermaidFullscreen = (props: MermaidFullscreenProps) => {
  const { children, canDownload, open, onClose, onDownload } = props;
  const container = useUiPortalContainer();
  const scoped = useScopedOpen({
    open,
    onOpenChange: ({ open }: { open: boolean }) => {
      if (!open) onClose();
    },
  });

  return (
    <Dialog container={container} open={scoped.open} onOpenChange={(open) => scoped.onOpenChange?.({ open })}>
      <DialogBackdrop />
      <ScopedDialogContent className="pstdio-mermaid-fullscreen" initialFocus="[data-mermaid-close]">
        <header data-testid="mermaid-fullscreen-header">
          <DialogTitle>Mermaid diagram</DialogTitle>
          <div className="pstdio-mermaid-fullscreen-actions">
            <Button data-size="sm" data-variant="outline" onClick={onDownload} disabled={!canDownload}>
              <Download aria-hidden />
              Download as PNG
            </Button>
            <DialogClose
              data-mermaid-close=""
              aria-label="Close"
              render={<Button data-size="sm" data-variant="ghost" />}
            >
              <X aria-hidden />
            </DialogClose>
          </div>
        </header>
        <div className="pstdio-mermaid-fullscreen-body" data-testid="mermaid-fullscreen-body">
          {children}
        </div>
      </ScopedDialogContent>
    </Dialog>
  );
};
