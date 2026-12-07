import { Button, Text } from "@chakra-ui/react";

interface EditingErrorProps {
  error: string;
  retry(): void | Promise<void>;
}
export const EditingError = (props: EditingErrorProps) => {
  const { error, retry } = props;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md)",
        paddingInline: "var(--pstdio-space-lg)",
        paddingBlock: "var(--pstdio-space-md)",
      }}
    >
      <Text role="alert" color="fg.error" textStyle="label/XS" flex="1">
        {error}
      </Text>
      <Button variant="outline" size="xs" onClick={() => void retry()}>
        Retry
      </Button>
    </div>
  );
};
