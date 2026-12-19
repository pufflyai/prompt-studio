import { useTranslation } from "react-i18next";
import { getWorkbenchLocalization } from "./model/shared/localization";

export const useWorkbenchTranslation = () =>
  useTranslation("workbench", { i18n: getWorkbenchLocalization(), useSuspense: false });
