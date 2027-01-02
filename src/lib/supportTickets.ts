import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'
import {
  screenshotExtension,
  validateSupportTicketDraft,
  validateSupportTicketScreenshot,
  type SupportTicketKind,
  type SupportTicketStatus,
  type SupportTicketTopic,
  type SupportTicketUrgency,
} from './supportTicketOptions'

export {
  SUPPORT_TICKET_KINDS,
  SUPPORT_TICKET_STATUSES,
  SUPPORT_TICKET_TOPICS,
  SUPPORT_TICKET_URGENCIES,
  collectSupportTicketBrowserInfo,
  collectSupportTicketPageUrl,
  formatSupportTicketWhen,
  supportTicketFirstLine,
  supportTicketKindLabel,
  supportTicketRoleLabel,
  supportTicketStatusLabel,
  supportTicketStatusTone,
  supportTicketTopicLabel,
  supportTicketUrgencyLabel,
  supportTicketUrgencyTone,
  validateSupportTicketDraft,
  validateSupportTicketScreenshot,
} from './supportTicketOptions'
export type {
  SupportTicketKind,
  SupportTicketStatus,
  SupportTicketTopic,
  SupportTicketUrgency,
} from './supportTicketOptions'

export type SupportTicket = {
  id: string
  ticket_number: string
  tenant_id: string
  created_by_profile_id: string | null
  created_by_name: string
  created_by_email: string | null
  created_by_role: string
  topic: SupportTicketTopic | string
  issue_kind: SupportTicketKind | string
  urgency: SupportTicketUrgency | string
  description: string
  page_url: string | null
  browser_info: string | null
  status: SupportTicketStatus | string
  screenshot_path: string | null
  screenshot_name: string | null
  created_at: string
  updated_at: string
  resolved_at: string | null
  practice_name?: string | null
}

export type SupportTicketMessage = {
  id: string
  author_name: string
  author_kind: 'staff' | 'allidesk' | string
  body: string
  created_at: string
}

export type SupportTicketNote = {
  id: string
  author_name: string
  body: string
  created_at: string
}

export type SupportTicketDetail = {
  ticket: SupportTicket
  messages: SupportTicketMessage[]
  internal_notes?: SupportTicketNote[]
}

export type SuperAdminTicketSummary = {
  id: string
  ticket_number: string
  tenant_id: string
  practice_name: string
  created_by_name: string
  created_by_role: string
  topic: string
  issue_kind: string
  urgency: string
  status: string
  description: string
  created_at: string
  updated_at: string
}

export type CreateSupportTicketInput = {
  tenantId: string
  topic: SupportTicketTopic
  urgency: SupportTicketUrgency
  description: string
  pageUrl: string
  browserInfo: string
  screenshot?: File | null
}

function requireClient() {
  if (!supabase) {
    throw new Error('Support tickets need a signed-in AlliDesk workspace.')
  }
  return supabase as unknown as SupabaseClient
}

function readErrorMessage(error: { message?: string } | null, fallback: string) {
  return error?.message || fallback
}

export async function createSupportTicket(input: CreateSupportTicketInput) {
  const problem = validateSupportTicketDraft({
    topic: input.topic,
    urgency: input.urgency,
    description: input.description,
  })
  if (problem) throw new Error(problem)
  const screenshotProblem = validateSupportTicketScreenshot(input.screenshot)
  if (screenshotProblem) throw new Error(screenshotProblem)

  const client = requireClient()
  const { data, error } = await client.rpc('create_support_ticket', {
    target_tenant_id: input.tenantId,
    topic_input: input.topic,
    issue_kind_input: 'not_working',
    urgency_input: input.urgency,
    description_input: input.description.trim(),
    page_url_input: input.pageUrl || null,
    browser_info_input: input.browserInfo || null,
  })
  if (error) throw new Error(readErrorMessage(error, 'The ticket could not be sent.'))
  const ticket = (Array.isArray(data) ? data[0] : data) as SupportTicket
  if (!ticket?.id) throw new Error('The ticket could not be sent.')

  if (input.screenshot) {
    const path = `${ticket.tenant_id}/${ticket.id}/${crypto.randomUUID()}.${screenshotExtension(input.screenshot)}`
    const upload = await client.storage.from('support-ticket-attachments').upload(path, input.screenshot, {
      contentType: input.screenshot.type,
      upsert: false,
    })
    if (upload.error) throw new Error('The ticket was sent, but the screenshot could not be saved.')
    const attached = await client.rpc('attach_support_ticket_screenshot', {
      target_ticket_id: ticket.id,
      screenshot_path_input: path,
      screenshot_name_input: input.screenshot.name.slice(0, 180),
    })
    if (attached.error) throw new Error('The ticket was sent, but the screenshot could not be saved.')
    return ((Array.isArray(attached.data) ? attached.data[0] : attached.data) as SupportTicket) ?? ticket
  }

  return ticket
}

export async function listPracticeSupportTickets(tenantId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('list_practice_support_tickets', { target_tenant_id: tenantId })
  if (error) throw new Error(readErrorMessage(error, 'Tickets could not be loaded.'))
  return (data ?? []) as SupportTicket[]
}

export async function getPracticeSupportTicket(ticketId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('get_practice_support_ticket', { target_ticket_id: ticketId })
  if (error) throw new Error(readErrorMessage(error, 'This ticket could not be loaded.'))
  return data as SupportTicketDetail
}

export async function listSuperAdminSupportTickets(filters: {
  status?: string
  tenantId?: string
  urgency?: string
  topic?: string
}) {
  const client = requireClient()
  const { data, error } = await client.rpc('list_super_admin_support_tickets', {
    status_input: filters.status || null,
    tenant_id_input: filters.tenantId || null,
    urgency_input: filters.urgency || null,
    topic_input: filters.topic || null,
  })
  if (error) throw new Error(readErrorMessage(error, 'Tickets could not be loaded.'))
  return (data ?? []) as SuperAdminTicketSummary[]
}

export async function getSuperAdminSupportTicket(ticketId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('get_super_admin_support_ticket', { target_ticket_id: ticketId })
  if (error) throw new Error(readErrorMessage(error, 'This ticket could not be loaded.'))
  return data as SupportTicketDetail
}

export async function updateSuperAdminSupportTicketStatus(ticketId: string, status: SupportTicketStatus) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_update_support_ticket_status', {
    target_ticket_id: ticketId,
    status_input: status,
  })
  if (error) throw new Error(readErrorMessage(error, 'The ticket status could not be saved.'))
  return data as SupportTicket
}

export async function replySuperAdminSupportTicket(ticketId: string, body: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_reply_support_ticket', {
    target_ticket_id: ticketId,
    body_input: body,
  })
  if (error) throw new Error(readErrorMessage(error, 'The reply could not be sent.'))
  return data as SupportTicketDetail
}

export async function addSuperAdminSupportTicketNote(ticketId: string, body: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_add_support_ticket_note', {
    target_ticket_id: ticketId,
    body_input: body,
  })
  if (error) throw new Error(readErrorMessage(error, 'The internal note could not be saved.'))
  return data as SupportTicketDetail
}

export async function countOpenSupportTickets() {
  const client = requireClient()
  const { data, error } = await client.rpc('count_open_support_tickets')
  if (error) throw new Error(readErrorMessage(error, 'Open tickets could not be counted.'))
  return Number(data ?? 0)
}

export async function createSupportTicketScreenshotUrl(path: string) {
  const client = requireClient()
  const { data, error } = await client.storage.from('support-ticket-attachments').createSignedUrl(path, 300)
  if (error) throw new Error('The screenshot could not be opened.')
  return data.signedUrl
}
