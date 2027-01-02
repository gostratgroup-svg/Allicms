import { DEFAULT_PRACTICE_TIME_ZONE, getPracticeTimeZone } from './overview.ts'

export const STAFF_GREETING_DISMISS_KEY = 'allidesk:staff-greeting-dismissed'

export const STAFF_MOTIVATIONS = [
  'A calm start makes the rest of the day easier to carry.',
  'One clear next step is enough for this moment.',
  'Today’s notes will help the next session start well.',
  'Small, steady care adds up over a week.',
  'Leave a little space between appointments to reset.',
  'The diary is a guide. The person in front of you comes first.',
  'A tidy desk is a gift to your later self.',
  'Check the next booking, then take a breath.',
  'Clear admin work is still part of good care.',
  'You do not have to finish everything before lunch.',
  'A short pause can make the next conversation better.',
  'Write the note while the details are still fresh.',
  'Today’s list can be shorter than yesterday’s worry.',
  'Ask for help early. It keeps the day lighter.',
  'The next person deserves a present, unhurried hello.',
  'Close one loop before opening three more.',
  'Good records protect both the practice and the person.',
  'Drink some water before the next session.',
  'Progress is often quiet and still worth noticing.',
  'If the morning ran long, the afternoon can still be steady.',
  'Prepare the room, then greet the person.',
  'A clear invoice saves someone a worried phone call.',
  'You can be thorough without rushing.',
  'Let the calendar hold the times so you can hold the conversation.',
  'One completed task is a real win.',
  'Keep the language simple. Families remember what they can use.',
  'The waiting room runs better when the desk is calm.',
  'Finish the note, then stand up for a minute.',
  'Today’s work does not need to be perfect to be useful.',
  'Thank you for showing up for this practice today.',
] as const

export type DayPeriod = 'morning' | 'afternoon' | 'evening'

export function getHourInTimeZone(date: Date, timeZone?: string | null) {
  const zone = getPracticeTimeZone(timeZone)
  try {
    const hour = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(date)
    return Number(hour)
  } catch {
    return date.getHours()
  }
}

export function getDayPeriod(date: Date, timeZone?: string | null): DayPeriod {
  const hour = getHourInTimeZone(date, timeZone)
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

export function getStaffFirstName(firstName?: string | null, displayName?: string | null) {
  const given = firstName?.trim()
  if (given) return given.split(/\s+/)[0] ?? given
  const fallback = displayName?.trim().split(/\s+/)[0]
  return fallback || ''
}

export function formatStaffGreeting(firstName: string, date: Date, timeZone?: string | null) {
  const period = getDayPeriod(date, timeZone)
  const hello = period === 'morning' ? 'Good morning' : period === 'afternoon' ? 'Good afternoon' : 'Good evening'
  return firstName ? `${hello}, ${firstName}` : hello
}

export function pickStaffMotivation(seed = Math.random()) {
  const index = Math.min(STAFF_MOTIVATIONS.length - 1, Math.max(0, Math.floor(seed * STAFF_MOTIVATIONS.length)))
  return STAFF_MOTIVATIONS[index]
}

export function formatSidebarDateTime(date: Date, timeZone?: string | null) {
  const zone = getPracticeTimeZone(timeZone) || DEFAULT_PRACTICE_TIME_ZONE
  try {
    const datePart = date.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: zone,
    })
    const timePart = date.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      hour12: false,
      timeZone: zone,
    })
    return `${datePart} · ${timePart}`
  } catch {
    return date.toLocaleString('en-GB')
  }
}
