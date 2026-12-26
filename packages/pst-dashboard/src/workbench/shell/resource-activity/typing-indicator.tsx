import { Activity } from "@pstdio/ui";
import { workbenchText } from "../../model/shared/localization";

export const typingIndicator = (names?: string[]) =>
  names?.map((name, index) => (
    <Activity.Typing key={index}>{workbenchText("activityTyping", { name })}</Activity.Typing>
  ));
