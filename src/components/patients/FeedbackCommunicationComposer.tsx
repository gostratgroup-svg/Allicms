import { useEffect, useMemo, useRef, useState } from 'react'
import { MailIcon, PaperclipIcon, PlusIcon } from '../icons'
import { ResourcePicker } from '../resources/ResourcePicker'
import { Button, ButtonLink, Card, ModalCloseButton } from '../ui'
import { useAuth } from '../../auth/AuthContext'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import {
  defaultFeedbackRecipients,
  FEEDBACK_ATTACHMENT_ACCEPT,
  formatFeedbackEmailStatus,
  listFeedbackRecipientOptions,
  previewFeedbackEmail,
  sendFeedbackCommunication,
  uniqueFeedbackEmails,
  validateFeedbackAttachment,
  type FeedbackCommunicationRow,
  type FeedbackRecipient,
} from '../../lib/feedbackCommunication'
import { isValidEmailAddress } from '../../lib/notifications/bookingContact'
import { savePracticeResource } from '../../lib/resourcesClient'
import { emptyResourceDraft, toShareableResource, type ShareableResource } from '../../lib/resources'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

type Contact = {
  id: string
  email: string | null
  full_name?: string | null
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
  embedded?: boolean
  hideCancel?: boolean
  onSent?: (item: FeedbackCommunicationRow) => void
  onDraftChange?: (dirty: boolean) => void
}

