import { Separator, Text } from "@chakra-ui/react";

export interface ModelSwapSeparatorProps {
  fromModel: string;
  toModel: string;
}

export const ModelSwapSeparator = (props: ModelSwapSeparatorProps) => {
  const { fromModel, toModel } = props;

  return (
    <div
      className="pstdio-row"
      style={{
        width: "100%",
        gap: "var(--pstdio-space-md)",
        paddingBlock: "var(--pstdio-space-md)",
        alignItems: "center",
      }}
    >
      <Separator flex="1" variant="dashed" />
      <Text textStyle="label/XS/regular" color="fg.muted" textAlign="center" flexShrink="0">
        Model changed from {fromModel} to {toModel}.
      </Text>
      <Separator flex="1" variant="dashed" />
    </div>
  );
};
