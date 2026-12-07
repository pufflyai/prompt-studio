import { Box, SimpleGrid, Stack, type StackProps, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";

// The gallery renders many component families on one canvas so a theme/token
// change can be reviewed across the whole system at once (switch the frame
// theme to compare). These helpers give every section a consistent shell.

export interface GalleryFrameProps {
  kicker: string;
  title: string;
  summary: string;
  children: ReactNode;
}

export const GalleryFrame = (props: GalleryFrameProps) => {
  const { kicker, title, summary, children } = props;

  return (
    <div style={{ maxWidth: "1480px", marginInline: "auto", padding: "var(--pstdio-space-2xl)" }}>
      <Stack gap="xs" maxWidth="3xl" marginBottom="lg">
        <Text textStyle="label/XS/medium" textTransform="uppercase" letterSpacing="wider" color="fg.accent">
          {kicker}
        </Text>
        <Text textStyle="heading/L/medium">{title}</Text>
        <Text textStyle="paragraph/M/regular" color="fg.muted">
          {summary}
        </Text>
      </Stack>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-3xl)" }}>
        {children}
      </div>
    </div>
  );
};

export interface GallerySectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export const GallerySection = (props: GallerySectionProps) => {
  const { title, description, children } = props;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-2xs)" }}>
        <Text textStyle="heading/S/medium">{title}</Text>
        {description ? (
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            {description}
          </Text>
        ) : null}
      </div>
      <SimpleGrid gap="md" minChildWidth="280px">
        {children}
      </SimpleGrid>
    </div>
  );
};

export interface GalleryCardProps extends Omit<StackProps, "title"> {
  title: string;
  names?: string[];
  children: ReactNode;
}

export const GalleryCard = (props: GalleryCardProps) => {
  const { title, names, children, ...rest } = props;

  return (
    <Stack
      gap="sm"
      borderWidth="1px"
      borderColor="border.subtle"
      borderRadius="xs"
      background="bg.subtle"
      padding="md"
      {...rest}
    >
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <Text textStyle="label/M/medium">{title}</Text>
        {names?.length ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "var(--pstdio-space-xs)" }}>
            {names.map((name) => (
              <Box
                key={name}
                as="code"
                textStyle="label/XS"
                color="fg.muted"
                borderWidth="1px"
                borderColor="border.subtle"
                borderStyle="dashed"
                borderRadius="2xs"
                paddingInline="xs"
                paddingBlock="2px"
              >
                {name}
              </Box>
            ))}
          </div>
        ) : null}
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        {children}
      </div>
    </Stack>
  );
};
