import { useEffect, useState } from 'react'
import { MailIcon } from '../icons'
import { ButtonLink, StatusBadge } from '../ui'
import type { Database, Json } from '../../lib/database.types'
import {
  formatFeedbackEmailStatus,
  readFeedbackMetadataRecipients,
  readFeedbackMetadataResources,
} from '../../lib/feedbackCommunication'
import {
  formatHistoryPlace,
  formatHistoryTimeRange,
  isCommunicationHistoryEvent,
  isSessionCompletedHistoryEvent,
  readHistoryBookingId,
  summariseDeliveryStatus,
  type HistoryCommunicationDetail,
  type HistorySessionCard,
} from '../../lib/patientCaseHistory'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { therapistColourStyle } from '../../lib/therapistCalendarColour'

type PatientHistoryEventRow = Database['public']['Tables']['patient_history_events']['Row']

type PreviewHistoryContext = {
  sessions?: Record<string, HistorySessionCard>
  communications?: Record<string, HistoryCommunicationDetail>
}

type PatientHistoryFeedProps = {
  events: PatientHistoryEventRow[]
  tenantId: string | null
  patientId: string
  previewMode?: boolean
  previewContext?: PreviewHistoryContext
}

function metadataObject(value: Json) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function PatientHistoryFeed({
  events,
  tenantId,
  patientId,
  previewMode = false,
  previewContext,
}: PatientHistoryFeedProps) {
  const [sessionCards, setSessionCards] = useState<Record<string, HistorySessionCard>>(previewContext?.sessions ?? {})
  const [communications, setCommunications] = useState<Record<string, HistoryCommunicationDetail>>(previewContext?.communications ?? {})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (previewMode) {
      setSessionCards(previewContext?.sessions ?? {})
      setCommunications(previewContext?.communications ?? {})
      return
    }
    if (!supabase || !tenantId || !isSupabaseConfigured) return

    let cancelled = false
    const load = async () => {
      const sessionEvents = events.filter(isSessionCompletedHistoryEvent)
      const communicationEvents = events.filter(isCommunicationHistoryEvent)
      const nextSessions: Record<string, HistorySessionCard> = {}
      const nextCommunications: Record<string, HistoryCommunicationDetail> = {}

      await Promise.all(sessionEvents.map(async (event) => {
        const bookingId = readHistoryBookingId(event)
        const sessionId = event.source_table === 'sessions' ? event.source_id : null
        if (!bookingId && !sessionId) {
          nextSessions[event.id] = {
            sessionId,
            bookingId: null,
            startAt: null,
            endAt: null,
            service: 'Session details unavailable',
            therapist: 'Therapist not recorded',
            place: 'Place not recorded',
            missingBooking: true,
          }
          return
        }

        let resolvedBookingId = bookingId
        if (!resolvedBookingId && sessionId && supabase) {
          const sessionResult = await supabase.from('sessions').select('id, booking_id').eq('id', sessionId).eq('tenant_id', tenantId).maybeSingle()
          resolvedBookingId = sessionResult.data?.booking_id ?? null
        }

        if (!resolvedBookingId || !supabase) {
          nextSessions[event.id] = {
            sessionId,
            bookingId: null,
            startAt: null,
            endAt: null,
            service: 'Session details unavailable',
            therapist: 'Therapist not recorded',
            place: 'The linked booking is no longer available.',
            missingBooking: true,
          }
          return
        }

        const [bookingResult, procedureResult] = await Promise.all([
          supabase.from('bookings').select('id, start_at, end_at, appointment_mode, room_label, therapist_profile_id, practice_location_id').eq('id', resolvedBookingId).eq('tenant_id', tenantId).maybeSingle(),
          supabase.from('booking_procedures').select('procedure_name').eq('booking_id', resolvedBookingId).eq('tenant_id', tenantId).is('deleted_at', null).limit(1),
        ])
        const booking = bookingResult.data
        if (!booking) {
          nextSessions[event.id] = {
            sessionId,
            bookingId: resolvedBookingId,
            startAt: null,
            endAt: null,
            service: 'Session details unavailable',
            therapist: 'Therapist not recorded',
            place: 'The linked booking is no longer available.',
            missingBooking: true,
          }
          return
        }

        const [therapistResult, locationResult] = await Promise.all([
          booking.therapist_profile_id
            ? supabase.from('therapist_profiles').select('display_name, calendar_color').eq('id', booking.therapist_profile_id).maybeSingle()
            : Promise.resolve({ data: null }),
          booking.practice_location_id
            ? supabase.from('practice_locations').select('location_name').eq('id', booking.practice_location_id).maybeSingle()
            : Promise.resolve({ data: null }),
        ])

        nextSessions[event.id] = {
          sessionId,
          bookingId: booking.id,
          startAt: booking.start_at,
          endAt: booking.end_at,
          service: procedureResult.data?.[0]?.procedure_name || 'Session',
          therapist: therapistResult.data?.display_name || 'Therapist not recorded',
          calendarColor: therapistResult.data?.calendar_color ?? null,
          place: formatHistoryPlace({
            appointmentMode: booking.appointment_mode,
            roomLabel: booking.room_label,
            locationName: locationResult.data?.location_name,
          }),
          missingBooking: false,
        }
      }))

      await Promise.all(communicationEvents.map(async (event) => {
        if (!event.source_id || !supabase) return
        const feedbackResult = await supabase
          .from('patient_feedback_communications')
          .select('*')
          .eq('id', event.source_id)
          .eq('tenant_id', tenantId)
          .maybeSingle()
        const feedback = feedbackResult.data
        const requestsResult = await supabase
          .from('communication_requests')
          .select('recipient_email, delivery_status, status')
          .eq('tenant_id', tenantId)
          .eq('related_patient_id', patientId)
          .contains('approved_merge_fields', { feedback_id: event.source_id })
        const recipients = feedback
          ? (readFeedbackMetadataRecipients(feedback.metadata).length
            ? readFeedbackMetadataRecipients(feedback.metadata)
            : feedback.recipient_email ? [feedback.recipient_email] : [])
          : []
        const requestEmails = (requestsResult.data ?? []).map((row) => row.recipient_email).filter((email): email is string => Boolean(email))
        const resourceIds = feedback?.metadata && typeof feedback.metadata === 'object' && !Array.isArray(feedback.metadata) && Array.isArray((feedback.metadata as { resource_ids?: unknown }).resource_ids)
          ? ((feedback.metadata as { resource_ids: unknown[] }).resource_ids.filter((item): item is string => typeof item === 'string'))
          : []
        let resources = feedback ? readFeedbackMetadataResources(feedback.metadata) : []
        if (resourceIds.length && supabase) {
          const resourceResult = await supabase
            .from('practice_resources')
            .select('id, title, resource_type, source_url, share_token')
            .eq('tenant_id', tenantId)
            .in('id', resourceIds)
            .eq('is_active', true)
            .is('deleted_at', null)
          resources = (resourceResult.data ?? []).flatMap((resource) => {
            const shareUrl = resource.resource_type === 'link' || resource.resource_type === 'video'
              ? (resource.source_url ?? '')
              : `/r/${resource.share_token}`
            return shareUrl ? [{ title: resource.title, shareUrl }] : []
          })
        }
        nextCommunications[event.id] = {
          sender: feedback?.author_display_name || String(metadataObject(event.metadata).sender ?? 'Practice staff'),
          recipients: recipients.length ? recipients : requestEmails,
          subject: feedback?.subject || event.event_title.replace(/^Feedback & Communication sent:\s*/, ''),
          body: feedback?.body || event.event_body || '',
          resources,
          deliveryStatus: summariseDeliveryStatus(
            (requestsResult.data ?? []).map((row) => row.delivery_status || row.status),
            feedback ? formatFeedbackEmailStatus(feedback.email_status) : null,
          ),
        }
      }))

      if (!cancelled) {
        setSessionCards(nextSessions)
        setCommunications(nextCommunications)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [events, patientId, previewContext, previewMode, tenantId])

  return (
    <div className="patients-history-list">
      {events.map((event) => {
        if (isSessionCompletedHistoryEvent(event)) {
          const card = sessionCards[event.id]
          return (
            <article
              className={`patients-history-session-card practice-calendar-event status-completed${therapistColourStyle(card?.calendarColor) ? ' has-therapist-colour' : ''}`}
              style={therapistColourStyle(card?.calendarColor)}
              key={event.id}
            >
              <div className="patients-history-session-body">
                <strong>{formatHistoryTimeRange(card?.startAt ?? null, card?.endAt ?? null)}</strong>
                <span>{card?.service || 'Loading session details…'}</span>
                <small>{[card?.therapist, card?.place].filter(Boolean).join(' · ')}</small>
                {card?.missingBooking && <small>The linked booking could not be loaded. The session can still be opened if it is still on file.</small>}
              </div>
              <div className="patients-history-session-side">
                <StatusBadge tone="success">Completed</StatusBadge>
                {card?.sessionId && <ButtonLink variant="ghost" to={`/bookings/sessions?session=${card.sessionId}`}>Open session</ButtonLink>}
              </div>
            </article>
          )
        }

        if (isCommunicationHistoryEvent(event)) {
          const detail = communications[event.id]
          const body = detail?.body || event.event_body || ''
          const isLong = body.length > 90
          const showFull = expanded[event.id] || !isLong
          return (
            <article className="patients-history-communication" key={event.id}>
              <div className="patients-history-communication-title">
                <span className="patients-history-communication-icon" aria-hidden="true"><MailIcon size={14} /></span>
                <strong>Communication sent</strong>
                <StatusBadge tone="info">{detail?.deliveryStatus || 'Email status unknown'}</StatusBadge>
              </div>
              <span>{new Date(event.occurred_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <p>From {detail?.sender || 'Practice staff'}</p>
              <p>To {detail?.recipients.length ? detail.recipients.join(', ') : 'No recipient recorded'}</p>
              <p><strong>{detail?.subject || event.event_title}</strong></p>
              {body && <p className="patients-history-communication-body">{showFull ? body : `${body.slice(0, 180).trim()}…`}</p>}
              {isLong && (
                <button className="patients-history-expand" type="button" onClick={() => setExpanded((current) => ({ ...current, [event.id]: !current[event.id] }))}>
                  {expanded[event.id] ? 'Show less' : 'Show full message'}
                </button>
              )}
              {detail?.resources.length ? (
                <ul className="patients-history-resource-links">
                  {detail.resources.map((resource) => (
                    <li key={`${resource.shareUrl}-${resource.title}`}><a href={resource.shareUrl} target="_blank" rel="noreferrer">{resource.title}</a></li>
                  ))}
                </ul>
              ) : null}
            </article>
          )
        }

        const isPaidEvent = event.event_type === 'payment_recorded' || event.event_type === 'invoice_paid'
        return (
          <article className={isPaidEvent ? 'is-paid' : undefined} key={event.id}>
            <div>
              <div className="patients-history-title">
                <strong>{event.event_title}</strong>
                {isPaidEvent && <span>Paid</span>}
              </div>
              <span>{new Date(event.occurred_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </div>
            {event.event_body && <p>{event.event_body}</p>}
          </article>
        )
      })}
    </div>
  )
}
