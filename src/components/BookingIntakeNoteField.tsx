import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  BOOKING_INTAKE_NOTE_HINT,
  BOOKING_INTAKE_NOTE_PLACEHOLDER,
} from '../lib/bookingIntakeNote'

type BookingIntakeNoteFieldProps = {
  value: string
  existingNote?: string | null
  patientId?: string | null
  canEdit: boolean
  disabled?: boolean
  onChange?: (value: string) => void
}

function resizeTextarea(element: HTMLTextAreaElement | null) {
  if (!element) return
  element.style.height = 'auto'
  element.style.height = `${element.scrollHeight}px`
}

export function BookingIntakeNoteField({
  value,
  existingNote = null,
  patientId = null,
  canEdit,
  disabled = false,
  onChange,
}: BookingIntakeNoteFieldProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const savedNote = existingNote?.trim() ?? ''

  useEffect(() => {
    resizeTextarea(textareaRef.current)
  }, [value, savedNote])

  if (savedNote) {
    return (
      <div className="booking-intake-note is-readonly">
        <span>Booking intake note</span>
        <p>{savedNote}</p>
        <small>{BOOKING_INTAKE_NOTE_HINT}</small>
        {patientId && (
          <Link className="booking-intake-note-profile-link" to={`/patients?patient=${patientId}`}>
            Edit in profile
          </Link>
        )}
      </div>
    )
  }

  if (!canEdit) return null

  return (
    <label className="booking-intake-note">
      <span>Booking intake note</span>
      <textarea
        ref={textareaRef}
        rows={3}
        value={value}
        disabled={disabled}
        placeholder={BOOKING_INTAKE_NOTE_PLACEHOLDER}
        onChange={(event) => {
          onChange?.(event.target.value)
          resizeTextarea(event.currentTarget)
        }}
      />
      <small>{BOOKING_INTAKE_NOTE_HINT}</small>
    </label>
  )
}
