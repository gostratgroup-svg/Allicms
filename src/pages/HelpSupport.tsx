import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button, Card, StatusBadge } from '../components/ui'
import { ErrorState, LoadingState } from '../components/UiState'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  collectSupportTicketBrowserInfo,
  collectSupportTicketPageUrl,
  createSupportTicket,
  createSupportTicketScreenshotUrl,
  formatSupportTicketWhen,
  getPracticeSupportTicket,
  listPracticeSupportTickets,
  SUPPORT_TICKET_TOPICS,
  SUPPORT_TICKET_URGENCIES,
  supportTicketFirstLine,
  supportTicketRoleLabel,
  supportTicketStatusLabel,
  supportTicketStatusTone,
  supportTicketTopicLabel,
  supportTicketUrgencyLabel,
  supportTicketUrgencyTone,
  validateSupportTicketDraft,
  validateSupportTicketScreenshot,
  type SupportTicket,
  type SupportTicketDetail,
  type SupportTicketTopic,
  type SupportTicketUrgency,
} from '../lib/supportTickets'

export type HelpSupportPreview = {
  tickets: SupportTicket[]
  detail?: SupportTicketDetail | null
}

export function HelpSupportPage({ preview }: { preview?: HelpSupportPreview }) {
  const { ticketId } = useParams()
  if (ticketId) return <HelpSupportDetail ticketId={ticketId} preview={preview} />
  return <HelpSupportHome preview={preview} />
}

