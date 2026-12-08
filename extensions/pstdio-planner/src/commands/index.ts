import { checkAutoBuildCommand } from "../hooks/auto-build";
import { applyTicketTemplateCommand } from "./apply-ticket-template";
import { archiveTicketColumnActionCommand, archiveTicketCommand } from "./archive-ticket";
import { attachTicketFileCommand, detachTicketFileCommand } from "./attach-ticket-file";
import {
  addReviewCommentCommand,
  dismissReviewCommand,
  readAttemptHistoryCommand,
  readReviewThreadCommand,
  resolveReviewThreadCommand,
  selectAttemptCommand,
} from "./attempt-history";
import { attemptReadinessCommand } from "./attempt-readiness";
import { autoBuildCommand } from "./auto-build";
import { autoBuildCandidatesCommand } from "./auto-build-candidates";
import { autoBuildDispatchCommand } from "./auto-build-dispatch";
import { pauseAutoBuildCommand, resumeAutoBuildCommand } from "./auto-build-lifecycle";
import { configureAutoBuildCommand, readAutoBuildCommand } from "./auto-build-mode";
import { autoBuildScopeCommand } from "./auto-build-scope";
import { stopAutoBuildCommand } from "./auto-build-stop";
import { automationPolicyCommand } from "./automation-policy";
import { submitChangeRequestCommand } from "./change-requests";
import { checkMergedPullRequestsCommand } from "./check-merged-pull-requests";
import { cleanupBoardCommand } from "./cleanup-board";
import { createTicketCommand } from "./create-ticket";
import { cleanupDeletedTicketCommand, deleteTicketCommand } from "./delete-ticket";
import { detachTicketFileCliCommand } from "./detach-ticket-file";
import { dispatchCommand, dispatchesCommand } from "./dispatch";
import { documentLinkCommand } from "./document-link";
import { getTicketCommand } from "./get-ticket";
import { getTicketContentCommand } from "./get-ticket-content";
import { implementTicketCommand } from "./implement-ticket";
import { implementationPolicyCommand } from "./implementation-policy";
import { implementationTargetsCommand, setImplementationTargetCommand } from "./implementation-targets";
import { importTicketsCommand } from "./import-tickets";
import { linkReviewCommand } from "./link-review";
import { listTicketFilesCommand } from "./list-ticket-files";
import { listTicketTemplatesCommand } from "./list-ticket-templates";
import { listTicketsCommand } from "./list-tickets";
import { migrateTicketOutcomesCommand } from "./migrate-ticket-outcomes";
import { nextTicketsCommand } from "./next-tickets";
import { openTicketsCommand } from "./open-tickets";
import { pullTicketCommand } from "./pull-ticket";
import { queryTicketsCommand } from "./query-tickets";
import { readTicketAttachmentCommand } from "./read-ticket-attachment";
import { readTicketsCommand } from "./read-tickets";
import { listAttemptsCommand, listVariantsCommand, reconcileAttemptCommand } from "./reconcile-attempt";
import { recordDeliveryCommand } from "./record-delivery";
import { refinementPolicyCommand } from "./refinement-policy";
import { reorderTicketCommand } from "./reorder-ticket";
import { repairAttemptCommand } from "./repair-attempt";
import { resolveTicketPathCommand } from "./resolve-ticket-path";
import { resolveTicketOpeningCommand, resolveTicketResourcesCommand } from "./resolve-ticket-resources";
import {
  cancelReviewRequestCommand,
  listReviewRequestsCommand,
  openReviewRequestCommand,
  pendingReviewRequestsCommand,
  readReviewRequestCommand,
  requestReviewCommand,
  reviewCommand,
} from "./review-requests";
import { runAttemptCommand } from "./run-attempt";
import { runReviewCommand } from "./run-review";
import { saveTicketCommand } from "./save-ticket";
import { saveTicketContentCommand } from "./save-ticket-content";
import { setTicketAttributeCommand } from "./set-ticket-attribute";
import { submitReviewCommand } from "./submit-review";
import { submitRevisionCommand } from "./submit-revision";
import {
  deleteTemplateCommand,
  listTemplatesCommand,
  readTemplateCommand,
  resetTemplateCommand,
  saveTemplateCommand,
} from "./template-commands";
import {
  approveProposalCommand,
  breakIntoSubTicketsCommand,
  createWorkspaceCommand,
  proposalRefinedCommand,
  refineTicketCommand,
} from "./ticket-actions";
import { ticketActivityContextCommand } from "./ticket-activity";
import {
  createTicketFileCommand,
  deleteTicketFileCommand,
  listTicketFilesTreeCommand,
  renameTicketFileCommand,
  updateTicketFileCommand,
} from "./ticket-files";
import { linkTicketCommand, unlinkTicketCommand } from "./ticket-links";
import { ticketPropertiesQueryCommand } from "./ticket-properties/query";
import { ticketPropertiesUpdateCommand } from "./ticket-properties/update";
import { ticketRelatedOpeningsCommand } from "./ticket-related-openings";
import {
  createTicketStatusCommand,
  deleteTicketStatusCommand,
  readTicketStatusesCommand,
  reorderTicketStatusesCommand,
  setDefaultTicketStatusCommand,
  updateTicketStatusCommand,
} from "./ticket-statuses";
import {
  applyTicketTagDraftCommand,
  createTagOptionCommand,
  createTicketTagCommand,
  deleteTagOptionCommand,
  deleteTicketTagCommand,
  readTicketTagsCommand,
  setTicketTagsCommand,
  updateTagOptionCommand,
  updateTicketTagCommand,
} from "./ticket-tags";
import { cleanupTicketWorkspacesCommand } from "./ticket-workspace-cleanup";
import {
  ticketWorkspacesCommand,
  ticketWorktreesListCommand,
  ticketWorktreesRemoveAllCommand,
} from "./ticket-workspaces";
import { unarchiveTicketCommand } from "./unarchive-ticket";
import { updateStackCommand } from "./update-stack";
import { updateTicketCommand } from "./update-ticket";
import { readWorkflowStatusesCommand, saveWorkflowStatusesCommand } from "./workflow-statuses";
import { workspaceActivityCommand } from "./workspace-activity";
import { writeTicketCommand } from "./write-ticket";

