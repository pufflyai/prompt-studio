import { createReactView } from "@pstdio/sdk/extensions/react";
import { PlannerCollectionEditor } from "./planner-collection-editor";
import { TicketSettings } from "./view-root";
export default createReactView(({ host }) => (
  <TicketSettings>
    <PlannerCollectionEditor host={host} kind="status" />
  </TicketSettings>
));
