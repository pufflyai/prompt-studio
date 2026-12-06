import { Button } from "@ui-sdk/react/button";
import type { ReactNode, Ref } from "react";
import { HomeIcon } from "./home-icon";

export const HomeNotice = ({
  title,
  children,
  onClose,
  dismissRef,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  dismissRef?: Ref<HTMLButtonElement>;
}) => (
  <div role="alert" className="home-notice">
    <strong>{title}</strong>
    <Button ref={dismissRef} aria-label="Dismiss" onClick={onClose}>
      <HomeIcon name="x" />
    </Button>
    <div>{children}</div>
  </div>
);