function HelpSupportHome({ preview }: { preview?: HelpSupportPreview }) {
  const { activeTenant } = useAuth()
  const navigate = useNavigate()
  const [topic, setTopic] = useState<SupportTicketTopic>('bookings_calendar')
  const [urgency, setUrgency] = useState<SupportTicketUrgency>('soon')
  const [description, setDescription] = useState('')
  const [screenshot, setScreenshot] = useState<File | null>(null)
  const [tickets, setTickets] = useState<SupportTicket[]>(preview?.tickets ?? [])
  const [loading, setLoading] = useState(!preview)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const loadTickets = async () => {
    if (preview) {
      setTickets(preview.tickets)
      setLoading(false)
      return
    }
    if (!activeTenant?.id) {
      setError('Choose a practice workspace before sending a ticket.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      setTickets(await listPracticeSupportTickets(activeTenant.id))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Tickets could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadTickets()
  }, [activeTenant?.id, preview])

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const problem = validateSupportTicketDraft({ topic, urgency, description })
      || validateSupportTicketScreenshot(screenshot)
    if (problem) {
      showErrorNotice(problem)
      return
    }
    if (preview) {
      showSuccessNotice('Ticket sent. The AlliDesk team will reply here.')
      return
    }
    if (!activeTenant?.id) {
      showErrorNotice('Choose a practice workspace before sending a ticket.')
      return
    }
    setSaving(true)
    try {
      const created = await createSupportTicket({
        tenantId: activeTenant.id,
        topic,
        urgency,
        description,
        pageUrl: collectSupportTicketPageUrl(),
        browserInfo: collectSupportTicketBrowserInfo(),
        screenshot,
      })
      showSuccessNotice(`${created.ticket_number} sent. The AlliDesk team will reply here.`)
      setDescription('')
      setScreenshot(null)
      await loadTickets()
      navigate(`/help/support/${created.id}`)
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The ticket could not be sent.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="help-support">
      <Card className="help-centre-intro help-support-intro">
        <div>
          <span>Practice staff</span>
          <h2>Ask AlliDesk</h2>
          <p>This is for people who work in the practice, not for patients. Tell us what is going on and the AlliDesk team will help from the back office.</p>
        </div>
      </Card>

      <Card className="help-support-form-card">
        <form className="settings-form-grid help-support-form" onSubmit={(event) => void onSubmit(event)}>
          <label>
            <span>What&apos;s it about?</span>
            <select value={topic} onChange={(event) => setTopic(event.target.value as SupportTicketTopic)}>
              {SUPPORT_TICKET_TOPICS.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>How urgent?</span>
            <select value={urgency} onChange={(event) => setUrgency(event.target.value as SupportTicketUrgency)}>
              {SUPPORT_TICKET_URGENCIES.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="wide-field">
            <span>Short description</span>
            <textarea
              value={description}
              maxLength={800}
              rows={4}
              placeholder="A sentence or two is enough. Please leave patient names out if you can."
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="wide-field">
            <span>Screenshot (optional)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setScreenshot(event.target.files?.[0] ?? null)}
            />
            <small className="field-helper">{screenshot ? screenshot.name : 'JPG, PNG or WebP, up to 5 MB'}</small>
          </label>
          <p className="help-support-auto wide-field">We attach your practice, name, role, current page and browser so you do not have to type them.</p>
          <div className="help-support-form-actions wide-field">
            <Button type="submit" disabled={saving}>{saving ? 'Sending…' : 'Send ticket'}</Button>
          </div>
        </form>
      </Card>

      <section className="help-support-list-section" aria-labelledby="practice-tickets-heading">
        <h3 id="practice-tickets-heading">Your practice tickets</h3>
        {loading && <LoadingState title="Loading tickets" description="Checking tickets for this practice." />}
        {!loading && error && (
          <ErrorState title="Tickets unavailable" description={error} actions={<Button onClick={() => void loadTickets()}>Try again</Button>} />
        )}
        {!loading && !error && tickets.length === 0 && (
          <Card className="help-support-form-card">
            <p className="help-support-empty">No tickets yet. Send one above if you need help from AlliDesk.</p>
          </Card>
        )}
        {!loading && !error && tickets.length > 0 && (
          <Card className="help-support-list-card">
            <div className="help-support-list">
              {tickets.map((ticket) => (
                <Link className="help-support-ticket" to={preview ? `/support-tickets-preview/staff/${ticket.id}` : `/help/support/${ticket.id}`} key={ticket.id}>
                  <div className="help-support-ticket-copy">
                    <strong>{supportTicketTopicLabel(ticket.topic)}</strong>
                    <span>{supportTicketFirstLine(ticket.description)}</span>
                    <small>{ticket.ticket_number} · {formatSupportTicketWhen(ticket.created_at)}</small>
                  </div>
                  <StatusBadge tone={supportTicketUrgencyTone(ticket.urgency)}>{supportTicketUrgencyLabel(ticket.urgency)}</StatusBadge>
                  <StatusBadge tone={supportTicketStatusTone(ticket.status)}>{supportTicketStatusLabel(ticket.status)}</StatusBadge>
                </Link>
              ))}
            </div>
          </Card>
        )}
      </section>
    </div>
  )
}

function HelpSupportDetail({ ticketId, preview }: { ticketId: string; preview?: HelpSupportPreview }) {
  const [detail, setDetail] = useState<SupportTicketDetail | null>(preview?.detail ?? null)
  const [loading, setLoading] = useState(!preview)
  const [error, setError] = useState('')
  const [screenshotUrl, setScreenshotUrl] = useState('')

  const loadDetail = async () => {
    if (preview) {
      const ticket = preview.detail?.ticket ?? preview.tickets.find((item) => item.id === ticketId) ?? null
      setDetail(ticket ? { ticket, messages: preview.detail?.messages ?? [] } : null)
      setLoading(false)
      if (!ticket) setError('This ticket could not be loaded.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const next = await getPracticeSupportTicket(ticketId)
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
  const replies = useMemo(() => detail?.messages ?? [], [detail])

  return (
    <div className="help-support">
      <p className="help-support-back">
        <Link to={preview ? '/support-tickets-preview/staff' : '/help/support'}>Back to Ask AlliDesk</Link>
      </p>
      {loading && <LoadingState title="Loading ticket" description="Opening this practice ticket." />}
      {!loading && error && (
        <ErrorState title="Ticket unavailable" description={error} actions={<Button onClick={() => void loadDetail()}>Try again</Button>} />
      )}
      {!loading && !error && ticket && (
        <>
          <Card className="help-support-detail">
            <div className="help-support-detail-top">
              <div>
                <span>{ticket.ticket_number}</span>
                <h2>{supportTicketTopicLabel(ticket.topic)}</h2>
              </div>
              <div className="help-support-detail-badges">
                <StatusBadge tone={supportTicketUrgencyTone(ticket.urgency)}>{supportTicketUrgencyLabel(ticket.urgency)}</StatusBadge>
                <StatusBadge tone={supportTicketStatusTone(ticket.status)}>{supportTicketStatusLabel(ticket.status)}</StatusBadge>
              </div>
            </div>
            <p className="help-support-description-text">{ticket.description}</p>
            {screenshotUrl && (
              <p><a href={screenshotUrl} target="_blank" rel="noreferrer">Open screenshot</a></p>
            )}
            {ticket.screenshot_name && !screenshotUrl && (
              <p className="help-support-auto">Screenshot attached: {ticket.screenshot_name}</p>
            )}
            <dl className="settings-readonly-grid help-support-attached">
              <div><span>Sent by</span><strong>{ticket.created_by_name}</strong></div>
              <div><span>Role</span><strong>{supportTicketRoleLabel(ticket.created_by_role)}</strong></div>
              <div><span>Page</span><strong>{ticket.page_url || 'Not captured'}</strong></div>
              <div><span>Browser</span><strong>{ticket.browser_info || 'Not captured'}</strong></div>
              <div><span>Sent</span><strong>{formatSupportTicketWhen(ticket.created_at)}</strong></div>
            </dl>
          </Card>
          <Card className="help-support-detail">
            <h3>Replies from AlliDesk</h3>
            {replies.length === 0 ? (
              <p className="help-support-empty">No reply yet. We will email you when the team writes back.</p>
            ) : (
              <div className="help-support-thread">
                {replies.map((message) => (
                  <article key={message.id}>
                    <strong>{message.author_kind === 'allidesk' ? 'AlliDesk team' : message.author_name}</strong>
                    <small>{formatSupportTicketWhen(message.created_at)}</small>
                    <p>{message.body}</p>
                  </article>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}
