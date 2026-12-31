import type { AccountStatus } from "@pstdio/sdk/client";
import { Laptop, MonitorSmartphone, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ProjectPlace } from "../data/project-place";

export const placeIcon = (place: ProjectPlace) => {
  if (place === "device") return Laptop;
  if (place === "you") return MonitorSmartphone;
  return Users;
};

export const usePlaceName = (account?: AccountStatus) => {
  const { t } = useTranslation("projects");
  return (place: ProjectPlace) => {
    if (place === "device") return t("cloudPlace.device", { defaultValue: "Only this device" });
    if (place === "you") return t("cloudPlace.you", { defaultValue: "All your devices" });
    const team = account?.teamAccounts?.find(({ accountId }) => accountId === place);
    return team?.name ?? t("cloudPlace.team", { defaultValue: "Team" });
  };
};
