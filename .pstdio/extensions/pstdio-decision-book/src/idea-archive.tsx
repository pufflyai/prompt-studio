import { Button } from "@chakra-ui/react";
import { Archive, ArchiveRestore } from "lucide-react";
import type { Props } from "./decision-card";

export function IdeaArchive({ item, busy, change }: Pick<Props, "item" | "busy" | "change">) {
  const restoring = item.stage === "discarded";
  if (!restoring && item.stage !== "idea" && item.stage !== "proposed") return null;
  const Icon = restoring ? ArchiveRestore : Archive;
  return (
    <Button
      size="xs"
      ml="auto"
      variant="ghost"
      disabled={busy}
      onClick={() => change(item, { type: restoring ? "restore" : "discard" })}
    >
      <Icon />
      {restoring ? "Restore idea" : "Discard idea"}
    </Button>
  );
}