export const plannerCommands = [
  cleanupBoardCommand,
  migrateTicketOutcomesCommand,
  ticketActivityContextCommand,
  ticketRelatedOpeningsCommand,
  resolveTicketPathCommand,
  submitRevisionCommand,
  listVariantsCommand,
  repairAttemptCommand,
  readWorkflowStatusesCommand,
  saveWorkflowStatusesCommand,
  autoBuildCommand,
  autoBuildCandidatesCommand,
  autoBuildDispatchCommand,
  autoBuildScopeCommand,
  pauseAutoBuildCommand,
  resumeAutoBuildCommand,
  stopAutoBuildCommand,
  configureAutoBuildCommand,
  readAutoBuildCommand,
  checkAutoBuildCommand,
  documentLinkCommand,
  resolveTicketResourcesCommand,
  resolveTicketOpeningCommand,
  checkMergedPullRequestsCommand,
  openTicketsCommand,
  linkTicketCommand,
  unlinkTicketCommand,
  listTemplatesCommand,
  readTemplateCommand,
  resetTemplateCommand,
  saveTemplateCommand,
  deleteTemplateCommand,
  applyTicketTemplateCommand,
  automationPolicyCommand,
  implementationPolicyCommand,
  refinementPolicyCommand,
  implementationTargetsCommand,
  setImplementationTargetCommand,
  attemptReadinessCommand,
  recordDeliveryCommand,
  submitChangeRequestCommand,
  submitReviewCommand,
  addReviewCommentCommand,
  resolveReviewThreadCommand,
  dismissReviewCommand,
  readReviewThreadCommand,
  readAttemptHistoryCommand,
  selectAttemptCommand,
  requestReviewCommand,
  reviewCommand,
  readReviewRequestCommand,
  listReviewRequestsCommand,
  pendingReviewRequestsCommand,
  cancelReviewRequestCommand,
  openReviewRequestCommand,
  listAttemptsCommand,
  reconcileAttemptCommand,
  runAttemptCommand,
  createWorkspaceCommand,
  refineTicketCommand,
  proposalRefinedCommand,
  approveProposalCommand,
  breakIntoSubTicketsCommand,
  queryTicketsCommand,
  readTicketsCommand,
  listTicketsCommand,
  nextTicketsCommand,
  dispatchCommand,
  dispatchesCommand,
  updateStackCommand,
  createTicketCommand,
  importTicketsCommand,
  attachTicketFileCommand,
  detachTicketFileCommand,
  getTicketCommand,
  updateTicketCommand,
  linkReviewCommand,
  getTicketContentCommand,
  saveTicketContentCommand,
  createTicketFileCommand,
  updateTicketFileCommand,
  renameTicketFileCommand,
  deleteTicketFileCommand,
  readTicketAttachmentCommand,
  listTicketFilesTreeCommand,
  setTicketAttributeCommand,
  ticketPropertiesQueryCommand,
  ticketPropertiesUpdateCommand,
  reorderTicketCommand,
  archiveTicketCommand,
  unarchiveTicketCommand,
  archiveTicketColumnActionCommand,
  cleanupTicketWorkspacesCommand,
  deleteTicketCommand,
  cleanupDeletedTicketCommand,
  writeTicketCommand,
  saveTicketCommand,
  pullTicketCommand,
  listTicketFilesCommand,
  detachTicketFileCliCommand,
  listTicketTemplatesCommand,
  implementTicketCommand,
  ticketWorkspacesCommand,
  ticketWorktreesListCommand,
  ticketWorktreesRemoveAllCommand,
  workspaceActivityCommand,
  runReviewCommand,
  readTicketStatusesCommand,
  createTicketStatusCommand,
  updateTicketStatusCommand,
  deleteTicketStatusCommand,
  setDefaultTicketStatusCommand,
  reorderTicketStatusesCommand,
  setTicketTagsCommand,
  readTicketTagsCommand,
  createTicketTagCommand,
  updateTicketTagCommand,
  deleteTicketTagCommand,
  createTagOptionCommand,
  updateTagOptionCommand,
  deleteTagOptionCommand,
  applyTicketTagDraftCommand,
];
