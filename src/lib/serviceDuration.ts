export const SERVICE_DURATION_OPTIONS = [
  { minutes: 10, label: '10 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 20, label: '20 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 45, label: '45 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 75, label: '1 hour 15 min' },
  { minutes: 90, label: '1 hour 30 min' },
  { minutes: 120, label: '2 hours' },
  { minutes: 150, label: '2 hours 30 min' },
  { minutes: 180, label: '3 hours' },
] as const

export function formatServiceDurationLabel(minutes: number) {
  const known = SERVICE_DURATION_OPTIONS.find((option) => option.minutes === minutes)
  if (known) return known.label
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  const hourLabel = hours === 1 ? '1 hour' : `${hours} hours`
  if (!remainder) return hourLabel
  return `${hourLabel} ${remainder} min`
}

export function serviceDurationSelectOptions(currentValue: string | number | null | undefined) {
  const options: Array<{ minutes: number; label: string }> = SERVICE_DURATION_OPTIONS.map((option) => ({
    minutes: option.minutes,
    label: option.label,
  }))
  const current = typeof currentValue === 'number' ? currentValue : Number(String(currentValue ?? '').trim())
  if (Number.isInteger(current) && current > 0 && !options.some((option) => option.minutes === current)) {
    options.push({ minutes: current, label: formatServiceDurationLabel(current) })
    options.sort((left, right) => left.minutes - right.minutes)
  }
  return options
}

export function parseServiceDurationMinutes(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return null
  const minutes = Number(trimmed)
  if (!Number.isInteger(minutes) || minutes <= 0) return Number.NaN
  return minutes
}
