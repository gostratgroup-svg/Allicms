import { useMemo, useState } from 'react'
import { MailIcon } from '../icons'
import { ResourcePicker } from '../resources/ResourcePicker'
import { Button, ButtonLink, Card } from '../ui'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import {
  formatFeedbackEmailStatus,
  previewFeedbackEmail,
  resolveFeedbackRecipient,
  sendFeedbackCommunication,
  type FeedbackCommunicationRow,
} from '../../lib/feedbackCommunication'
import { renderResourcesEmailHtml, renderResourcesEmailText, type ShareableResource } from '../../lib/resources'
import { appendResourcesToFeedbackBody } from '../../lib/sessionWrapUp'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

type Contact = {
  id: string
  email: string | null
  is_billing_contact: boolean
  is_primary: boolean
  relationship_to_patient: string | null
}

type FeedbackCommunicationComposerProps = {
  tenantId: string | null
  patient: {
    id: string
    email: string | null
    patient_type: string
    first_name: string
    preferred_name: string | null
  }
  contacts: Contact[]
  practiceName: string
  sessionId?: string | null
  bookingId?: string | null
  canCreate: boolean
  previewMode?: boolean
  onSent?: (item: FeedbackCommunicationRow) => void
}

export function FeedbackCommunicationComposer({
  tenantId,
  patient,
  contacts,
  practiceName,
  sessionId,
  bookingId,
  canCreate,
  previewMode = false,
  onSent,
}: FeedbackCommunicationComposerProps) {
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [resourcesOpen, setResourcesOpen] = useState(false)
  const [attachedResources, setAttachedResources] = useState<ShareableResource[]>([])
  const recipient = useMemo(() => resolveFeedbackRecipient(patient, contacts), [contacts, patient])
  const preview = useMemo(
    () => previewFeedbackEmail({
      practiceName,
      subject: subject.trim() || 'Message from your practice',
      body: appendResourcesToFeedbackBody(body.trim() || ' ', renderResourcesEmailText(attachedResources)) || ' ',
    }),
    [attachedResources, body, practiceName, subject],
  )

  if (!canCreate) return null

  const reset = () => {
    setOpen(false)
    setSubject('')
    setBody('')
    setPreviewOpen(false)
    setError('')
    setResourcesOpen(false)
    setAttachedResources([])
  }

  const send = async () => {
    if (!subject.trim() || !body.trim()) {
      setError('Enter a subject and message before sending.')
      return
    }
    const composedBody = appendResourcesToFeedbackBody(body.trim(), renderResourcesEmailText(attachedResources))
    if (!previewOpen) {
      setPreviewOpen(true)
      return
    }

    setSending(true)
    setError('')
    try {
      if (previewMode) {
        const now = new Date().toISOString()
        onSent?.({
          id: `preview-feedback-${Date.now()}`,
          tenant_id: tenantId ?? 'tenant-preview',
          patient_id: patient.id,
          booking_id: bookingId ?? null,
          session_id: sessionId ?? null,
          author_profile_id: 'preview-author',
          author_display_name: 'Lebo Mokoena',
          subject: subject.trim(),
          body: composedBody,
          recipient_email: recipient.email,
          recipient_type: recipient.recipientType,
          email_status: recipient.email ? 'accepted' : 'not_emailed_no_email',
          communication_request_id: null,
          sent_at: recipient.email ? now : null,
          metadata: {},
          created_at: now,
          updated_at: now,
          deleted_at: null,
        })
        showSuccessNotice(recipient.email ? 'Feedback & Communication sent.' : 'Feedback & Communication saved. Not emailed: no email on file.')
        reset()
        return
      }

      if (!supabase || !tenantId || !isSupabaseConfigured) {
        throw new Error('Supabase is not configured for this environment.')
      }

      const saved = await sendFeedbackCommunication(supabase, {
        tenantId,
        patientId: patient.id,
        subject: subject.trim(),
        body: composedBody,
        sessionId,
        bookingId,
      })
      onSent?.(saved)
      showSuccessNotice(
        saved.email_status === 'not_emailed_no_email'
          ? 'Feedback & Communication saved. Not emailed: no email on file.'
          : 'Feedback & Communication sent.',
      )
      reset()
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : 'Feedback & Communication could not be sent.'
      setError(message)
      showErrorNotice(message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="patients-feedback-composer">
      {!open ? (
        <button className="session-note-add patients-feedback-add" type="button" onClick={() => setOpen(true)}>
          <MailIcon size={14} />
          + New Feedback & Communication
        </button>
      ) : (
        <Card className="patients-process-note-composer">
          <div className="patients-file-section-heading">
            <div>
              <span>{sessionId ? 'Linked to this session' : 'Patient file'}</span>
              <h3>Feedback & Communication</h3>
            </div>
            <Button variant="ghost" onClick={reset}>Close</Button>
          </div>
          <p className="patients-feedback-recipient">
            {recipient.email
              ? `Will email ${recipient.email}${recipient.recipientType === 'responsible_party' ? ' (account contact)' : ''}.`
              : 'Not emailed: no email on file. The message will still be saved.'}
          </p>
          {error && <p className="patients-case-error" role="alert">{error}</p>}
          <label className="patients-feedback-field">
            <span>Subject</span>
            <input value={subject} disabled={sending} onChange={(event) => { setSubject(event.target.value); setPreviewOpen(false) }} />
          </label>
          <label className="patients-feedback-field">
            <span>Message</span>
            <textarea rows={6} value={body} disabled={sending} onChange={(event) => { setBody(event.target.value); setPreviewOpen(false) }} />
          </label>
          <button className="session-wrapup-details-toggle" type="button" onClick={() => setResourcesOpen((current) => !current)}>
            {resourcesOpen ? 'Hide resources' : 'Attach resources'}
          </button>
          {resourcesOpen && (
            <ResourcePicker
              fixtureMode={previewMode}
              selectedIds={attachedResources.map((resource) => resource.id)}
              onChange={(resources) => {
                setAttachedResources(resources)
                setPreviewOpen(false)
              }}
            />
          )}
          {attachedResources.length > 0 && (
            <div className="resource-email-preview" dangerouslySetInnerHTML={{ __html: renderResourcesEmailHtml(attachedResources) }} />
          )}
          <div className="patients-case-composer-actions">
            <Button variant="secondary" disabled={sending || !subject.trim() || !body.trim()} onClick={() => setPreviewOpen(true)}>Preview email</Button>
            {previewOpen && (
              <Button disabled={sending || !subject.trim() || !body.trim()} onClick={() => void send()}>
                {sending ? 'Sending' : 'Send to patient'}
              </Button>
            )}
          </div>
          {previewOpen && (
            <div className="patients-email-preview">
              <span>Email preview</span>
              <strong>{preview.subject}</strong>
              <iframe title="Feedback email preview" srcDoc={preview.html} />
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

export function FeedbackCommunicationList({
  items,
  legacyItems,
}: {
  items: FeedbackCommunicationRow[]
  legacyItems: Array<{
    id: string
    note_title: string | null
    created_at: string
    finalised_at: string | null
    note_status: string
    session_id: string | null
  }>
}) {
  if (!items.length && !legacyItems.length) {
    return null
  }

  const newestFirst = [...items].sort((left, right) => right.created_at.localeCompare(left.created_at))
  const newestLegacy = [...legacyItems].sort((left, right) => (right.finalised_at ?? right.created_at).localeCompare(left.finalised_at ?? left.created_at))

  return (
    <div className="patients-file-record-list">
      {newestFirst.map((item) => (
        <article key={item.id}>
          <div>
            <strong>{item.subject}</strong>
            <span>
              {new Date(item.created_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}
              {' · '}
              {item.author_display_name}
              {item.session_id ? ' · Linked session' : ' · Patient file'}
              {' · '}
              {formatFeedbackEmailStatus(item.email_status)}
            </span>
            <p>{item.body}</p>
          </div>
          {item.session_id && (
            <ButtonLink variant="ghost" to={`/bookings/sessions?session=${item.session_id}`}>Open Session</ButtonLink>
          )}
        </article>
      ))}
      {newestLegacy.map((note) => (
        <article key={note.id}>
          <div>
            <strong>{note.note_title || 'Feedback & Communication'}</strong>
            <span>
              {new Date(note.finalised_at ?? note.created_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}
              {' · '}
              Earlier session feedback
              {note.session_id ? ' · Linked session' : ''}
            </span>
          </div>
        </article>
      ))}
    </div>
  )
}
