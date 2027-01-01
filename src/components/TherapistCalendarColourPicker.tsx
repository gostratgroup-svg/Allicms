import { useId, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import {
  THERAPIST_CALENDAR_COLOUR_PRESETS,
  calendarColourName,
  contrastingSwatchInk,
  normalizeCalendarColour,
} from '../lib/therapistCalendarColour'

type TherapistCalendarColourPickerProps = {
  value: string
  disabled?: boolean
  onChange: (hex: string) => void
}

export function TherapistCalendarColourPicker({
  value,
  disabled = false,
  onChange,
}: TherapistCalendarColourPickerProps) {
  const groupId = useId()
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedHex = normalizeCalendarColour(value) ?? THERAPIST_CALENDAR_COLOUR_PRESETS[0].hex
  const selectedIndex = Math.max(0, THERAPIST_CALENDAR_COLOUR_PRESETS.findIndex((preset) => preset.hex === selectedHex))

  const moveSelection = (nextIndex: number) => {
    const preset = THERAPIST_CALENDAR_COLOUR_PRESETS[nextIndex]
    if (!preset) return
    onChange(preset.hex)
    buttonRefs.current[nextIndex]?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      moveSelection((selectedIndex + 1) % THERAPIST_CALENDAR_COLOUR_PRESETS.length)
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveSelection((selectedIndex - 1 + THERAPIST_CALENDAR_COLOUR_PRESETS.length) % THERAPIST_CALENDAR_COLOUR_PRESETS.length)
    } else if (event.key === 'Home') {
      event.preventDefault()
      moveSelection(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      moveSelection(THERAPIST_CALENDAR_COLOUR_PRESETS.length - 1)
    }
  }

  return (
    <div
      className="therapist-calendar-colour-picker"
      role="radiogroup"
      aria-labelledby={groupId}
      onKeyDown={onKeyDown}
    >
      <span id={groupId} className="therapist-calendar-colour-sr">Calendar colour</span>
      {THERAPIST_CALENDAR_COLOUR_PRESETS.map((preset, index) => {
        const selected = preset.hex === selectedHex
        return (
          <button
            key={preset.id}
            ref={(node) => {
              buttonRefs.current[index] = node
            }}
            type="button"
            role="radio"
            className={`therapist-calendar-colour-swatch${selected ? ' is-selected' : ''}`}
            style={{ background: preset.hex, color: contrastingSwatchInk(preset.hex) }}
            aria-label={preset.name}
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(preset.hex)}
          >
            {selected ? <span aria-hidden="true">✓</span> : null}
          </button>
        )
      })}
      <span className="therapist-calendar-colour-name">{calendarColourName(selectedHex)}</span>
    </div>
  )
}

export function TherapistCalendarColourDot({
  colour,
  label,
}: {
  colour: string | null | undefined
  label?: string
}) {
  const hex = normalizeCalendarColour(colour)
  return (
    <span
      className={`therapist-calendar-colour-dot${hex ? '' : ' is-neutral'}`}
      style={hex ? { background: hex } : undefined}
      title={label ?? calendarColourName(hex)}
      aria-hidden={label ? undefined : true}
      aria-label={label}
    />
  )
}

export function TherapistCalendarColourLegend({
  therapists,
}: {
  therapists: Array<{ id: string; display_name: string; calendar_color?: string | null }>
}) {
  if (therapists.length < 2) return null

  return (
    <ul className="therapist-calendar-colour-legend" aria-label="Therapist colours">
      {therapists.map((therapist) => (
        <li key={therapist.id}>
          <TherapistCalendarColourDot colour={therapist.calendar_color} />
          <span>{therapist.display_name}</span>
        </li>
      ))}
    </ul>
  )
}
