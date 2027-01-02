import { serviceDurationSelectOptions } from '../lib/serviceDuration'

export function ServiceDurationSelect({
  value,
  disabled = false,
  onChange,
}: {
  value: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      <option value="">Not set</option>
      {serviceDurationSelectOptions(value).map((option) => (
        <option value={String(option.minutes)} key={option.minutes}>{option.label}</option>
      ))}
    </select>
  )
}