function useAutoGrow(value: string, minHeight: number) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const textarea = ref.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.max(textarea.scrollHeight, minHeight)}px`
  }, [minHeight, value])
  return ref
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
  embedded = false,
  hideCancel = false,
  onSent,
  onDraftChange,
}: FeedbackCommunicationComposerProps) {
  const { profile } = useAuth()
  const [open, setOpen] = useState(embedded)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [resourcesOpen, setResourcesOpen] = useState(false)
  const [customEmail, setCustomEmail] = useState('')
  const [recipients, setRecipients] = useState<FeedbackRecipient[]>(() => defaultFeedbackRecipients(patient, contacts))
  const [resources, setResources] = useState<ShareableResource[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const messageRef = useAutoGrow(body, 200)
  const options = useMemo(() => listFeedbackRecipientOptions(patient, contacts), [contacts, patient])
  const previewBody = useMemo(() => {
    const resourceText = resources.length
      ? ['Resources from your practice', ...resources.map((resource) => `- ${resource.title}: ${resource.shareUrl}`)].join('\n')
      : ''
    return resourceText ? `${body.trim() || ' '}\n\n${resourceText}` : (body.trim() || ' ')
  }, [body, resources])
  const preview = useMemo(
    () => previewFeedbackEmail({ practiceName, subject: subject.trim() || 'Message from your practice', body: previewBody }),
    [practiceName, previewBody, subject],
  )

  useEffect(() => {
    setRecipients(defaultFeedbackRecipients(patient, contacts))
  }, [contacts, patient])

  useEffect(() => {
    onDraftChange?.(Boolean(subject.trim() || body.trim() || resources.length))
  }, [body, onDraftChange, resources.length, subject])

  if (!canCreate) return null

  const reset = () => {
    setOpen(embedded)
    setSubject('')
    setBody('')
    setPreviewOpen(false)
    setError('')
    setPickerOpen(false)
    setResourcesOpen(false)
    setCustomEmail('')
    setRecipients(defaultFeedbackRecipients(patient, contacts))
    setResources([])
  }

  const addRecipient = (email: string, label: string) => {
    const normalized = email.trim().toLowerCase()
    if (!isValidEmailAddress(normalized)) {
      setError('Enter a valid email address.')
      return
    }
    setRecipients((current) => current.some((item) => item.email === normalized) ? current : [...current, { email: normalized, label }])
    setError('')
    setPreviewOpen(false)
  }

  const removeRecipient = (email: string) => {
    setRecipients((current) => current.filter((item) => item.email !== email))
    setPreviewOpen(false)
  }

  const attachFile = async (file: File | undefined) => {
    if (!file) return
    const validation = validateFeedbackAttachment(file)
    if (validation) {
      setError(validation)
      return
    }
    setUploading(true)
    setError('')
    try {
      if (previewMode) {
        const token = `${Date.now()}`.padEnd(64, 'a').slice(0, 64)
        setResources((current) => [...current, {
          id: `preview-file-${Date.now()}`,
          title: file.name,
          resource_type: 'file',
          shareUrl: `${window.location.origin}/r/${token}`,
        }])
        return
      }
      if (!supabase || !tenantId || !profile?.id || !isSupabaseConfigured) {
        throw new Error('The attachment could not be uploaded.')
      }
      const saved = await savePracticeResource(supabase, {
        tenantId,
        profileId: profile.id,
        file,
        draft: {
          ...emptyResourceDraft,
          title: file.name,
          resource_type: 'file',
          description: 'Feedback & Communication attachment',
          category: 'Feedback attachment',
        },
      })
      setResources((current) => [...current, toShareableResource(saved)])
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'The attachment could not be uploaded.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const send = async () => {
    if (!recipients.length) {
      setError('Add at least one recipient before sending.')
      return
    }
    if (!subject.trim() || !body.trim()) {
      setError('Enter a subject and message before sending.')
      return
    }
    if (!previewOpen) {
      setPreviewOpen(true)
      return
    }

    setSending(true)
    setError('')
    try {
      const recipientEmails = uniqueFeedbackEmails(recipients.map((item) => item.email))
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
          body: previewBody.trim(),
          recipient_email: recipientEmails[0] ?? null,
          recipient_type: 'patient',
          email_status: recipientEmails.length ? 'accepted' : 'not_emailed_no_email',
          communication_request_id: null,
          sent_at: recipientEmails.length ? now : null,
          metadata: { recipients: recipientEmails, resources },
          created_at: now,
          updated_at: now,
          deleted_at: null,
        })
        showSuccessNotice('Feedback & Communication sent.')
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
        body: body.trim(),
        sessionId,
        bookingId,
        recipientEmails,
        resourceIds: resources.map((resource) => resource.id).filter((id) => !id.startsWith('preview-')),
        resources,
      })
      onSent?.(saved)
      showSuccessNotice('Feedback & Communication sent.')
      reset()
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : 'Feedback & Communication could not be sent.'
      setError(message)
      showErrorNotice(message)
    } finally {
      setSending(false)
    }
  }

  const composer = (
    <Card className="patients-process-note-composer patients-feedback-panel">
      {!embedded && (
        <div className="patients-composer-header">
          <div className="patients-composer-title">
            <h3>Feedback & Communication</h3>
            <span className="patients-composer-pill">Sent to patient by email</span>
          </div>
          <ModalCloseButton label="Close Feedback & Communication" disabled={sending} onClick={reset} />
        </div>
      )}
      {error && <p className="patients-case-error" role="alert">{error}</p>}
      <div className="patients-feedback-to">
        <span>To</span>
        <div className="patients-feedback-chips">
          {recipients.map((recipient) => (
            <span className="patients-feedback-chip" key={recipient.email}>
              {recipient.label === recipient.email ? recipient.email : `${recipient.label} · ${recipient.email}`}
              <button type="button" aria-label={`Remove ${recipient.email}`} disabled={sending} onClick={() => removeRecipient(recipient.email)}>×</button>
            </span>
          ))}
          <button className="patients-feedback-add-contact" type="button" disabled={sending} onClick={() => setPickerOpen((current) => !current)}>
            <PlusIcon size={14} />
            Add contact
          </button>
        </div>
        {pickerOpen && (
          <div className="patients-feedback-picker">
            {options.filter((option) => !recipients.some((recipient) => recipient.email === option.email)).map((option) => (
              <button type="button" key={option.email} onClick={() => { addRecipient(option.email, option.label.split(' · ')[0] ?? option.email); setPickerOpen(false) }}>
                {option.label}
              </button>
            ))}
            <label>
              <span>Another email</span>
              <div>
                <input
                  value={customEmail}
                  disabled={sending}
                  placeholder="name@example.com"
                  onChange={(event) => setCustomEmail(event.target.value)}
                />
                <Button variant="secondary" disabled={sending || !customEmail.trim()} onClick={() => { addRecipient(customEmail, customEmail.trim().toLowerCase()); setCustomEmail(''); setPickerOpen(false) }}>Add</Button>
              </div>
            </label>
          </div>
        )}
      </div>
      <label className="patients-feedback-field">
        <span>Subject</span>
        <input value={subject} disabled={sending} onChange={(event) => { setSubject(event.target.value); setPreviewOpen(false) }} />
      </label>
      <label className="patients-feedback-field">
        <span>Message</span>
        <textarea
          ref={messageRef}
          rows={7}
          value={body}
          disabled={sending}
          onChange={(event) => { setBody(event.target.value); setPreviewOpen(false) }}
        />
      </label>
      <div className="patients-feedback-attach-row">
        <input
          ref={fileInputRef}
          type="file"
          accept={FEEDBACK_ATTACHMENT_ACCEPT}
          hidden
          onChange={(event) => void attachFile(event.target.files?.[0])}
        />
        <button className="ui-icon-action" type="button" aria-label="Attach a document" title="Attach a document" disabled={sending || uploading} onClick={() => fileInputRef.current?.click()}>
          <PaperclipIcon />
        </button>
        <Button variant="secondary" disabled={sending} onClick={() => setResourcesOpen((current) => !current)}>
          {resourcesOpen ? 'Hide resources' : '+ Add resource'}
        </Button>
        {resources.map((resource) => (
          <span className="patients-feedback-chip" key={resource.id}>
            {resource.title}
            <button type="button" aria-label={`Remove ${resource.title}`} disabled={sending} onClick={() => setResources((current) => current.filter((item) => item.id !== resource.id))}>×</button>
          </span>
        ))}
      </div>
      {resourcesOpen && (
        <ResourcePicker
          fixtureMode={previewMode}
          selectedIds={resources.map((resource) => resource.id)}
          onChange={setResources}
        />
      )}
      <div className="patients-case-composer-actions">
        {!hideCancel && <Button variant="ghost" disabled={sending} onClick={reset}>Cancel</Button>}
        <Button variant="secondary" disabled={sending || !subject.trim() || !body.trim() || !recipients.length} onClick={() => setPreviewOpen(true)}>Preview email</Button>
        {previewOpen && (
          <Button disabled={sending || uploading || !subject.trim() || !body.trim() || !recipients.length} onClick={() => void send()}>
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
  )

  if (embedded) return composer

  return (
    <div className="patients-feedback-composer">
      {!open ? (
        <button className="session-note-add patients-feedback-add" type="button" onClick={() => setOpen(true)}>
          <MailIcon size={14} />
          + New Feedback & Communication
        </button>
      ) : composer}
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
      {newestFirst.map((item) => {
        const metadataRecipients = item.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata)
          ? (item.metadata as { recipients?: unknown }).recipients
          : null
        const recipients = Array.isArray(metadataRecipients)
          ? metadataRecipients.filter((value): value is string => typeof value === 'string')
          : item.recipient_email ? [item.recipient_email] : []
        return (
          <article key={item.id}>
            <div>
              <strong>{item.subject}</strong>
              <span>
                {new Date(item.created_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}
                {item.author_display_name}
                {recipients.length ? ` · ${recipients.join(', ')}` : ''}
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
        )
      })}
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
