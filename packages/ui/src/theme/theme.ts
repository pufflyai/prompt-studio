import { createSystem, defineConfig } from "@chakra-ui/react";
import { globalCss } from "./global";
import { colors } from "./primitives/colors";
import { fontSizes, fonts, fontWeights } from "./primitives/fonts";
import { durations, easings } from "./primitives/motion";
import { borderWidths, radii, sizes, spacing } from "./primitives/sizes";
import { alertSlotRecipe } from "./recipes/alert";
import { badgeRecipe } from "./recipes/badge";
import { buttonRecipe } from "./recipes/button";
import { chartRecipe } from "./recipes/chart";
import { chatMessageSenderRecipe } from "./recipes/chat-message-sender";
import { chatOutlineRecipe } from "./recipes/chat-outline";
import { chatQuestionBubbleRecipe } from "./recipes/chat-question-bubble";
import { checkboxSlotRecipe } from "./recipes/checkbox";
import { colorPickerSlotRecipe } from "./recipes/color-picker";
import { dashboardRecipe } from "./recipes/dashboard";
import { dataTableRecipe } from "./recipes/data-table";
import { dialogSlotRecipe } from "./recipes/dialog";
import { dividerRecipe } from "./recipes/divider";
import { documentPresenceSlotRecipe } from "./recipes/document-presence";
import { drawerSlotRecipe } from "./recipes/drawer";
import { editableSlotRecipe } from "./recipes/editable";
import { folderPickerSlotRecipe } from "./recipes/folder-picker";
import { fieldsetSlotRecipe } from "./recipes/form";
import { inputRecipe } from "./recipes/input";
import { kanbanBoardColumnSlotRecipe } from "./recipes/kanban-board-column";
import { kanbanLaneRowSlotRecipe } from "./recipes/kanban-lane-row";
import { kbdRecipe } from "./recipes/kbd";
import { keyboardBubbleSlotRecipe } from "./recipes/keyboard-bubble";
import { keyframeTimelineRecipe } from "./recipes/keyframe-timeline";
import { linkRecipe } from "./recipes/link";
import { listRowAccessoryRecipe } from "./recipes/list-row-accessory";
import { liveBoardMarksSlotRecipe } from "./recipes/live-board-marks";
import { menuSlotRecipe } from "./recipes/menu";
import {
  bubbleLauncherRecipe,
  bubblePanelRecipe,
  streamingTextRecipe,
  treeChevronRecipe,
  treeRevealRecipe,
} from "./recipes/motion";
import { numberInputSlotRecipe } from "./recipes/number-input";
import { paletteSlotRecipe } from "./recipes/palette";
import { popoverRecipe } from "./recipes/popover";
import { popoverHeaderRecipe } from "./recipes/popover-header";
import { progressButtonSlotRecipe } from "./recipes/progress-button";
import { progressCircleSlotRecipe } from "./recipes/progress-circle";
import { queuedFollowUpRecipe } from "./recipes/queued-follow-up";
import { resizableSplitLayoutSlotRecipe } from "./recipes/resizable-split-layout";
import { scrollAreaSlotRecipe } from "./recipes/scroll-area";
import { skeletonRecipe } from "./recipes/skeleton";
import { statusBarSlotRecipe } from "./recipes/status-bar";
import { switchSlotRecipe } from "./recipes/switch";
import { tabsSlotRecipe } from "./recipes/tabs";
import { tagSlotRecipe } from "./recipes/tag";
import { tagsInputSlotRecipe } from "./recipes/tags-input";
import { terminalSessionNoticeRecipe } from "./recipes/terminal-session-notice";
import { textareaRecipe } from "./recipes/textarea";
import { timelineSlotRecipe } from "./recipes/timeline";
import { tooltipRecipe } from "./recipes/tooltip";
import { windowTabsRecipe, windowTitleBarRecipe } from "./recipes/window-title-bar";
import { shadowlessDefaultConfig } from "./shadowless-default-config";
import { borders } from "./tokens/borders";
import { semanticColors } from "./tokens/colors";
import { layerStyles } from "./tokens/layer-styles";
import { textStyles } from "./tokens/text";

const config = defineConfig({
  conditions: { startingStyle: "@starting-style" },
  globalCss,
  utilities: {
    WebkitAppRegion: {
      values: ["drag", "no-drag"],
      transform: (value) => ({ WebkitAppRegion: value }),
    },
  },
  theme: {
    breakpoints: {
      "3xl": "2560px",
      "4xl": "3840px",
    },
    textStyles,
    layerStyles,
    recipes: {
      bubbleLauncher: bubbleLauncherRecipe,
      bubblePanel: bubblePanelRecipe,
      streamingText: streamingTextRecipe,
      treeChevron: treeChevronRecipe,
      treeReveal: treeRevealRecipe,
      chatMessageSender: chatMessageSenderRecipe,
      chatOutline: chatOutlineRecipe,
      chatQuestionBubble: chatQuestionBubbleRecipe,
      badge: badgeRecipe,
      button: buttonRecipe,
      divider: dividerRecipe,
      input: inputRecipe,
      kbd: kbdRecipe,
      link: linkRecipe,
      listRowAccessory: listRowAccessoryRecipe,
      skeleton: skeletonRecipe,
      terminalSessionNotice: terminalSessionNoticeRecipe,
      textarea: textareaRecipe,
    },
    tokens: {
      durations,
      easings,
      colors,
      borderWidths,
      fonts,
      fontSizes,
      fontWeights,
      radii,
      sizes,
      spacing,
    },
    semanticTokens: {
      colors: semanticColors,
      borders,
    },
    slotRecipes: {
      statusBar: statusBarSlotRecipe,
      dashboard: dashboardRecipe,
      chart: chartRecipe,
      dataTable: dataTableRecipe,
      documentPresence: documentPresenceSlotRecipe,
      liveBoardMarks: liveBoardMarksSlotRecipe,
      kanbanBoardColumn: kanbanBoardColumnSlotRecipe,
      kanbanLaneRow: kanbanLaneRowSlotRecipe,
      scrollArea: scrollAreaSlotRecipe,
      queuedFollowUp: queuedFollowUpRecipe,
      tag: tagSlotRecipe,
      tagsInput: tagsInputSlotRecipe,
      checkbox: checkboxSlotRecipe,
      windowTitleBar: windowTitleBarRecipe,
      windowTabs: windowTabsRecipe,
      resizableSplitLayout: resizableSplitLayoutSlotRecipe,
      alert: alertSlotRecipe,
      colorPicker: colorPickerSlotRecipe,
      drawer: drawerSlotRecipe,
      tooltip: tooltipRecipe,
      popover: popoverRecipe,
      popoverHeader: popoverHeaderRecipe,
      menu: menuSlotRecipe,
      numberInput: numberInputSlotRecipe,
      palette: paletteSlotRecipe,
      keyboardBubble: keyboardBubbleSlotRecipe,
      editable: editableSlotRecipe,
      form: fieldsetSlotRecipe,
      dialog: dialogSlotRecipe,
      folderPicker: folderPickerSlotRecipe,
      progressCircle: progressCircleSlotRecipe,
      progressButton: progressButtonSlotRecipe,
      switch: switchSlotRecipe,
      tabs: tabsSlotRecipe,
      timeline: timelineSlotRecipe,
      keyframeTimeline: keyframeTimelineRecipe,
    },
  },
});

export default createSystem(shadowlessDefaultConfig, config);
