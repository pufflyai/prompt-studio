import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useRef } from "react";
import type { HomeIdea, HomeIdeaId } from "../home-ideas";
import { HomeNotice } from "./home-notice";

export const HomeIdeaAction = ({
  idea,
  pending,
  error,
  onBuild,
  onDismiss,
}: {
  idea: HomeIdea;
  pending?: HomeIdeaId;
  error?: string;
  onBuild: () => void;
  onDismiss: () => void;
}) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const title = idea.kind === "explore" ? "Could not explore ideas" : "Could not start building";
  return (
    <Popover
      open={error !== undefined}
      onOpenChange={(open) => {
        if (!open && error !== undefined) onDismiss();
      }}
    >
      <PopoverTrigger
        ref={trigger}
        data-variant="solid"
        disabled={Boolean(pending)}
        aria-busy={pending === idea.id}
        onClick={onBuild}
      >
        {idea.kind === "explore" ? "Get ideas" : "Build this!"}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={title}
        initialFocus={() => dismiss.current}
        finalFocus={() => trigger.current}
      >
        {error !== undefined && (
          <HomeNotice title={title} onClose={onDismiss} dismissRef={dismiss}>
            {error}
          </HomeNotice>
        )}
      </PopoverContent>
    </Popover>
  );
};
