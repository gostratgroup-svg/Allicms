export const whatsNewAreas = ['Bookings', 'Patients', 'Finance', 'Resources', 'Practice', 'Patient Link'] as const

export type WhatsNewArea = (typeof whatsNewAreas)[number]

export type WhatsNewEntry = {
  pr: number
  mergedAt: string
  title: string
  description: string
  steps: string[]
  area: WhatsNewArea
}

const bannedWhatsNewWords = ['cursor', 'pr', 'rpc', 'migration', 'sha']

export function whatsNewEntryBodyText(entry: Pick<WhatsNewEntry, 'title' | 'description' | 'steps'>) {
  return [entry.title, entry.description, ...(entry.steps ?? [])]
}

export function whatsNewEntryProblems(entry: Pick<WhatsNewEntry, 'title' | 'description' | 'steps'>) {
  const problems: string[] = []
  if (!entry.title.startsWith('You can now ')) problems.push('title must start with You can now')
  if (!Array.isArray(entry.steps) || entry.steps.length < 1 || entry.steps.length > 4) {
    problems.push('entry needs 1 to 4 steps')
  }
  for (const text of whatsNewEntryBodyText(entry)) {
    if (text.includes('<!--') || text.includes('##') || text.includes('`')) {
      problems.push(`markup in: ${text}`)
    }
    for (const word of bannedWhatsNewWords) {
      if (new RegExp(`\\b${word}\\b`, 'i').test(text)) problems.push(`${word} in: ${text}`)
    }
  }
  return problems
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
