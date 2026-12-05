import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { HomeIcon } from "./home-icon";

export const HomeNotice = ({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) => (
  <div role="alert" className="home-notice">
    <strong>{title}</strong>
    <Button aria-label="Dismiss" onClick={onClose}>
      <HomeIcon name="x" />
    </Button>
    <div>{children}</div>
  </div>
);
