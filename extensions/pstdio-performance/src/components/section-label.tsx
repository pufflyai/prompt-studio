import { Text } from "@chakra-ui/react";

export const SectionLabel = (props: { title: string; detail?: string }) => {
  const { title, detail } = props;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md, 0.5rem)",
        justifyContent: "space-between",
        paddingBottom: "var(--pstdio-space-xs)",
      }}
    >
      <Text textStyle="label/XS/caps" color="fg.subtle">
        {title}
      </Text>
      {detail ? (
        <Text textStyle="label/2XS" color="fg.subtle">
          {detail}
        </Text>
      ) : null}
    </div>
  );
};
