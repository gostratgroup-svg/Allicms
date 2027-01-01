export const whatsNewAreas = ['Bookings', 'Patients', 'Finance', 'Resources', 'Practice', 'Patient Link'] as const

export type WhatsNewArea = (typeof whatsNewAreas)[number]

export type WhatsNewEntry = {
  pr: number
  mergedAt: string
  title: string
  description: string
  area: WhatsNewArea
}

export type WhatsNewFeed = {
  generatedAt: string
  source: string
  entries: WhatsNewEntry[]
}

export function whatsNewStorageKey(userId: string) {
  return `allidesk-whats-new-seen:${userId}`
}

export function whatsNewDateKey(mergedAt: string) {
  const parsed = new Date(mergedAt)
  if (Number.isNaN(parsed.getTime())) return mergedAt.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed)
}

export function groupWhatsNewByDate(entries: WhatsNewEntry[]) {
  const groups: Array<{ date: string; entries: WhatsNewEntry[] }> = []
  for (const entry of entries) {
    const date = whatsNewDateKey(entry.mergedAt)
    const current = groups[groups.length - 1]
    if (current?.date === date) current.entries.push(entry)
    else groups.push({ date, entries: [entry] })
  }
  return groups
}

export function hasUnseenWhatsNew(entries: WhatsNewEntry[], lastSeenAt: string | null) {
  if (entries.length === 0) return false
  const seen = lastSeenAt ? Date.parse(lastSeenAt) : Number.NaN
  if (!Number.isFinite(seen)) return true
  return entries.some((entry) => {
    const merged = Date.parse(entry.mergedAt)
    return Number.isFinite(merged) && merged > seen
  })
}

export function formatWhatsNewDate(date: string) {
  const parsed = new Date(`${date}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return date
  return new Intl.DateTimeFormat('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}
