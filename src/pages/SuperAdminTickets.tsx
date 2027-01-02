import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { listSuperAdminTenants, type SuperAdminTenantSummary } from '../lib/superAdmin'
import {
  addSuperAdminSupportTicketNote,
  createSupportTicketScreenshotUrl,
  formatSupportTicketWhen,
  getSuperAdminSupportTicket,
  listSuperAdminSupportTickets,
  replySuperAdminSupportTicket,
  SUPPORT_TICKET_STATUSES,
  SUPPORT_TICKET_TOPICS,
  SUPPORT_TICKET_URGENCIES,
  supportTicketFirstLine,
  supportTicketRoleLabel,
  supportTicketStatusLabel,
  supportTicketStatusTone,
  supportTicketTopicLabel,
  supportTicketUrgencyLabel,
  supportTicketUrgencyTone,
  updateSuperAdminSupportTicketStatus,
  type SupportTicketDetail,
  type SupportTicketStatus,
  type SuperAdminTicketSummary,
} from '../lib/supportTickets'

export type SuperAdminTicketsPreview = {
  tickets: SuperAdminTicketSummary[]
  practices: Array<Pick<SuperAdminTenantSummary, 'tenant_id' | 'practice_name'>>
  detail?: SupportTicketDetail | null
}

export function SuperAdminTicketsPage({ preview }: { preview?: SuperAdminTicketsPreview }) {
  const { ticketId } = useParams()
  if (ticketId) return <SuperAdminTicketDetail ticketId={ticketId} preview={preview} />
  return <SuperAdminTicketList preview={preview} />
}

