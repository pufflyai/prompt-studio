// Compose the milestone commands; the settings view infers its client types from this record.

import { assignMilestoneCommand } from "./assign-milestone";
import { createDeadlineCommand, deleteDeadlineCommand, updateDeadlineCommand } from "./deadline-commands";
import { readMilestonesCommand } from "./read-milestones";

export const commands = {
  "timeline.settings.read": readMilestonesCommand,
  "timeline.plan.move": assignMilestoneCommand,
  "timeline.deadline.create": createDeadlineCommand,
  "timeline.deadline.update": updateDeadlineCommand,
  "timeline.deadline.delete": deleteDeadlineCommand,
};
