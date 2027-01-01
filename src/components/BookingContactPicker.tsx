import { useState } from 'react'
import { Link } from 'react-router-dom'
import { PlusIcon } from './icons'
import type { BookingProfileContact } from '../lib/bookingNotificationContacts'

type BookingContactPickerProps = {
  patientId: string
  contacts: BookingProfileContact[]
  selectedIds: string[]
  disabled?: boolean
  onChange: (selectedIds: string[]) => void
}

export function BookingContactPicker({
  patientId,
  contacts,
  selectedIds,
  disabled = false,
  onChange,
}: BookingContactPickerProps) {
  const [open, setOpen] = useState(false)
  const selected = contacts.filter((contact) => selectedIds.includes(contact.id))

  const toggle = (contact: BookingProfileContact) => {
    if (disabled || !contact.email) return
    onChange(selectedIds.includes(contact.id)
      ? selectedIds.filter((id) => id !== contact.id)
      : [...selectedIds, contact.id])
  }

  return (
    <div className="booking-contact-picker">
      <div className="booking-contact-picker-heading">
        <span>Booking emails</span>
        <button className="booking-contact-add" type="button" disabled={disabled} onClick={() => setOpen((current) => !current)}>
          <PlusIcon size={14} />
          Add contact
        </button>
      </div>
      {selected.length > 0 && (
        <div className="booking-contact-chips">
          {selected.map((contact) => (
            <span className="booking-contact-chip" key={contact.id}>
              {contact.name}
              {contact.email ? ` · ${contact.email}` : ''}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div className="booking-contact-list" role="group" aria-label="Patient contacts">
          {contacts.length === 0 ? (
            <p>No contacts are listed on this patient file yet.</p>
          ) : contacts.map((contact) => {
            const canEmail = Boolean(contact.email)
            return (
              <label className={`booking-contact-option${canEmail ? '' : ' is-disabled'}`} key={contact.id}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(contact.id)}
                  disabled={disabled || !canEmail}
                  onChange={() => toggle(contact)}
                />
                <span>
                  <strong>{contact.name}</strong>
                  <small>{contact.role}</small>
                  <small>{[contact.email, contact.phone].filter(Boolean).join(' · ') || 'No email or phone'}</small>
                </span>
              </label>
            )
          })}
          <Link className="booking-contact-manage" to={`/patients?patient=${encodeURIComponent(patientId)}`}>
            Manage contacts on patient file
          </Link>
        </div>
      )}
    </div>
  )
}