function SuperAdminTicketList({ preview }: { preview?: SuperAdminTicketsPreview }) {
  const [tickets, setTickets] = useState<SuperAdminTicketSummary[]>(preview?.tickets ?? [])
  const [practices, setPractices] = useState<Array<Pick<SuperAdminTenantSummary, 'tenant_id' | 'practice_name'>>>(preview?.practices ?? [])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [practiceFilter, setPracticeFilter] = useState('all')
  const [urgencyFilter, setUrgencyFilter] = useState('all')
  const [topicFilter, setTopicFilter] = useState('all')
  const [loading, setLoading] = useState(!preview)
  const [error, setError] = useState('')

  const loadTickets = async () => {
    if (preview) {
      setTickets(preview.tickets)
      setPractices(preview.practices)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const [nextTickets, nextPractices] = await Promise.all([
        listSuperAdminSupportTickets({
          status: statusFilter === 'all' ? '' : statusFilter,
          tenantId: practiceFilter === 'all' ? '' : practiceFilter,
          urgency: urgencyFilter === 'all' ? '' : urgencyFilter,
          topic: topicFilter === 'all' ? '' : topicFilter,
        }),
        listSuperAdminTenants(),
      ])
      setTickets(nextTickets)
      setPractices(nextPractices.map((practice) => ({ tenant_id: practice.tenant_id, practice_name: practice.practice_name })))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Tickets could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadTickets()
  }, [statusFilter, practiceFilter, urgencyFilter, topicFilter, preview])

  const visibleTickets = useMemo(() => {
    const searchValue = query.trim().toLowerCase()
    return tickets.filter((ticket) => {
      if (preview) {
        if (statusFilter !== 'all' && ticket.status !== statusFilter) return false
        if (practiceFilter !== 'all' && ticket.tenant_id !== practiceFilter) return false
        if (urgencyFilter !== 'all' && ticket.urgency !== urgencyFilter) return false
        if (topicFilter !== 'all' && ticket.topic !== topicFilter) return false
      }
      if (!searchValue) return true
      return [ticket.ticket_number, ticket.practice_name, ticket.created_by_name, ticket.description, supportTicketTopicLabel(ticket.topic)]
        .join(' ')
        .toLowerCase()
        .includes(searchValue)
    })
  }, [tickets, query, preview, statusFilter, practiceFilter, urgencyFilter, topicFilter])

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Tickets</h2>
          <span>Practice staff send these from How it works. Patients do not use this inbox. Open a ticket to reply, change status, or add an internal note.</span>
        </div>
      </header>

      <Card className="super-admin-toolbar-card">
        <div className="super-admin-console-toolbar support-ticket-filters">
          <SearchBar label="Search tickets" value={query} placeholder="Search by number, practice, staff or description" onChange={setQuery} />
          <label className="super-admin-filter">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              {SUPPORT_TICKET_STATUSES.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="super-admin-filter">
            <span>Practice</span>
            <select value={practiceFilter} onChange={(event) => setPracticeFilter(event.target.value)}>
              <option value="all">All practices</option>
              {practices.map((practice) => (
                <option value={practice.tenant_id} key={practice.tenant_id}>{practice.practice_name}</option>
              ))}
            </select>
          </label>
          <label className="super-admin-filter">
            <span>Urgency</span>
            <select value={urgencyFilter} onChange={(event) => setUrgencyFilter(event.target.value)}>
              <option value="all">All urgency</option>
              {SUPPORT_TICKET_URGENCIES.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="super-admin-filter">
            <span>Topic</span>
            <select value={topicFilter} onChange={(event) => setTopicFilter(event.target.value)}>
              <option value="all">All topics</option>
              {SUPPORT_TICKET_TOPICS.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {loading && <LoadingState title="Loading tickets" description="Checking Super Admin access and loading staff tickets." />}
      {!loading && error && (
        <ErrorState title="Tickets unavailable" description={error} actions={<Button onClick={() => void loadTickets()}>Try again</Button>} />
      )}
      {!loading && !error && visibleTickets.length === 0 && (
        <Card>
          <p className="super-admin-empty">No tickets match these filters.</p>
        </Card>
      )}
      {!loading && !error && visibleTickets.length > 0 && (
        <Card className="super-admin-list-card">
          <div className="super-admin-ticket-list" role="table" aria-label="Support tickets">
            <div className="super-admin-ticket-list-head" role="row">
              <span>Ticket</span>
              <span>Practice</span>
              <span>Topic</span>
              <span>Urgency</span>
              <span>Status</span>
              <span>Sent</span>
            </div>
            {visibleTickets.map((ticket) => (
              <Link
                className="super-admin-ticket-row"
                to={preview ? `/support-tickets-preview/admin/${ticket.id}` : `/super-admin/tickets/${ticket.id}`}
                key={ticket.id}
                role="row"
              >
                <div>
                  <strong>{ticket.ticket_number}</strong>
                  <span>{supportTicketFirstLine(ticket.description)}</span>
                </div>
                <span>{ticket.practice_name}</span>
                <span>{supportTicketTopicLabel(ticket.topic)}</span>
                <StatusBadge tone={supportTicketUrgencyTone(ticket.urgency)}>{supportTicketUrgencyLabel(ticket.urgency)}</StatusBadge>
                <StatusBadge tone={supportTicketStatusTone(ticket.status)}>{supportTicketStatusLabel(ticket.status)}</StatusBadge>
                <span>{formatSupportTicketWhen(ticket.created_at)}</span>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

function SuperAdminTicketDetail({ ticketId, preview }: { ticketId: string; preview?: SuperAdminTicketsPreview }) {
  const [detail, setDetail] = useState<SupportTicketDetail | null>(preview?.detail ?? null)
  const [loading, setLoading] = useState(!preview)
  const [error, setError] = useState('')
  const [reply, setReply] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [screenshotUrl, setScreenshotUrl] = useState('')

  const loadDetail = async () => {
    if (preview) {
      setDetail(preview.detail ?? null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const next = await getSuperAdminSupportTicket(ticketId)
      setDetail(next)
      if (next.ticket.screenshot_path) {
        setScreenshotUrl(await createSupportTicketScreenshotUrl(next.ticket.screenshot_path))
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'This ticket could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadDetail()
  }, [ticketId, preview])

  const ticket = detail?.ticket

  const saveStatus = async (status: SupportTicketStatus) => {
    if (!ticket) return
    if (preview) {
      setDetail({ ...detail!, ticket: { ...ticket, status } })
      showSuccessNotice(`Ticket marked ${status === 'in_progress' ? 'In progress' : status === 'resolved' ? 'Resolved' : 'Open'}.`)
      return
    }
    setSaving(true)
    try {
      await updateSuperAdminSupportTicketStatus(ticket.id, status)
      showSuccessNotice(status === 'resolved' ? 'Ticket resolved. The staff member will get an email.' : 'Ticket status saved.')
      await loadDetail()
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The ticket status could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const sendReply = async (event: FormEvent) => {
    event.preventDefault()
    if (!ticket) return
    if (!reply.trim()) {
      showErrorNotice('Write a short reply for the staff member.')
      return
    }
    if (preview) {
      showSuccessNotice('Reply sent. The staff member will get an email.')
      return
    }
    setSaving(true)
    try {
      setDetail(await replySuperAdminSupportTicket(ticket.id, reply))
      setReply('')
      showSuccessNotice('Reply sent. The staff member will get an email.')
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The reply could not be sent.')
    } finally {
      setSaving(false)
    }
  }

  const saveNote = async (event: FormEvent) => {
    event.preventDefault()
    if (!ticket) return
    if (!note.trim()) {
      showErrorNotice('Write a short internal note.')
      return
    }
    if (preview) {
      showSuccessNotice('Internal note saved.')
      setNote('')
      return
    }
    setSaving(true)
    try {
      setDetail(await addSuperAdminSupportTicketNote(ticket.id, note))
      setNote('')
      showSuccessNotice('Internal note saved. Practice staff cannot see this.')
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The internal note could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="super-admin-console">
      <p className="help-support-back">
        <Link to={preview ? '/support-tickets-preview/admin' : '/super-admin/tickets'}>Back to tickets</Link>
      </p>
      {loading && <LoadingState title="Loading ticket" description="Opening this staff ticket." />}
      {!loading && error && (
        <ErrorState
          title="Ticket unavailable"
          description={error}
          actions={<Button onClick={() => void loadDetail()}>Try again</Button>}
        />
      )}
      {!loading && !error && ticket && (
        <>
          <header className="super-admin-page-header">
            <div>
              <p>{ticket.practice_name || 'Practice'}</p>
              <h2>{ticket.ticket_number}</h2>
              <span>{supportTicketTopicLabel(ticket.topic)} · {ticket.created_by_name} · {supportTicketRoleLabel(ticket.created_by_role)}</span>
            </div>
            <div className="help-support-detail-badges">
              <StatusBadge tone={supportTicketUrgencyTone(ticket.urgency)}>{supportTicketUrgencyLabel(ticket.urgency)}</StatusBadge>
              <StatusBadge tone={supportTicketStatusTone(ticket.status)}>{supportTicketStatusLabel(ticket.status)}</StatusBadge>
            </div>
          </header>

          <Card className="support-ticket-detail-card">
            <p className="help-support-description-text">{ticket.description}</p>
            {screenshotUrl && <p><a href={screenshotUrl} target="_blank" rel="noreferrer">Open screenshot</a></p>}
            {ticket.screenshot_name && !screenshotUrl && <p className="help-support-auto">Screenshot attached: {ticket.screenshot_name}</p>}
            <dl className="settings-readonly-grid">
              <div><span>Practice</span><strong>{ticket.practice_name || 'Practice'}</strong></div>
              <div><span>Sent by</span><strong>{ticket.created_by_name}</strong></div>
              <div><span>Role</span><strong>{supportTicketRoleLabel(ticket.created_by_role)}</strong></div>
              <div><span>Email</span><strong>{ticket.created_by_email || 'No email on file'}</strong></div>
              <div><span>Page</span><strong>{ticket.page_url || 'Not captured'}</strong></div>
              <div><span>Browser</span><strong>{ticket.browser_info || 'Not captured'}</strong></div>
              <div><span>Sent</span><strong>{formatSupportTicketWhen(ticket.created_at)}</strong></div>
            </dl>
            <div className="support-ticket-status-actions">
              {SUPPORT_TICKET_STATUSES.map((option) => (
                <Button
                  key={option.value}
                  variant={ticket.status === option.value ? 'primary' : 'secondary'}
                  disabled={saving}
                  onClick={() => void saveStatus(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </Card>

          <Card className="support-ticket-detail-card">
            <h3>Reply to staff</h3>
            <div className="help-support-thread">
              {(detail?.messages ?? []).map((message) => (
                <article key={message.id}>
                  <strong>{message.author_kind === 'allidesk' ? 'AlliDesk team' : message.author_name}</strong>
                  <small>{formatSupportTicketWhen(message.created_at)}</small>
                  <p>{message.body}</p>
                </article>
              ))}
            </div>
            <form className="settings-form-grid" onSubmit={(event) => void sendReply(event)}>
              <label className="wide-field">
                <span>Reply</span>
                <textarea value={reply} rows={4} maxLength={2000} onChange={(event) => setReply(event.target.value)} />
              </label>
              <div className="help-support-form-actions wide-field">
                <Button type="submit" disabled={saving}>Send reply</Button>
              </div>
            </form>
          </Card>

          <Card className="support-ticket-detail-card">
            <h3>Internal notes</h3>
            <p className="help-support-auto">Only the AlliDesk team can see these notes.</p>
            <div className="help-support-thread">
              {(detail?.internal_notes ?? []).map((item) => (
                <article key={item.id}>
                  <strong>{item.author_name}</strong>
                  <small>{formatSupportTicketWhen(item.created_at)}</small>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
            <form className="settings-form-grid" onSubmit={(event) => void saveNote(event)}>
              <label className="wide-field">
                <span>Internal note</span>
                <textarea value={note} rows={3} maxLength={2000} onChange={(event) => setNote(event.target.value)} />
              </label>
              <div className="help-support-form-actions wide-field">
                <Button type="submit" variant="secondary" disabled={saving}>Save note</Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  )
}
