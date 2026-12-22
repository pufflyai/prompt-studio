import { readAdversarialReviewCommand, startAdversarialReviewCommand } from "./adversarial-review";
import { applyTicketTemplateCommand } from "./apply-ticket-template";
import { archiveTicketColumnActionCommand, archiveTicketCommand } from "./archive-ticket";
import { attachTicketFileCommand, detachTicketFileCommand } from "./attach-ticket-file";
import { automationPolicyCommand } from "./automation-policy";
import { cleanupBoardCommand } from "./cleanup-board";
import { createTicketCommand } from "./create-ticket";
import { cleanupDeletedTicketCommand, deleteTicketCommand } from "./delete-ticket";
import { detachTicketFileCliCommand } from "./detach-ticket-file";
import { documentLinkCommand } from "./document-link";
import { getTicketCommand } from "./get-ticket";
import { getTicketContentCommand } from "./get-ticket-content";
import { implementationPolicyCommand } from "./implementation-policy";
import { importTicketsCommand } from "./import-tickets";
import { listTicketFilesCommand } from "./list-ticket-files";
import { listTicketTemplatesCommand } from "./list-ticket-templates";
import { listTicketsCommand } from "./list-tickets";
import { openTicketsCommand } from "./open-tickets";
import { ticketParents } from "./parent-lane";
import { pullTicketCommand } from "./pull-ticket";
import { queryTicketLaneRowsCommand, readTicketLaneDetailsCommand } from "./query-ticket-lane-rows";
import { queryTicketsCommand } from "./query-tickets";
import { readTicketAttachmentCommand } from "./read-ticket-attachment";
import { readTicketsCommand } from "./read-tickets";
import { refinementPolicyCommand } from "./refinement-policy";
import { reorderTicketCommand } from "./reorder-ticket";
import { resolveTicketPathCommand } from "./resolve-ticket-path";
import { resolveTicketOpeningCommand, resolveTicketResourcesCommand } from "./resolve-ticket-resources";
import {
  cancelReviewRequestCommand,
  listReviewRequestsCommand,
  openReviewRequestCommand,
  readReviewRequestCommand,
  requestReviewCommand,
  reviewCommand,
} from "./review-requests";
import { saveTicketCommand } from "./save-ticket";
import { saveTicketContentCommand } from "./save-ticket-content";
import { setTicketAttributeCommand } from "./set-ticket-attribute";
import { startWorkCommand } from "./start-work";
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
import { ticketFieldsCommand, ticketMoveCommand } from "./ticket-collection";
import {
  createTicketFileCommand,
  deleteTicketFileCommand,
  listTicketFilesTreeCommand,
  renameTicketFileCommand,
  updateTicketFileCommand,
} from "./ticket-files";
import { linkTicketCommand, unlinkTicketCommand } from "./ticket-links";
import { ticketPageCommand } from "./ticket-page";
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
import { editTicketView, savedTickets, ticketDetailsCommand } from "./ticket-views";
import { cleanupTicketWorkspacesCommand } from "./ticket-workspace-cleanup";
import {
  ticketWorkspacesCommand,
  ticketWorktreesListCommand,
  ticketWorktreesRemoveAllCommand,
} from "./ticket-workspaces";
import { unarchiveTicketCommand } from "./unarchive-ticket";
import { updateTicketCommand } from "./update-ticket";
import { readWorkflowStatusesCommand, saveWorkflowStatusesCommand } from "./workflow-statuses";
import { writeTicketCommand } from "./write-ticket";

export const plannerCommands = [
  cleanupBoardCommand,
  ticketActivityContextCommand,
  ticketRelatedOpeningsCommand,
  resolveTicketPathCommand,
  readWorkflowStatusesCommand,
  saveWorkflowStatusesCommand,
  documentLinkCommand,
  resolveTicketResourcesCommand,
  resolveTicketOpeningCommand,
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
  requestReviewCommand,
  reviewCommand,
  readReviewRequestCommand,
  listReviewRequestsCommand,
  cancelReviewRequestCommand,
  openReviewRequestCommand,
  startWorkCommand,
  startAdversarialReviewCommand,
  readAdversarialReviewCommand,
  createWorkspaceCommand,
  refineTicketCommand,
  proposalRefinedCommand,
  approveProposalCommand,
  breakIntoSubTicketsCommand,
  queryTicketLaneRowsCommand,
  readTicketLaneDetailsCommand,
  queryTicketsCommand,
  ticketPageCommand,
  ticketParents,
  savedTickets,
  editTicketView,
  ticketDetailsCommand,
  ticketFieldsCommand,
  ticketMoveCommand,
  readTicketsCommand,
  listTicketsCommand,
  createTicketCommand,
  importTicketsCommand,
  attachTicketFileCommand,
  detachTicketFileCommand,
  getTicketCommand,
  updateTicketCommand,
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
  ticketWorkspacesCommand,
  ticketWorktreesListCommand,
  ticketWorktreesRemoveAllCommand,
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
