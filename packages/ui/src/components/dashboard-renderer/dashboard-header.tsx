import { Box, ButtonPropsProvider, Spacer, Text, useSlotRecipe } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { dashboardRecipe } from "@/theme/recipes/dashboard";
import type { DashboardHeaderParts, DashboardRendererProps } from "./dashboard-types";

interface DashboardHeaderProps extends Pick<DashboardRendererProps, "header" | "renderToolbar"> {
  title: string;
  /** Every part except the title, which only the built-in row draws. */
  parts: Omit<DashboardHeaderParts, "title">;
}

/** Every button in the row looks the same, including the ones the caller adds. */
const headerButton = { size: "xs", variant: "ghost" } as const;

const defaultHeader = (parts: DashboardHeaderParts): ReactNode => (
  <>
    {parts.title}
    <Spacer />
    {parts.actions}
    {parts.addWidget}
    {parts.display}
    {parts.error}
    {parts.edit}
    {parts.cancel}
    {parts.apply}
  </>
);

/** One row for the title and the dashboard's controls. The caller arranges the parts. */
export function DashboardHeader(props: DashboardHeaderProps) {
  const { title, parts, header = defaultHeader, renderToolbar } = props;
  const styles = useSlotRecipe({ recipe: dashboardRecipe })();
  if (renderToolbar)
    return renderToolbar(
      <Box css={styles.actions} role="group" aria-label="Dashboard controls">
        {parts.actions}
        {parts.addWidget}
        {parts.display}
        {parts.error}
        {parts.edit}
        {parts.cancel}
        {parts.apply}
      </Box>,
    );
  return (
    <ButtonPropsProvider value={headerButton}>
      <Box css={styles.toolbar} role="group" aria-label="Dashboard controls">
        {header({
          ...parts,
          title: (
            <Text as="h1" css={styles.title}>
              {title}
            </Text>
          ),
        })}
      </Box>
    </ButtonPropsProvider>
  );
}
