import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../auth/AuthContext'
import { SessionWrapUpWizard } from './SessionWrapUpWizard'
import { CloseButton } from './CloseButton'
import { Button } from './ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { formatTimeInTimeZone, getPracticeTimeZone } from '../lib/overview'
import { loadTodayWrapUpQueue } from '../lib/todayWrapUpQueue'
import type { WrapUpQueueItem } from '../lib/sessionWrapUp'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type WrapUpTodayQueueProps = {
  previewItems?: WrapUpQueueItem[]
  onClose: () => void
  onQueueChange?: () => void
}

export function WrapUpTodayQueue({ previewItems, onClose, onQueueChange }: WrapUpTodayQueueProps) {
  const { activeTenant } = useAuth()
  const previewMode = Boolean(previewItems)
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const [loading, setLoading] = useState(!previewMode)
  const [error, setError] = useState('')
  const [items, setItems] = useState<WrapUpQueueItem[]>(previewItems ?? [])
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [starting, setStarting] = useState(false)
  useEscapeToClose(onClose, activeIndex === null)

  const startItem = async (index: number) => {
    const item = items[index]
    if (!item || starting) return
    if (previewMode || item.sessionId) {
      setActiveIndex(index)
      return
    }
    if (!supabase || !isSupabaseConfigured) {
      setError('This session could not be opened for wrap-up.')
      return
    }
    setStarting(true)
    setError('')
    try {
      const result = await supabase.rpc('create_session_from_booking', { target_booking_id: item.bookingId })
      if (result.error) throw new Error(result.error.message)
      const sessionId = result.data?.[0]?.session_id
      if (!sessionId) throw new Error('The session could not be created from this booking.')
      setItems((current) => current.map((entry, entryIndex) => (
        entryIndex === index ? { ...entry, sessionId } : entry
      )))
      setActiveIndex(index)
      onQueueChange?.()
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'The session could not be created from this booking.')
    } finally {
      setStarting(false)
    }
  }

  useEffect(() => {
    if (previewMode) {
      setItems(previewItems ?? [])
      setLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      if (!activeTenant?.id) {
        setError('Today’s wrap-up list is unavailable until a practice workspace is selected.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const nextItems = await loadTodayWrapUpQueue(activeTenant.id, timeZone)
        if (!cancelled) {
          setItems(nextItems)
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Today’s wrap-up list could not be loaded.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeTenant?.id, previewItems, previewMode, timeZone])

  const activeItem = activeIndex !== null ? items[activeIndex] ?? null : null

  if (activeItem && activeIndex !== null) {
    return (
      <SessionWrapUpWizard
        key={activeItem.sessionId}
        sessionId={previewMode ? undefined : activeItem.sessionId}
        bookingId={previewMode ? undefined : activeItem.bookingId}
        preview={previewMode ? {
          patientName: activeItem.patientName,
          practiceName: 'Harbour Kids Therapy',
          recipientEmail: 'jordan.cole@example.test',
          destination: 'Added to the monthly statement',
          invoiceLines: [{
            id: 'line-preview',
            procedure_name: 'Speech therapy session',
            procedure_code: 'ST-45',
            quantity: 1,
            unit_price: 850,
            line_total: 850,
          }],
          invoiceTotal: 850,
          startStep: 'invoice',
        } : undefined}
        queueLabel={`Wrap up today · ${activeIndex + 1} of ${items.length}`}
        hasNextSession={activeIndex < items.length - 1}
        onClose={() => {
          onQueueChange?.()
          onClose()
        }}
        onNextSession={() => {
          onQueueChange?.()
          setActiveIndex((current) => (current === null ? 0 : current + 1))
        }}
      />
    )
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div className="session-wrapup-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose() }}>
      <section className="session-wrapup-card wrapup-today-card" role="dialog" aria-modal="true" aria-labelledby="wrapup-today-title">
        <header className="session-wrapup-header">
          <div>
            <p>End of day</p>
            <h2 id="wrapup-today-title">Wrap up today</h2>
          </div>
          <CloseButton label="Close wrap up today" onClick={onClose} />
        </header>
        <div className="session-wrapup-body">
          {loading ? (
            <p>Checking today’s sessions.</p>
          ) : error ? (
            <p className="session-wrapup-error" role="alert">{error}</p>
          ) : items.length === 0 ? (
            <p className="wrapup-today-empty">No sessions are waiting to be wrapped up today.</p>
          ) : (
            <ul className="wrapup-today-list">
              {items.map((item, index) => (
                <li key={item.sessionId || item.bookingId}>
                  <span>
                    <strong>{item.patientName}</strong>
                    {' · '}
                    {formatTimeInTimeZone(item.startAt, timeZone)}
                  </span>
                  <button type="button" disabled={starting} onClick={() => void startItem(index)}>Start</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="session-wrapup-footer">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {items.length > 0 && <Button disabled={starting} onClick={() => void startItem(0)}>{starting ? 'Opening' : 'Start wrap-up'}</Button>}
        </footer>
      </section>
    </div>,
    document.body,
  )
}
