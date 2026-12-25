import { Text } from "@chakra-ui/react";
import { createReactView } from "@pstdio/sdk/extensions/react";
import { type ObservatoryProps, ObservatoryRoot } from "../observatory/observatory-root";
import { TargetDetail } from "../observatory/target-detail";

export default createReactView<ObservatoryProps>(({ host, props }) => (
  <ObservatoryRoot host={host}>
    {(targets) => {
      const target = targets.find(({ id }) => id === props.resource?.id);
      return target ? <TargetDetail target={target} /> : <Text p="md">Choose a target from the catalogue.</Text>;
    }}
  </ObservatoryRoot>
));
