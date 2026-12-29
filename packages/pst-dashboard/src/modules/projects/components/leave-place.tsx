import { DeleteConfirmationModal } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { isTeamPlace, type ProjectPlace } from "../data/project-place";

interface LeavePlaceProps {
  projectName: string;
  from: ProjectPlace;
  to: ProjectPlace;
  placeName: (place: ProjectPlace) => string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks before people or devices stop getting changes. */
export const LeavePlace = ({ projectName: name, from, to, placeName, onConfirm, onClose }: LeavePlaceProps) => {
  const { t } = useTranslation("projects");
  const modal = { open: true, onClose, onDelete: onConfirm };
  if (!isTeamPlace(from))
    return (
      <DeleteConfirmationModal
        {...modal}
        headline={t("cloudPlace.confirmLocal", { defaultValue: "Make {{name}} local?", name })}
        notificationText={t("cloudPlace.localEffect", {
          defaultValue: "Sync stops on all devices. Each device keeps its copy.",
        })}
        buttonText={t("cloudPlace.makeLocal", { defaultValue: "Make local" })}
      />
    );
  const effect = t("cloudPlace.leaveEffect", {
    defaultValue: "{{team}} stops getting changes. Everyone keeps the copy they have.",
    team: placeName(from),
  });
  if (isTeamPlace(to))
    return (
      <DeleteConfirmationModal
        {...modal}
        headline={t("cloudPlace.confirmMove", {
          defaultValue: "Move {{name}} to {{place}}?",
          name,
          place: placeName(to),
        })}
        notificationText={effect}
        buttonText={t("cloudPlace.move", { defaultValue: "Move" })}
      />
    );
  return (
    <DeleteConfirmationModal
      {...modal}
      headline={t("cloudPlace.confirmStop", { defaultValue: "Stop sharing {{name}}?", name })}
      notificationText={effect}
      buttonText={t("cloudPlace.stop", { defaultValue: "Stop sharing" })}
    />
  );
};
