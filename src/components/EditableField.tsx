import type { ReactNode } from 'react'

export type EditableFieldProps = {
  label: string
  isEditing: boolean
  value: ReactNode
  children: ReactNode
  emptyValue?: ReactNode
  className?: string
  required?: boolean
}

const EMPTY_READ_VALUES = new Set([
  'not set',
  'no type',
  'not specified',
  'not captured',
  'no linked user',
  'not linked',
])

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function readText(value: ReactNode) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function isEmptyReadValue(value: ReactNode) {
  if (value === null || value === undefined || value === false || value === '') return true
  const text = readText(value)
  if (!text) return false
  return EMPTY_READ_VALUES.has(text.toLowerCase()) || UUID_PATTERN.test(text)
}

function booleanBadge(value: ReactNode) {
  const text = readText(value).toLowerCase()
  if (value === true || text === 'yes' || text === 'enabled' || text === 'active') {
    return <span className="saved-flag is-on">✓ {readText(value) || 'Yes'}</span>
  }
  if (text === 'no' || text === 'disabled' || text === 'inactive') {
    return <span className="saved-flag is-off">× {readText(value)}</span>
  }
  return null
}

export function EditableField({
  label,
  isEditing,
  value,
  children,
  emptyValue = 'Not set',
  className = '',
  required = false,
}: EditableFieldProps) {
  if (isEditing) {
    return (
      <label className={className}>
        <span>{label}</span>
        {children}
      </label>
    )
  }

  if (isEmptyReadValue(value)) {
    if (!required) return null
    return (
      <div className={`ui-readonly-field ${className}`.trim()}>
        <span>{label}</span>
        <strong className="saved-empty">{emptyValue}</strong>
      </div>
    )
  }

  return (
    <div className={`ui-readonly-field ${className}`.trim()}>
      <span>{label}</span>
      <strong>{booleanBadge(value) ?? value}</strong>
    </div>
  )
}
