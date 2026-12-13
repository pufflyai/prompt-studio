import { DocumentParticipants } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { participantColor } from "../shared/participant-color";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const WorkbenchPresence = (props: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const participants = useWorkbenchStore(workbench.presence.store, (state) => state.participants);
  return (
    <DocumentParticipants
      label={translate("otherEditors")}
      participants={participants.map((person) => ({ ...person, color: participantColor(person.id) }))}
    />
  );
};
