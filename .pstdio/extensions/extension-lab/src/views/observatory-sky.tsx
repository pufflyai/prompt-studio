import { createReactView } from "@pstdio/sdk/extensions/react";
import { type ObservatoryProps, ObservatoryRoot } from "../observatory/observatory-root";
import { SkyBoard } from "../observatory/sky-board";

export default createReactView<ObservatoryProps>(({ host, props }) => (
  <ObservatoryRoot host={host}>
    {(targets) => <SkyBoard host={host} projectId={props.projectId} targets={targets} />}
  </ObservatoryRoot>
));
